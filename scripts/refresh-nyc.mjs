import { resolve } from 'node:path';
import { refreshNYC } from '../src/refresh.mjs';

const args = process.argv.slice(2);
let stateDir = resolve('var/refresh');
let bootstrap;
let stateSet = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--state-dir' && !stateSet && args[i + 1] && !args[i + 1].startsWith('--')) {
    stateDir = resolve(args[++i]); stateSet = true;
  } else if (args[i] === '--bootstrap' && !bootstrap && args[i + 1] && !args[i + 1].startsWith('--')) {
    bootstrap = resolve(args[++i]);
  } else {
    throw new Error('Usage: node scripts/refresh-nyc.mjs [--state-dir directory] [--bootstrap accepted-database]');
  }
}

try {
  const result = await refreshNYC({ stateDir, bootstrap });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(`Refresh did not complete: ${error.message}. Inspect current.json before retrying.`);
  process.exitCode = 1;
}
