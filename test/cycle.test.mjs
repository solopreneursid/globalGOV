import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareRefreshCycle } from '../src/cycle.mjs';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
import { currentGeneration } from '../src/refresh.mjs';
import { openStore } from '../src/store.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'globalgov-cycle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const row = (id, title = 'Analyst') => ({ job_id: String(id), posting_type: 'External', business_title: title, agency: 'CITY' });
const snapshot = (rows, day) => ({ source: SOURCE, startedAt: `2026-12-0${day}T12:00:00.000Z`, observedAt: `2026-12-0${day}T12:01:00.000Z`, sourceVersion: `2026-12-0${day}T00:00:00.000Z`, ...snapshotRows(rows) });

test('successive candidates restore the checkpoint and retain source history', async t => {
  const root = setup(t);
  const first = await prepareRefreshCycle({ outputDir: join(root, 'first'), bootstrap: true, collect: async () => snapshot([row(1), row(2)], 1) });
  const second = await prepareRefreshCycle({ outputDir: join(root, 'second'), previousCheckpoint: first.checkpoint, collect: async () => snapshot([row(1, 'Senior Analyst'), row(3)], 2) });
  const db = openStore(currentGeneration(join(root, 'second', 'state')).database);
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM collection_runs').get().n, 2); }
  finally { db.close(); }
  assert.equal(JSON.parse(readFileSync(join(second.site, 'catalogue.json'), 'utf8')).opportunities.find(item => item.reference === '1').title, 'Senior Analyst');
  assert.equal(existsSync(join(root, 'second', 'verify-restore')), false);
});

test('a failed refresh preserves its prior checkpoint and leaves no candidate', async t => {
  const root = setup(t);
  const first = await prepareRefreshCycle({ outputDir: join(root, 'first'), bootstrap: true, collect: async () => snapshot([row(1)], 1) });
  const manifest = readFileSync(join(first.checkpoint, 'manifest.json'), 'utf8');
  await assert.rejects(prepareRefreshCycle({ outputDir: join(first.checkpoint,'candidate'), previousCheckpoint:first.checkpoint, collect:async()=>snapshot([row(1)],2) }), /outside the previous checkpoint/);
  const second = join(root, 'second');
  await assert.rejects(prepareRefreshCycle({ outputDir: second, previousCheckpoint: first.checkpoint, collect: async () => { throw new Error('source failed'); } }), /source failed/);
  assert.equal(existsSync(second), false);
  assert.equal(readFileSync(join(first.checkpoint, 'manifest.json'), 'utf8'), manifest);
});

test('bootstrap is explicit and an existing candidate is never overwritten', async t => {
  const root = setup(t), output = join(root, 'output');
  await assert.rejects(prepareRefreshCycle({ outputDir: output }), /exactly one/);
  assert.equal(existsSync(output), false);
  await prepareRefreshCycle({ outputDir: output, bootstrap: true, collect: async () => snapshot([row(1)], 1) });
  await assert.rejects(prepareRefreshCycle({ outputDir: output, bootstrap: true, collect: async () => snapshot([row(2)], 2) }), /EEXIST/);
  assert.equal(currentGeneration(join(output, 'state')).rowCount, 1);
});
