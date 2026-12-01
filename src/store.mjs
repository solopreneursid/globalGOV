import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { digest, SOURCE } from './domain.mjs';
import { changedSourceGroups, hasFullTextSignatures } from './changes.mjs';

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, publisher TEXT NOT NULL, dataset_url TEXT NOT NULL, rights_url TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS collection_runs (id INTEGER PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id), started_at TEXT NOT NULL, observed_at TEXT NOT NULL, source_version TEXT NOT NULL, row_count INTEGER NOT NULL CHECK(row_count>0), quarantined_count INTEGER NOT NULL DEFAULT 0, content_hash TEXT NOT NULL, full_content_hash TEXT);
    CREATE TABLE IF NOT EXISTS opportunities (id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id), reference TEXT NOT NULL, content_json TEXT NOT NULL, content_hash TEXT NOT NULL, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, present INTEGER NOT NULL CHECK(present IN(0,1)), UNIQUE(source_id,reference));
    CREATE TABLE IF NOT EXISTS evidence (opportunity_id TEXT PRIMARY KEY REFERENCES opportunities(id), run_id INTEGER NOT NULL REFERENCES collection_runs(id), source_url TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS observed_events (id INTEGER PRIMARY KEY, opportunity_id TEXT NOT NULL REFERENCES opportunities(id), run_id INTEGER NOT NULL REFERENCES collection_runs(id), event_type TEXT NOT NULL CHECK(event_type IN('first_seen','changed','not_seen','returned','conflicted')), observed_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS collection_quarantines (run_id INTEGER NOT NULL REFERENCES collection_runs(id), opportunity_id TEXT NOT NULL, PRIMARY KEY(run_id,opportunity_id));
    CREATE TABLE IF NOT EXISTS opportunity_revisions (opportunity_id TEXT NOT NULL REFERENCES opportunities(id), run_id INTEGER NOT NULL REFERENCES collection_runs(id), content_hash TEXT NOT NULL, content_json TEXT NOT NULL, PRIMARY KEY(opportunity_id,run_id));
    CREATE TABLE IF NOT EXISTS observed_event_changes (event_id INTEGER NOT NULL REFERENCES observed_events(id), field_group TEXT NOT NULL, PRIMARY KEY(event_id,field_group));
    CREATE INDEX IF NOT EXISTS events_by_opportunity ON observed_events(opportunity_id, id DESC);
    CREATE INDEX IF NOT EXISTS opportunities_source_present ON opportunities(source_id,present);
    INSERT OR IGNORE INTO opportunity_revisions (opportunity_id,run_id,content_hash,content_json)
      SELECT o.id,e.run_id,o.content_hash,o.content_json FROM opportunities o JOIN evidence e ON e.opportunity_id=o.id
      WHERE NOT EXISTS (SELECT 1 FROM opportunity_revisions r WHERE r.opportunity_id=o.id);`);
  if (!db.prepare('PRAGMA table_info(collection_runs)').all().some(column => column.name === 'full_content_hash')) db.exec('ALTER TABLE collection_runs ADD COLUMN full_content_hash TEXT');
  return db;
}

export function saveSnapshot(db, snapshot, { allowLargeDrop = false } = {}) {
  if (!snapshot || snapshot.source?.id !== SOURCE.id || !Array.isArray(snapshot.rows) || !snapshot.rows.length) throw new Error('Invalid or empty snapshot.');
  const seen = new Set();
  for (const r of snapshot.rows) {
    if (!r || r.sourceId !== SOURCE.id || r.id !== `${SOURCE.id}:${r.reference}` || seen.has(r.id) || !hasFullTextSignatures(r.fullTextSignatures)) throw new Error('Invalid or duplicate snapshot record.');
    seen.add(r.id);
  }
  const quarantined = new Set(snapshot.quarantined || []);
  if (!Array.isArray(snapshot.quarantined || []) || quarantined.size !== (snapshot.quarantined || []).length || [...quarantined].some(id => typeof id !== 'string' || !/^nyc-jobs:\d{1,30}$/.test(id) || seen.has(id))) throw new Error('Invalid quarantined identifiers.');
  if (![snapshot.startedAt, snapshot.observedAt, snapshot.sourceVersion].every(x => typeof x === 'string' && Number.isFinite(Date.parse(x)))) throw new Error('Snapshot timestamps are invalid.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = db.prepare('SELECT count(*) AS count FROM opportunities WHERE source_id=? AND present=1').get(SOURCE.id).count;
    const lastRun = db.prepare('SELECT observed_at,source_version,content_hash,full_content_hash FROM collection_runs WHERE source_id=? ORDER BY id DESC LIMIT 1').get(SOURCE.id);
    const hash = digest([snapshot.rows.map(r => [r.id,r.contentHash]),[...quarantined].sort()]);
    const fullHash = digest([snapshot.rows.map(r => [r.id,r.contentHash,r.fullTextSignatures]),[...quarantined].sort()]);
    if (lastRun && (Date.parse(snapshot.observedAt) < Date.parse(lastRun.observed_at) || Date.parse(snapshot.sourceVersion) < Date.parse(lastRun.source_version))) throw new Error('Out-of-order snapshot rejected.');
    if (lastRun && snapshot.sourceVersion === lastRun.source_version && hash !== lastRun.content_hash) throw new Error('Dataset contents changed without a new source version; snapshot rejected.');
    if (lastRun && snapshot.sourceVersion === lastRun.source_version && lastRun.full_content_hash && fullHash !== lastRun.full_content_hash) throw new Error('Dataset full text changed without a new source version; snapshot rejected.');
    if (lastRun && snapshot.sourceVersion === lastRun.source_version && lastRun.full_content_hash && fullHash !== lastRun.full_content_hash) throw new Error('Full source text changed without a new source version; snapshot rejected.');
    if (!allowLargeDrop && previous >= 20 && snapshot.rows.length < previous * 0.5) throw new Error('Snapshot dropped by more than 50%; investigate before accepting.');
    db.prepare(`INSERT INTO sources (id,name,publisher,dataset_url,rights_url) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,publisher=excluded.publisher,dataset_url=excluded.dataset_url,rights_url=excluded.rights_url`).run(SOURCE.id,SOURCE.name,SOURCE.publisher,SOURCE.dataset,SOURCE.rights);
    const result = db.prepare('INSERT INTO collection_runs (source_id,started_at,observed_at,source_version,row_count,quarantined_count,content_hash,full_content_hash) VALUES (?,?,?,?,?,?,?,?)').run(SOURCE.id,snapshot.startedAt,snapshot.observedAt,snapshot.sourceVersion,snapshot.rows.length,quarantined.size,hash,fullHash);
    const runId = result.lastInsertRowid;
    const recordQuarantine = db.prepare('INSERT INTO collection_quarantines (run_id,opportunity_id) VALUES (?,?)');
    for (const id of quarantined) recordQuarantine.run(runId,id);
    const old = db.prepare('SELECT content_hash,content_json,present FROM opportunities WHERE id=?');
    const insert = db.prepare(`INSERT INTO opportunities (id,source_id,reference,content_json,content_hash,first_seen_at,last_seen_at,present) VALUES (?,?,?,?,?,?,?,1)
      ON CONFLICT(id) DO UPDATE SET content_json=excluded.content_json,content_hash=excluded.content_hash,last_seen_at=excluded.last_seen_at,present=1`);
    const evidence = db.prepare(`INSERT INTO evidence (opportunity_id,run_id,source_url) VALUES (?,?,?) ON CONFLICT(opportunity_id) DO UPDATE SET run_id=excluded.run_id,source_url=excluded.source_url`);
    const event = db.prepare('INSERT INTO observed_events (opportunity_id,run_id,event_type,observed_at) VALUES (?,?,?,?)');
    const revision = db.prepare('INSERT INTO opportunity_revisions (opportunity_id,run_id,content_hash,content_json) VALUES (?,?,?,?)');
    const changedField = db.prepare('INSERT INTO observed_event_changes (event_id,field_group) VALUES (?,?)');
    for (const row of snapshot.rows) {
      const previousRow = old.get(row.id);
      const previousContent = previousRow ? JSON.parse(previousRow.content_json) : null;
      const hadFullText = hasFullTextSignatures(previousContent?.fullTextSignatures);
      const fullTextChanged = hadFullText && Object.keys(row.fullTextSignatures).some(key => previousContent.fullTextSignatures[key] !== row.fullTextSignatures[key]);
      insert.run(row.id,SOURCE.id,row.reference,JSON.stringify(row),row.contentHash,snapshot.observedAt,snapshot.observedAt);
      evidence.run(row.id,runId,row.evidenceUrl);
      const type = !previousRow ? 'first_seen' : !previousRow.present ? 'returned' : previousRow.content_hash !== row.contentHash || fullTextChanged ? 'changed' : null;
      if (type) {
        const recorded = event.run(row.id,runId,type,snapshot.observedAt);
        if (previousRow && (previousRow.content_hash !== row.contentHash || fullTextChanged)) {
          for (const group of changedSourceGroups(previousContent, row)) changedField.run(recorded.lastInsertRowid,group);
        }
      }
      if (!previousRow || previousRow.content_hash !== row.contentHash || fullTextChanged || !hadFullText) revision.run(row.id,runId,row.contentHash,JSON.stringify(row));
    }
    const active = db.prepare('SELECT id FROM opportunities WHERE source_id=? AND present=1').all(SOURCE.id);
    const deactivate = db.prepare('UPDATE opportunities SET present=0 WHERE id=?');
    for (const row of active) if (!seen.has(row.id)) { deactivate.run(row.id); event.run(row.id,runId,quarantined.has(row.id) ? 'conflicted' : 'not_seen',snapshot.observedAt); }
    db.exec('COMMIT');
    return { runId: Number(runId), count: snapshot.rows.length, quarantined:quarantined.size, sourceVersion: snapshot.sourceVersion, observedAt: snapshot.observedAt };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function exportCatalogue(db, generatedAt = new Date().toISOString()) {
  const run = db.prepare('SELECT id,observed_at,source_version,row_count,quarantined_count,content_hash,full_content_hash FROM collection_runs WHERE source_id=? ORDER BY id DESC LIMIT 1').get(SOURCE.id);
  if (!run) return emptyCatalogue(generatedAt);
  const quarantined = db.prepare('SELECT opportunity_id FROM collection_quarantines WHERE run_id=? ORDER BY opportunity_id').all(run.id).map(row => row.opportunity_id);
  const events = db.prepare('SELECT id,event_type,observed_at FROM observed_events WHERE opportunity_id=? ORDER BY id DESC LIMIT 8');
  const fields = db.prepare('SELECT field_group FROM observed_event_changes WHERE event_id=? ORDER BY field_group');
  const rows = db.prepare('SELECT id,content_json,first_seen_at,last_seen_at FROM opportunities WHERE source_id=? AND present=1 ORDER BY id').all(SOURCE.id);
  return { schemaVersion: 1, generatedAt, sources: [{ ...SOURCE, observedAt:run.observed_at, sourceVersion:run.source_version, rowCount:run.row_count, quarantinedCount:run.quarantined_count, quarantinedIds:quarantined.length === run.quarantined_count ? quarantined : null, contentHash:run.content_hash, fullContentHash:run.full_content_hash }],
    opportunities: rows.map(row => ({ ...JSON.parse(row.content_json), firstSeenAt:row.first_seen_at, lastSeenAt:row.last_seen_at,
      observations: events.all(row.id).map(e => ({ type:e.event_type, observedAt:e.observed_at, changedFields:fields.all(e.id).map(f => f.field_group) })) })) };
}
export function emptyCatalogue(generatedAt = new Date().toISOString()) { return { schemaVersion:1,generatedAt,sources:[],opportunities:[] }; }
