import { exportCheckpoint, restoreCheckpoint } from '../src/checkpoint.mjs';

const [operation, stateDir, directory, ...extra] = process.argv.slice(2);
if (!['export', 'restore'].includes(operation) || !stateDir || !directory || extra.length) {
  throw new Error('Usage: node scripts/checkpoint.mjs <export|restore> <state-directory> <checkpoint-directory>');
}
try {
  const result = operation === 'export'
    ? await exportCheckpoint({ stateDir, destination: directory })
    : await restoreCheckpoint({ stateDir, checkpointDir: directory });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(`Checkpoint ${operation} failed: ${error.message}`);
  process.exitCode = 1;
}
