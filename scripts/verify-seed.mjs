import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_DATABASE_BYTES = 32 * 1024 * 1024;
export async function verifySeed({ checkpointDir, expectedSha } = {}) {
  if (typeof checkpointDir !== 'string' || !checkpointDir.trim() || typeof expectedSha !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSha)) throw new Error('A trusted checkpoint directory and database SHA-256 are required.');
  const root=resolve(checkpointDir), manifestPath=join(root,'manifest.json'), databasePath=join(root,'globalgov.sqlite');
  for (const [path,limit] of [[manifestPath,4096],[databasePath,MAX_DATABASE_BYTES]]) {
    const stat=lstatSync(path);
    if (!stat.isFile() || stat.size<1 || stat.size>limit) throw new Error('Seed checkpoint contains a missing, invalid or oversized file.');
  }
  for (const suffix of ['-wal','-shm']) {
    const path=databasePath+suffix;
    if (!existsSync(path)) continue;
    const stat=lstatSync(path);
    if (!stat.isFile() || (suffix==='-wal' && stat.size!==0)) throw new Error('Seed checkpoint requires additional SQLite journal data.');
  }
  let manifest;
  try { manifest=JSON.parse(readFileSync(manifestPath,'utf8')); } catch { throw new Error('Seed checkpoint manifest is invalid.'); }
  if (manifest?.format!=='globalgov-nyc-checkpoint' || manifest.schemaVersion!==1 || manifest.databaseSha256!==expectedSha) throw new Error('Seed manifest does not match the trusted database digest.');
  const hash=createHash('sha256'); let size=0;
  for await (const chunk of createReadStream(databasePath)) {
    size+=chunk.length;
    if (size>MAX_DATABASE_BYTES) throw new Error('Seed checkpoint exceeds the size limit.');
    hash.update(chunk);
  }
  if (hash.digest('hex')!==expectedSha) throw new Error('Seed database does not match the trusted digest.');
  return { sourceVersion:manifest.sourceVersion, observedAt:manifest.observedAt, rowCount:manifest.rowCount };
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await verifySeed({checkpointDir:process.argv[2],expectedSha:process.env.SEED_DATABASE_SHA}))); }
  catch(error) { console.error(`Seed verification failed: ${error.message}`); process.exitCode=1; }
}
