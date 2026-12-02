import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { exportCheckpoint, restoreCheckpoint } from './checkpoint.mjs';
import { refreshNYC } from './refresh.mjs';

// A cycle produces a candidate only. It does not publish or overwrite an existing checkpoint.
export async function prepareRefreshCycle({ outputDir, previousCheckpoint, bootstrap = false, collect } = {}) {
  if (typeof outputDir !== 'string' || !outputDir.trim()) throw new Error('A new cycle output directory is required.');
  if (typeof bootstrap !== 'boolean' || Boolean(previousCheckpoint) === bootstrap) {
    throw new Error('Choose exactly one existing checkpoint or explicit bootstrap.');
  }
  if (previousCheckpoint && (typeof previousCheckpoint !== 'string' || !previousCheckpoint.trim())) throw new Error('Invalid checkpoint directory.');
  const output = resolve(outputDir);
  if (previousCheckpoint) {
    const within = relative(resolve(previousCheckpoint), output);
    if (!within || (!within.startsWith(`..${sep}`) && within !== '..' && !within.startsWith(sep))) throw new Error('Candidate output must be outside the previous checkpoint.');
  }
  mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
  mkdirSync(output, { mode: 0o700 });
  let complete = false;
  try {
    const stateDir = join(output, 'state');
    if (previousCheckpoint) await restoreCheckpoint({ stateDir, checkpointDir: previousCheckpoint });
    const current = await refreshNYC({ stateDir, ...(collect ? { collect } : {}) });
    const checkpointDir = join(output, 'checkpoint');
    await exportCheckpoint({ stateDir, destination: checkpointDir });
    const drill = join(output, 'verify-restore');
    const restored = await restoreCheckpoint({ stateDir: drill, checkpointDir });
    if (restored.rowCount !== current.rowCount || restored.quarantinedCount !== current.quarantinedCount ||
        restored.sourceVersion !== current.sourceVersion || restored.observedAt !== current.observedAt) {
      throw new Error('Checkpoint restore does not match the candidate.');
    }
    rmSync(drill, { recursive: true, force: true });
    complete = true;
    return { site: current.site, checkpoint: checkpointDir, sourceVersion: current.sourceVersion,
      observedAt: current.observedAt, rowCount: current.rowCount, quarantinedCount: current.quarantinedCount };
  } finally {
    if (!complete) rmSync(output, { recursive: true, force: true });
  }
}
