import { resolve } from 'node:path';
import { collectNYC } from './collector.mjs';
import { openStore, saveSnapshot } from './store.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'collect-nyc' || args.some(x => x !== '--allow-large-drop')) throw new Error('Usage: node src/cli.mjs collect-nyc [--allow-large-drop]');
  const snapshot = await collectNYC();
  const db = openStore(resolve('var/globalgov.sqlite'));
  try { console.log(JSON.stringify(saveSnapshot(db, snapshot, { allowLargeDrop: args.includes('--allow-large-drop') }), null, 2)); }
  finally { db.close(); }
}
main().catch(error => { console.error(`Collection failed: ${error.message}`); process.exitCode = 1; });
