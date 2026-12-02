import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { restoreCheckpoint } from './checkpoint.mjs';
import { prepareRefreshCycle } from './cycle.mjs';
import { digest, SOURCE } from './domain.mjs';

// Checkpoints must come from a trusted source: their hashes do not authenticate them.
// Replay the latest observation only; this does not merge the donor's other history.
export async function prepareCheckpointReplay({ previousCheckpoint, observationCheckpoint, outputDir } = {}) {
  for (const [label, value] of Object.entries({ previousCheckpoint, observationCheckpoint, outputDir })) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must name a directory.`);
  }
  const previous = resolve(previousCheckpoint);
  const observation = resolve(observationCheckpoint);
  const output = resolve(outputDir);
  if (previous === observation) throw new Error('Previous and observation checkpoints must be distinct.');
  for (const input of [previous, observation]) {
    const within = relative(input, output);
    if (!within || (!within.startsWith(`..${sep}`) && within !== '..' && !within.startsWith(sep))) {
      throw new Error('Candidate output must be outside both checkpoints.');
    }
  }

  const temporary = mkdtempSync(join(tmpdir(), 'globalgov-observation-'));
  try {
    // Restore first, so the checkpoint manifest, SQLite integrity, source metadata,
    // record counts and generated details are validated before any replay.
    const restored = await restoreCheckpoint({ stateDir: join(temporary, 'state'), checkpointDir: observation });
    const db = new DatabaseSync(restored.database, { readOnly: true });
    let snapshot;
    try {
      const run = db.prepare('SELECT id,source_id,started_at,observed_at,source_version,row_count,quarantined_count,content_hash,full_content_hash FROM collection_runs ORDER BY id DESC LIMIT 1').get();
      if (!run || run.source_id !== SOURCE.id || !/^[a-f0-9]{64}$/.test(run.full_content_hash || '')) {
        throw new Error('Observation lacks a complete, verifiable source fingerprint.');
      }
      const rows = db.prepare('SELECT id,content_json FROM opportunities WHERE source_id=? AND present=1').all(SOURCE.id)
        .map(({ id, content_json }) => {
          const row = JSON.parse(content_json);
          if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Observation contains an invalid record.');
          const { contentHash, fullTextSignatures, ...record } = row;
          if (id !== row.id || digest(record) !== contentHash) throw new Error('Observation record does not match its fingerprint.');
          return row;
        }).sort((a, b) => a.id.localeCompare(b.id));
      const quarantined = db.prepare('SELECT opportunity_id FROM collection_quarantines WHERE run_id=? ORDER BY opportunity_id').all(run.id).map(row => row.opportunity_id);
      if (rows.length !== run.row_count || quarantined.length !== run.quarantined_count ||
          digest([rows.map(row => [row.id, row.contentHash]), quarantined]) !== run.content_hash ||
          digest([rows.map(row => [row.id, row.contentHash, row.fullTextSignatures]), quarantined]) !== run.full_content_hash) {
        throw new Error('Observation does not match its complete source fingerprint.');
      }
      snapshot = { source: SOURCE, startedAt: run.started_at, observedAt: run.observed_at,
        sourceVersion: run.source_version, rows, quarantined };
    } finally { db.close(); }

    // The standard candidate pipeline preserves prior history, applies all normal
    // source-order/drop checks, exports a checkpoint and rehearses its restoration.
    return await prepareRefreshCycle({ outputDir: output, previousCheckpoint: previous, collect: async () => snapshot });
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
