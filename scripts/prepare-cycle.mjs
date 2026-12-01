import { prepareRefreshCycle } from '../src/cycle.mjs';

const args = process.argv.slice(2);
let options;
if (args.length === 2 && args[0] === '--bootstrap') options = { bootstrap: true, outputDir: args[1] };
else if (args.length === 3 && args[0] === '--previous') options = { previousCheckpoint: args[1], outputDir: args[2] };
else throw new Error('Usage: node scripts/prepare-cycle.mjs --bootstrap <new-output-directory> | --previous <checkpoint-directory> <new-output-directory>');
try {
  console.log(JSON.stringify(await prepareRefreshCycle(options), null, 2));
} catch (error) {
  console.error(`Refresh candidate failed: ${error.message}`);
  process.exitCode = 1;
}
