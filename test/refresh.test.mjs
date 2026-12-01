import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
import { openStore, saveSnapshot } from '../src/store.mjs';
import { currentGeneration, refreshNYC } from '../src/refresh.mjs';
import { buildSite } from '../scripts/build.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'globalgov-refresh-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const row = (id, title = 'Analyst') => ({ job_id: String(id), posting_type: 'External', business_title: title, agency: 'CITY' });
const snapshot = (rows, day) => ({ source: SOURCE, startedAt: `2026-12-0${day}T12:00:00.000Z`, observedAt: `2026-12-0${day}T12:01:00.000Z`, sourceVersion: `2026-12-0${day}T00:00:00.000Z`, ...snapshotRows(rows) });
const catalogue = generation => JSON.parse(readFileSync(join(generation.site, 'catalogue.json'), 'utf8'));

test('refresh publishes a complete generation and keeps prior history for the next observation', async t => {
  const stateDir = setup(t);
  const first = await refreshNYC({ stateDir, collect: async () => snapshot([row(1), row(2)], 1) });
  const second = await refreshNYC({ stateDir, collect: async () => snapshot([row(1, 'Senior Analyst'), row(3)], 2) });
  assert.notEqual(first.generation, second.generation);
  assert.equal(currentGeneration(stateDir).generation, second.generation);
  assert.equal(catalogue(first).opportunities.find(x => x.reference === '1').title, 'Analyst');
  const output = catalogue(second);
  assert.equal(output.opportunities.find(x => x.reference === '1').title, 'Senior Analyst');
  const db = openStore(second.database);
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM collection_runs').get().n, 2);
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:1' ORDER BY id DESC LIMIT 1").get().event_type, 'changed');
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:2' ORDER BY id DESC LIMIT 1").get().event_type, 'not_seen');
  } finally { db.close(); }
});

test('source, build, and content validation failures retain the current generation', async t => {
  const stateDir = setup(t);
  const first = await refreshNYC({ stateDir, collect: async () => snapshot([row(1)], 1) });
  const pointer = readFileSync(join(stateDir, 'current.json'), 'utf8');
  await assert.rejects(refreshNYC({ stateDir, collect: async () => { throw new Error('source unavailable'); } }), /source unavailable/);
  await assert.rejects(refreshNYC({ stateDir, collect: async () => snapshot([row(1, 'Changed')], 2), build: () => { throw new Error('build failed'); } }), /build failed/);
  await assert.rejects(refreshNYC({ stateDir, collect: async () => snapshot([row(1, 'Changed')], 2), build: options => {
    buildSite(options);
    const index = JSON.parse(readFileSync(join(options.outDir, 'catalogue.json'), 'utf8'));
    writeFileSync(join(options.outDir, index.opportunities[0].detailPath), '{}');
  } }), /content hash/);
  assert.equal(readFileSync(join(stateDir, 'current.json'), 'utf8'), pointer);
  assert.equal(currentGeneration(stateDir).generation, first.generation);
  assert.equal(catalogue(first).opportunities[0].title, 'Analyst');
  assert.equal(existsSync(join(stateDir, 'refresh.lock')), false);
});

test('a suspicious drop and corrupt previous database cannot replace accepted data', async t => {
  const stateDir = setup(t);
  const first = await refreshNYC({ stateDir, collect: async () => snapshot(Array.from({ length: 20 }, (_, i) => row(i + 1)), 1) });
  await assert.rejects(refreshNYC({ stateDir, collect: async () => snapshot([row(1)], 2) }), /more than 50%/);
  assert.equal(currentGeneration(stateDir).generation, first.generation);
  writeFileSync(first.database, 'not a database');
  await assert.rejects(refreshNYC({ stateDir, collect: async () => snapshot([row(1)], 2) }));
  assert.equal(currentGeneration(stateDir).generation, first.generation);
  assert.equal(catalogue(first).opportunities.length, 20);
});

test('only one refresh can run at a time', async t => {
  const stateDir = setup(t);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const first = refreshNYC({ stateDir, collect: async () => { await pending; return snapshot([row(1)], 1); } });
  await assert.rejects(refreshNYC({ stateDir, collect: async () => snapshot([row(2)], 1) }), /holds the lock/);
  release();
  assert.equal((await first).rowCount, 1);
});

test('bootstrap uses an accepted SQLite backup and cannot replace an existing generation', async t => {
  const root = setup(t);
  const seed = join(root, 'seed.sqlite');
  const db = openStore(seed);
  try { saveSnapshot(db, snapshot([row(1)], 1)); } finally { db.close(); }
  const stateDir = join(root, 'state');
  const result = await refreshNYC({ stateDir, bootstrap: seed, collect: async () => snapshot([row(1, 'Senior Analyst')], 2) });
  const imported = openStore(result.database);
  try { assert.equal(imported.prepare('SELECT count(*) AS n FROM collection_runs').get().n, 2); } finally { imported.close(); }
  await assert.rejects(refreshNYC({ stateDir, bootstrap: seed, collect: async () => snapshot([row(1)], 3) }), /only permitted/);
});
