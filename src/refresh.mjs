import { createHash, randomUUID } from 'node:crypto';
import { backup, DatabaseSync } from 'node:sqlite';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { collectNYC } from './collector.mjs';
import { openStore, saveSnapshot } from './store.mjs';
import { buildSite } from '../scripts/build.mjs';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DETAIL = /^details\/[a-f0-9]{64}\.json$/;

function regularFile(path) {
  if (!lstatSync(path).isFile()) throw new Error(`Expected a regular file: ${path}`);
}

function checkDatabase(db) {
  const checks = db.prepare('PRAGMA quick_check').all();
  if (checks.length !== 1 || checks[0].quick_check !== 'ok') throw new Error('Database integrity check failed.');
  if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Database foreign-key check failed.');
}

export function currentGeneration(stateDir) {
  const root = resolve(stateDir);
  const pointer = join(root, 'current.json');
  if (!existsSync(pointer)) return null;
  regularFile(pointer);
  const manifest = JSON.parse(readFileSync(pointer, 'utf8'));
  if (manifest.schemaVersion !== 1 || !ID.test(manifest.generation || '') ||
      !Number.isInteger(manifest.rowCount) || manifest.rowCount < 1 ||
      !Number.isInteger(manifest.quarantinedCount) || manifest.quarantinedCount < 0 ||
      !Number.isFinite(Date.parse(manifest.sourceVersion)) || !Number.isFinite(Date.parse(manifest.observedAt))) {
    throw new Error('Current generation manifest is invalid.');
  }
  const generationDir = join(root, 'generations', manifest.generation);
  if (!lstatSync(generationDir).isDirectory()) throw new Error('Current generation directory is invalid.');
  const database = join(generationDir, 'globalgov.sqlite');
  const site = join(generationDir, 'site');
  regularFile(database);
  if (!lstatSync(site).isDirectory()) throw new Error('Current generation site is invalid.');
  regularFile(join(site, 'catalogue.json'));
  return { ...manifest, database, site };
}

function validateDatabase(source, expected) {
  checkDatabase(source);
  const latest = source.prepare('SELECT id, source_id, source_version, observed_at, row_count, quarantined_count FROM collection_runs ORDER BY id DESC LIMIT 1').get();
  if (!latest || latest.source_id !== 'nyc-jobs' || latest.row_count < 1) throw new Error('Previous database has no accepted NYC source observation.');
  const active = source.prepare('SELECT count(*) AS count FROM opportunities WHERE source_id=? AND present=1').get(latest.source_id).count;
  const quarantined = source.prepare('SELECT count(*) AS count FROM collection_quarantines WHERE run_id=?').get(latest.id).count;
  if (active !== latest.row_count || quarantined !== latest.quarantined_count) throw new Error('Previous database does not match its latest accepted observation.');
  if (expected && (latest.source_version !== expected.sourceVersion || latest.observed_at !== expected.observedAt || latest.row_count !== expected.rowCount || latest.quarantined_count !== expected.quarantinedCount)) {
    throw new Error('Previous database does not match the current manifest.');
  }
}

export async function copyDatabase(sourcePath, destinationPath, expected) {
  regularFile(sourcePath);
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  try { validateDatabase(source, expected); await backup(source, destinationPath); }
  finally { source.close(); }
  const copy = new DatabaseSync(destinationPath, { readOnly: true });
  try { validateDatabase(copy, expected); } finally { copy.close(); }
}

