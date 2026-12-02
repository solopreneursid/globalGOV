import { readFileSync } from 'node:fs';
import { checkLifeSource } from '../src/life-source-monitor.mjs';

const args = process.argv.slice(2);
if ((args.length !== 3 && args.length !== 5) || args[0] !== '--source' || args[2] !== '--access-reviewed' || (args.length === 5 && args[3] !== '--baseline')) {
  console.error('Usage: node scripts/check-life-source.mjs --source SOURCE_ID --access-reviewed [--baseline BASELINE_JSON]');
  process.exitCode = 2;
} else {
  try {
    const baseline = args.length === 5 ? JSON.parse(readFileSync(args[4], 'utf8')) : null;
    const result = await checkLifeSource({ sourceId: args[1], baseline, policyApproved: true });
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 'unchanged') process.exitCode = 1;
  } catch (error) {
    console.error(`Source check failed; no unchanged result can be inferred. ${error.message}`);
    process.exitCode = 2;
  }
}
