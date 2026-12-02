import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildSite } from '../scripts/build.mjs';
import { copyDatabase, currentGeneration, verifySite, withRefreshLock } from './refresh.mjs';

const MAX_DATABASE_BYTES = 256 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 4096;

function boundedFile(path, limit) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw new Error('Checkpoint contains a missing, invalid or oversized file.');
}

async function databaseHash(path) {
  boundedFile(path, MAX_DATABASE_BYTES);
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length;
    if (bytes > MAX_DATABASE_BYTES) throw new Error('Checkpoint database exceeds the size limit.');
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function removeEmptySidecars(database) {
  const wal = `${database}-wal`, sharedMemory = `${database}-shm`;
  if (existsSync(wal)) {
    const stat = lstatSync(wal);
    if (!stat.isFile() || stat.size !== 0) throw new Error('Checkpoint requires additional SQLite journal data.');
    rmSync(wal);
  }
  if (existsSync(sharedMemory)) {
    if (!lstatSync(sharedMemory).isFile()) throw new Error('Checkpoint has invalid SQLite shared memory.');
    rmSync(sharedMemory);
  }
}

function readManifest(directory) {
  const path = join(directory, 'manifest.json');
  boundedFile(path, MAX_MANIFEST_BYTES);
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
      manifest.format !== 'globalgov-nyc-checkpoint' || manifest.schemaVersion !== 1 ||
      !['createdAt', 'sourceVersion', 'observedAt'].every(key => typeof manifest[key] === 'string' && Number.isFinite(Date.parse(manifest[key]))) ||
      !Number.isInteger(manifest.rowCount) || manifest.rowCount < 1 || manifest.rowCount > 15000 ||
      !Number.isInteger(manifest.quarantinedCount) || manifest.quarantinedCount < 0 || manifest.quarantinedCount > 15000 ||
      typeof manifest.databaseSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.databaseSha256)) {
    throw new Error('Checkpoint manifest is invalid or unsupported.');
  }
  return manifest;
}

const expectedSite = manifest => ({
  count: manifest.rowCount,
  quarantined: manifest.quarantinedCount,
  sourceVersion: manifest.sourceVersion,
  observedAt: manifest.observedAt,
});

export async function exportCheckpoint({ stateDir, destination } = {}) {
  if (!destination) throw new Error('A new checkpoint directory is required.');
  const target = resolve(destination);
  return withRefreshLock(stateDir, async root => {
    const current = currentGeneration(root);
    if (!current) throw new Error('There is no accepted generation to export.');
    verifySite(current.site, expectedSite(current));
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    // Exclusive directory creation prevents an export from replacing an existing backup.
    mkdirSync(target, { mode: 0o700 });
    let completed = false;
    try {
      const database = join(target, 'globalgov.sqlite');
      await copyDatabase(current.database, database, current);
      removeEmptySidecars(database);
      const manifest = {
        format: 'globalgov-nyc-checkpoint', schemaVersion: 1,
        createdAt: new Date().toISOString(), sourceVersion: current.sourceVersion,
        observedAt: current.observedAt, rowCount: current.rowCount,
        quarantinedCount: current.quarantinedCount, databaseSha256: await databaseHash(database),
      };
      writeFileSync(join(target, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      completed = true;
      return { directory: target, ...manifest };
    } finally {
      if (!completed) rmSync(target, { recursive: true, force: true });
    }
  });
}

export async function restoreCheckpoint({ stateDir, checkpointDir, build = buildSite } = {}) {
  if (!checkpointDir) throw new Error('A checkpoint directory is required.');
  const input = resolve(checkpointDir);
  return withRefreshLock(stateDir, async root => {
    if (currentGeneration(root)) throw new Error('Restore requires an empty state; the current generation was not replaced.');
    const manifest = readManifest(input);
    const database = join(input, 'globalgov.sqlite');
    boundedFile(database, MAX_DATABASE_BYTES);

    const generations = join(root, 'generations');
    mkdirSync(generations, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    const stage = join(root, `.candidate-${id}`);
    const generation = join(generations, id);
    const nextPointer = join(root, `.current-${id}.json`);
    let published = false;
    try {
      mkdirSync(stage, { mode: 0o700 });
      // Hash the private copy that will actually be restored, even if the input changes during transfer.
      const inputCopy = join(stage, 'checkpoint.sqlite');
      copyFileSync(database, inputCopy, constants.COPYFILE_EXCL);
      if (await databaseHash(inputCopy) !== manifest.databaseSha256) throw new Error('Checkpoint database hash does not match its manifest.');
      const dbPath = join(stage, 'globalgov.sqlite');
      await copyDatabase(inputCopy, dbPath, manifest);
      removeEmptySidecars(inputCopy);
      rmSync(inputCopy);
      const site = join(stage, 'site');
      await build({ dbPath, outDir: site });
      verifySite(site, expectedSite(manifest), { requireLifeGuide: true });
      const pointer = { schemaVersion: 1, generation: id, sourceVersion: manifest.sourceVersion,
        observedAt: manifest.observedAt, rowCount: manifest.rowCount, quarantinedCount: manifest.quarantinedCount };
      renameSync(stage, generation);
      writeFileSync(nextPointer, `${JSON.stringify(pointer, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(nextPointer, join(root, 'current.json'));
      published = true;
      return { ...pointer, site: join(generation, 'site'), database: join(generation, 'globalgov.sqlite') };
    } finally {
      rmSync(stage, { recursive: true, force: true });
      rmSync(nextPointer, { force: true });
      if (!published) rmSync(generation, { recursive: true, force: true });
    }
  });
}
