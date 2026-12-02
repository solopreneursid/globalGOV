import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareCheckpointReplay } from '../src/checkpoint-observation.mjs';
import { prepareRefreshCycle } from '../src/cycle.mjs';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
import { currentGeneration } from '../src/refresh.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'globalgov-replay-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const row = (id, title = 'Analyst', requirements = 'Degree') => ({ job_id: String(id), posting_type: 'External', business_title: title, agency: 'CITY', minimum_qual_requirements: requirements });
const snapshot = (rows, day) => ({ source: SOURCE, startedAt: `2026-12-0${day}T12:00:00.000Z`, observedAt: `2026-12-0${day}T12:01:00.000Z`, sourceVersion: `2026-12-0${day}T00:00:00.000Z`, ...snapshotRows(rows) });
const candidate = (dir, rows, day, previousCheckpoint) => prepareRefreshCycle({ outputDir: dir, ...(previousCheckpoint ? { previousCheckpoint } : { bootstrap: true }), collect: async () => snapshot(rows, day) });

test('replaying a separate observation preserves earlier history and quarantines conflicts', async t => {
  const root = setup(t);
  const first = await candidate(join(root, 'first'), [row(1), row(2), row(3)], 1);
  const previous = await candidate(join(root, 'previous'), [row(1, 'Senior Analyst'), row(2), row(3)], 2, first.checkpoint);
  const newer = await candidate(join(root, 'newer'), [row(1, 'Principal Analyst', 'Masters'), row(2, 'A'), row(2, 'B'), row(4)], 3);
  const originalManifest = readFileSync(join(previous.checkpoint, 'manifest.json'), 'utf8');
  const result = await prepareCheckpointReplay({ previousCheckpoint: previous.checkpoint, observationCheckpoint: newer.checkpoint, outputDir: join(root, 'replayed') });
  assert.equal(result.rowCount, 2);
  assert.equal(result.quarantinedCount, 1);
  assert.equal(result.sourceVersion, '2026-12-03T00:00:00.000Z');
  const db = new DatabaseSync(currentGeneration(join(root, 'replayed', 'state')).database, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM collection_runs').get().n, 3);
    assert.deepEqual(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:1' ORDER BY id").all().map(x => x.event_type), ['first_seen', 'changed', 'changed']);
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:2' ORDER BY id DESC LIMIT 1").get().event_type, 'conflicted');
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:3' ORDER BY id DESC LIMIT 1").get().event_type, 'not_seen');
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:4' ORDER BY id DESC LIMIT 1").get().event_type, 'first_seen');
  } finally { db.close(); }
  assert.equal(readFileSync(join(previous.checkpoint, 'manifest.json'), 'utf8'), originalManifest);
  assert.equal(existsSync(join(root, 'replayed', 'verify-restore')), false);
});

test('replay rejects tampered records even if the checkpoint file hash was changed to match', async t => {
  const root = setup(t);
  const previous = await candidate(join(root, 'previous'), [row(1)], 1);
  const newer = await candidate(join(root, 'newer'), [row(1)], 2);
  const database = join(newer.checkpoint, 'globalgov.sqlite');
  const db = new DatabaseSync(database);
  try {
    const entry = db.prepare('SELECT content_json FROM opportunities').get();
    const altered = JSON.parse(entry.content_json); altered.title = 'Altered after collection';
    db.prepare('UPDATE opportunities SET content_json=?').run(JSON.stringify(altered));
  } finally { db.close(); }
  const path = join(newer.checkpoint, 'manifest.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.databaseSha256 = createHash('sha256').update(readFileSync(database)).digest('hex');
  writeFileSync(path, JSON.stringify(manifest));
  const output = join(root, 'rejected');
  await assert.rejects(prepareCheckpointReplay({ previousCheckpoint: previous.checkpoint, observationCheckpoint: newer.checkpoint, outputDir: output }), /record does not match its fingerprint/);
  assert.equal(existsSync(output), false);
});

test('out-of-order observations and output within an input checkpoint are rejected without changing the baseline', async t => {
  const root = setup(t);
  const previous = await candidate(join(root, 'previous'), [row(1)], 3);
  const older = await candidate(join(root, 'older'), [row(1)], 2);
  const before = readFileSync(join(previous.checkpoint, 'manifest.json'), 'utf8');
  const output = join(root, 'rejected');
  await assert.rejects(prepareCheckpointReplay({ previousCheckpoint: previous.checkpoint, observationCheckpoint: older.checkpoint, outputDir: output }), /Out-of-order snapshot/);
  assert.equal(existsSync(output), false);
  await assert.rejects(prepareCheckpointReplay({ previousCheckpoint: previous.checkpoint, observationCheckpoint: older.checkpoint, outputDir: join(older.checkpoint, 'candidate') }), /outside both checkpoints/);
  assert.equal(readFileSync(join(previous.checkpoint, 'manifest.json'), 'utf8'), before);
});
