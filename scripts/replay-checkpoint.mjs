import { prepareCheckpointReplay } from '../src/checkpoint-observation.mjs';

const [previousCheckpoint, observationCheckpoint, outputDir, ...extra] = process.argv.slice(2);
if (!previousCheckpoint || !observationCheckpoint || !outputDir || extra.length) {
  console.error('Usage: node scripts/replay-checkpoint.mjs <previous-checkpoint> <observation-checkpoint> <new-output-directory>');
  process.exitCode = 1;
} else {
  try {
    console.log(JSON.stringify(await prepareCheckpointReplay({ previousCheckpoint, observationCheckpoint, outputDir }), null, 2));
  } catch (error) {
    console.error(`Checkpoint replay failed: ${error.message}`);
    process.exitCode = 1;
  }
}