export function verifySite(site, expected, { requireLifeGuide = false } = {}) {
  for (const file of ['index.html', 'style.css', 'app.mjs', 'dates.mjs', 'intelligence.mjs', 'backup.mjs', 'pilot.html', 'pilot.css', 'pilot-app.mjs', 'pilot-data.mjs', 'catalogue.json']) regularFile(join(site, file));
  const guideFiles = ['life-guide.html', 'life-guide.css', 'life-guide.mjs', 'life-data.mjs', 'life-state.mjs'];
  if (requireLifeGuide || guideFiles.some(file => existsSync(join(site, file)))) {
    for (const file of guideFiles) regularFile(join(site, file));
  }
  const catalogue = JSON.parse(readFileSync(join(site, 'catalogue.json'), 'utf8'));
  if (catalogue.schemaVersion !== 2 || !Array.isArray(catalogue.sources) || catalogue.sources.length !== 1 ||
      !Array.isArray(catalogue.opportunities) || catalogue.opportunities.length !== expected.count) throw new Error('Built catalogue has an invalid record count or schema.');
  const source = catalogue.sources[0];
  if (source.id !== 'nyc-jobs' || source.rowCount !== expected.count || source.sourceVersion !== expected.sourceVersion ||
      source.observedAt !== expected.observedAt || source.quarantinedCount !== expected.quarantined) throw new Error('Built catalogue does not match the accepted observation.');
  const ids = new Set();
  for (const record of catalogue.opportunities) {
    if (typeof record.id !== 'string' || ids.has(record.id) || record.sourceId !== source.id || !DETAIL.test(record.detailPath || '')) throw new Error('Built catalogue has an invalid identity or detail path.');
    ids.add(record.id);
    const path = join(site, record.detailPath);
    regularFile(path);
    const bytes = readFileSync(path);
    if (createHash('sha256').update(bytes).digest('hex') !== record.detailPath.slice(8, -5)) throw new Error('Built detail failed its content hash check.');
    const detail = JSON.parse(bytes.toString('utf8'));
    if (detail.id !== record.id || detail.contentHash !== record.contentHash) throw new Error('Built detail does not match its catalogue entry.');
  }
  return { count: ids.size, sourceVersion: source.sourceVersion, observedAt: source.observedAt };
}

export async function withRefreshLock(stateDir, action) {
  if (!stateDir) throw new Error('A refresh state directory is required.');
  const root = resolve(stateDir);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const lock = join(root, 'refresh.lock');
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('Another refresh holds the lock; inspect the lock before removing it.'); throw error; }
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    closeSync(fd); fd = undefined;
    return await action(root);
  } finally {
    if (fd !== undefined) closeSync(fd);
    rmSync(lock, { force: true });
  }
}

export async function refreshNYC({ stateDir, bootstrap, collect = collectNYC, build = buildSite } = {}) {
  return withRefreshLock(stateDir, async root => {
    const generations = join(root, 'generations');
    mkdirSync(generations, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    const stage = join(root, `.candidate-${id}`);
    const generation = join(generations, id);
    const nextPointer = join(root, `.current-${id}.json`);
    let published = false;
    try {
      const previous = currentGeneration(root);
      if (previous && bootstrap) throw new Error('Bootstrap is only permitted when no current generation exists.');
      const snapshot = await collect();
      mkdirSync(stage, { mode: 0o700 });
      const dbPath = join(stage, 'globalgov.sqlite');
      if (previous || bootstrap) await copyDatabase(previous?.database || resolve(bootstrap), dbPath, previous);
      const db = openStore(dbPath);
      let accepted;
      try { accepted = saveSnapshot(db, snapshot); checkDatabase(db); }
      finally { db.close(); }
      const site = join(stage, 'site');
      await build({ dbPath, outDir: site });
      verifySite(site, accepted, { requireLifeGuide: true });
      const manifest = { schemaVersion: 1, generation: id, sourceVersion: accepted.sourceVersion, observedAt: accepted.observedAt, rowCount: accepted.count, quarantinedCount: accepted.quarantined };
      renameSync(stage, generation);
      writeFileSync(nextPointer, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(nextPointer, join(root, 'current.json'));
      published = true;
      return { ...manifest, site: join(generation, 'site'), database: join(generation, 'globalgov.sqlite') };
    } finally {
      rmSync(stage, { recursive: true, force: true });
      rmSync(nextPointer, { force: true });
      if (!published) rmSync(generation, { recursive: true, force: true });
    }
  });
}
