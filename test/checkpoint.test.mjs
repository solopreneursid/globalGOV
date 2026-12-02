import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportCheckpoint, restoreCheckpoint } from '../src/checkpoint.mjs';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
import { currentGeneration, refreshNYC } from '../src/refresh.mjs';
import { openStore } from '../src/store.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'globalgov-checkpoint-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const row = (id, title = 'Analyst') => ({ job_id: String(id), posting_type: 'External', business_title: title, agency: 'CITY' });
const snapshot = (rows, day) => ({ source: SOURCE, startedAt: `2026-12-0${day}T12:00:00.000Z`, observedAt: `2026-12-0${day}T12:01:00.000Z`, sourceVersion: `2026-12-0${day}T00:00:00.000Z`, ...snapshotRows(rows) });

async function populated(stateDir) {
  await refreshNYC({ stateDir, collect: async () => snapshot([row(1), row(2)], 1) });
  return refreshNYC({ stateDir, collect: async () => snapshot([row(1, 'Senior Analyst'), row(3)], 2) });
}

test('a portable checkpoint restores a validated site and preserves history for the next refresh', async t => {
  const root = setup(t), source = join(root, 'source'), checkpoint = join(root, 'checkpoint'), restored = join(root, 'restored');
  const previous = await populated(source);
  const backup = await exportCheckpoint({ stateDir: source, destination: checkpoint });
  assert.equal(backup.rowCount, 2);
  assert.deepEqual(readdirSync(checkpoint).sort(), ['globalgov.sqlite', 'manifest.json']);
  const recovery = await restoreCheckpoint({ stateDir: restored, checkpointDir: checkpoint });
  assert.equal(recovery.sourceVersion, previous.sourceVersion);
  assert.equal(currentGeneration(restored).generation, recovery.generation);
  assert.equal(readdirSync(join(restored, 'generations', recovery.generation)).some(name => name.startsWith('checkpoint.sqlite')), false);
  const catalogue = JSON.parse(readFileSync(join(recovery.site, 'catalogue.json'), 'utf8'));
  assert.equal(catalogue.opportunities.find(item => item.reference === '1').title, 'Senior Analyst');
  const next = await refreshNYC({ stateDir: restored, collect: async () => snapshot([row(1, 'Principal Analyst'), row(3)], 3) });
  const db = openStore(next.database);
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM collection_runs').get().n, 3);
    assert.equal(db.prepare("SELECT count(*) AS n FROM observed_events WHERE opportunity_id='nyc-jobs:1' AND event_type='changed'").get().n, 2);
  } finally { db.close(); }
  assert.equal(currentGeneration(source).generation, previous.generation);
});

test('a checkpoint from a site predating life guides remains exportable and restores the new guide', async t => {
  const root = setup(t), source = join(root, 'source'), checkpoint = join(root, 'checkpoint');
  const previous = await populated(source);
  for (const name of ['life-guide.html','life-guide.css','life-guide.mjs','life-data.mjs','life-state.mjs']) rmSync(join(previous.site, name));
  await exportCheckpoint({ stateDir: source, destination: checkpoint });
  const restored = await restoreCheckpoint({ stateDir: join(root, 'restored'), checkpointDir: checkpoint });
  assert.ok(existsSync(join(restored.site, 'life-guide.html')));
  assert.equal(restored.rowCount, previous.rowCount);
});

test('a partially missing life guide is rejected without replacing the current generation', async t => {
  const root = setup(t), source = join(root, 'source');
  const previous = await populated(source);
  rmSync(join(previous.site, 'life-data.mjs'));
  await assert.rejects(exportCheckpoint({ stateDir: source, destination: join(root, 'invalid') }));
  assert.equal(currentGeneration(source).generation, previous.generation);
  assert.equal(existsSync(join(root, 'invalid')), false);
});

test('a damaged database or inconsistent manifest cannot become the current generation', async t => {
  const root = setup(t), source = join(root, 'source'), checkpoint = join(root, 'checkpoint');
  await populated(source);
  await exportCheckpoint({ stateDir: source, destination: checkpoint });
  const databasePath = join(checkpoint, 'globalgov.sqlite');
  const original = readFileSync(databasePath);
  const corrupted = Buffer.from(original); corrupted[100] ^= 1;
  writeFileSync(databasePath, corrupted);
  const damagedTarget = join(root, 'damaged-target');
  await assert.rejects(restoreCheckpoint({ stateDir: damagedTarget, checkpointDir: checkpoint }), /hash does not match/);
  assert.equal(currentGeneration(damagedTarget), null);
  writeFileSync(databasePath, original);
  const manifestPath = join(checkpoint, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.rowCount++;
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const wrongTarget = join(root, 'wrong-target');
  await assert.rejects(restoreCheckpoint({ stateDir: wrongTarget, checkpointDir: checkpoint }), /does not match the current manifest/);
  assert.equal(currentGeneration(wrongTarget), null);
});

test('checkpoints do not overwrite existing backups or current state, and failed builds leave no current generation', async t => {
  const root = setup(t), source = join(root, 'source'), checkpoint = join(root, 'checkpoint');
  const previous = await populated(source);
  await exportCheckpoint({ stateDir: source, destination: checkpoint });
  const manifest = readFileSync(join(checkpoint, 'manifest.json'), 'utf8');
  await assert.rejects(exportCheckpoint({ stateDir: source, destination: checkpoint }), /EEXIST/);
  assert.equal(readFileSync(join(checkpoint, 'manifest.json'), 'utf8'), manifest);
  await assert.rejects(restoreCheckpoint({ stateDir: source, checkpointDir: checkpoint }), /requires an empty state/);
  assert.equal(currentGeneration(source).generation, previous.generation);
  const empty = join(root, 'empty');
  await assert.rejects(restoreCheckpoint({ stateDir: empty, checkpointDir: checkpoint, build: () => { throw new Error('build failed'); } }), /build failed/);
  assert.equal(currentGeneration(empty), null);
  assert.equal(existsSync(join(empty, 'refresh.lock')), false);
});

test('a matching file hash cannot hide a database inconsistent with its accepted observation', async t => {
  const root = setup(t), source = join(root, 'source'), checkpoint = join(root, 'checkpoint'), target = join(root, 'target');
  await populated(source);
  await exportCheckpoint({ stateDir: source, destination: checkpoint });
  const database = join(checkpoint, 'globalgov.sqlite');
  const db = openStore(database);
  try { db.prepare("UPDATE opportunities SET present=0 WHERE id='nyc-jobs:1'").run(); } finally { db.close(); }
  const manifestPath = join(checkpoint, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.databaseSha256 = createHash('sha256').update(readFileSync(database)).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreCheckpoint({ stateDir: target, checkpointDir: checkpoint }), /does not match its latest accepted observation/);
  assert.equal(currentGeneration(target), null);
});

test('export refuses a damaged site and shares the refresh lock', async t => {
  const root = setup(t), source = join(root, 'source');
  const previous = await populated(source);
  const catalogue = JSON.parse(readFileSync(join(previous.site, 'catalogue.json'), 'utf8'));
  writeFileSync(join(previous.site, catalogue.opportunities[0].detailPath), '{}');
  await assert.rejects(exportCheckpoint({ stateDir: source, destination: join(root, 'invalid') }), /content hash/);
  assert.equal(existsSync(join(root, 'invalid')), false);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const refresh = refreshNYC({ stateDir: source, collect: async () => { await pending; return snapshot([row(1), row(3)], 3); } });
  await assert.rejects(exportCheckpoint({ stateDir: source, destination: join(root, 'busy') }), /holds the lock/);
  release();
  await refresh;
});
