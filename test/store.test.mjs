import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, saveSnapshot, exportCatalogue } from '../src/store.mjs';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
const row=(id,title='Analyst')=>({job_id:String(id),posting_type:'External',business_title:title,agency:'CITY'});
const snapshot=(rows,time='2026-12-01T12:00:00.000Z',version='2026-11-30T12:00:00.000Z')=>({source:SOURCE,startedAt:time,observedAt:time,sourceVersion:version,...snapshotRows(rows)});
test('reconciliation records changes and absence without calling them cancellations',()=>{
  const db=openStore(':memory:');
  try {
    saveSnapshot(db,snapshot([row(1),row(2)]));
    saveSnapshot(db,snapshot([row(1,'Senior Analyst'),row(3)],'2026-12-02T12:00:00.000Z','2026-12-02T00:00:00.000Z'));
    const output=exportCatalogue(db,'2026-12-02T12:00:00.000Z');
    assert.deepEqual(output.opportunities.map(x=>x.reference),['1','3']);
    assert.equal(output.opportunities[0].observations[0].type,'changed');
    assert.deepEqual(output.opportunities[0].observations[0].changedFields,['role']);
    const revisions=db.prepare("SELECT content_json FROM opportunity_revisions WHERE opportunity_id='nyc-jobs:1' ORDER BY run_id").all().map(x=>JSON.parse(x.content_json).title);
    assert.deepEqual(revisions,['Analyst','Senior Analyst']);
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:2' ORDER BY id DESC LIMIT 1").get().event_type,'not_seen');
    saveSnapshot(db,snapshot([row(1,'Senior Analyst'),row(2)],'2026-12-03T12:00:00.000Z','2026-12-03T00:00:00.000Z'));
    assert.equal(exportCatalogue(db).opportunities.find(x=>x.reference==='2').observations[0].type,'returned');
  } finally {db.close();}
});

test('existing snapshots gain a baseline revision without inventing old events',()=>{
  const dir=mkdtempSync(join(tmpdir(),'globalgov-migration-'));
  const path=join(dir,'store.sqlite');
  let db=openStore(path);
  try {
    saveSnapshot(db,snapshot([row(1)]));
    db.exec('DELETE FROM opportunity_revisions');
    db.close();
    db=openStore(path);
    assert.equal(db.prepare('SELECT count(*) AS n FROM opportunity_revisions').get().n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM observed_events').get().n,1);
  } finally {db.close();rmSync(dir,{recursive:true,force:true});}
});
test('a suspicious source drop rolls back all state until explicitly investigated',()=>{
  const db=openStore(':memory:');
  try {
    saveSnapshot(db,snapshot(Array.from({length:20},(_,i)=>row(i+1))));
    assert.throws(()=>saveSnapshot(db,snapshot([row(1)],'2026-12-02T12:00:00.000Z','2026-12-02T00:00:00.000Z')),/more than 50%/);
    assert.equal(exportCatalogue(db).opportunities.length,20);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM collection_runs').get().n,1);
    saveSnapshot(db,snapshot([row(1)],'2026-12-02T12:00:00.000Z','2026-12-02T00:00:00.000Z'),{allowLargeDrop:true});
    assert.equal(exportCatalogue(db).opportunities.length,1);
  } finally {db.close();}
});
test('empty databases never produce invented opportunities',()=>{
  const db=openStore(':memory:');try {const output=exportCatalogue(db);assert.deepEqual(output.sources,[]);assert.deepEqual(output.opportunities,[]);} finally {db.close();}
});

test('a stale or inconsistent source version cannot replace a newer accepted catalogue',()=>{
  const db=openStore(':memory:');
  try {
    saveSnapshot(db,snapshot([row(1)]));
    assert.throws(()=>saveSnapshot(db,snapshot([row(1,'Changed')])),/without a new source version/);
    assert.throws(()=>saveSnapshot(db,snapshot([row(1)],'2026-12-02T12:00:00.000Z','2026-11-29T00:00:00.000Z')),/Out-of-order/);
    assert.equal(exportCatalogue(db).opportunities[0].title,'Analyst');
  } finally {db.close();}
});

test('conflicting records are withheld without being described as missing',()=>{
  const db=openStore(':memory:');
  try {
    saveSnapshot(db,snapshot([row(1),row(2)]));
    const next=snapshot([row(1),row(2),row(2,'Conflicting title')],'2026-12-02T12:00:00.000Z','2026-12-02T00:00:00.000Z');
    const result=saveSnapshot(db,next);
    assert.equal(result.quarantined,1);
    assert.equal(exportCatalogue(db).sources[0].quarantinedCount,1);
    assert.deepEqual(exportCatalogue(db).sources[0].quarantinedIds,['nyc-jobs:2']);
    assert.equal(db.prepare("SELECT event_type FROM observed_events WHERE opportunity_id='nyc-jobs:2' ORDER BY id DESC LIMIT 1").get().event_type,'conflicted');
    assert.equal(exportCatalogue(db).opportunities.length,1);
    db.exec('DELETE FROM collection_quarantines');
    assert.equal(exportCatalogue(db).sources[0].quarantinedIds,null, 'older runs with incomplete quarantine evidence are unknown');
    saveSnapshot(db,snapshot([row(1)],'2026-12-03T12:00:00.000Z','2026-12-03T00:00:00.000Z'));
    assert.deepEqual(exportCatalogue(db).sources[0].quarantinedIds,[]);
  } finally {db.close();}
});

test('new source versions record text changes beyond an excerpt while same-version changes are rejected',()=>{
  const db=openStore(':memory:');
  const prefix='x'.repeat(8000);
  const first={...row(1),minimum_qual_requirements:prefix+'A'};
  const second={...row(1),minimum_qual_requirements:prefix+'B'};
  try {
    saveSnapshot(db,snapshot([first]));
    assert.throws(()=>saveSnapshot(db,snapshot([second],'2026-12-01T12:01:00.000Z','2026-11-30T12:00:00.000Z')),/full text changed without a new source version/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM collection_runs').get().n,1);
    saveSnapshot(db,snapshot([second],'2026-12-02T12:00:00.000Z','2026-12-02T00:00:00.000Z'));
    const record=exportCatalogue(db).opportunities[0];
    assert.equal(record.observations[0].type,'changed');
    assert.deepEqual(record.observations[0].changedFields,['qualifications']);
    assert.equal(db.prepare('SELECT count(*) AS n FROM opportunity_revisions').get().n,2);
  } finally {db.close();}
});

test('legacy databases establish full-text baselines without inventing historical changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'globalgov-fulltext-'));
  const path=join(dir,'store.sqlite');
  let db=openStore(path);
  try {
    saveSnapshot(db,snapshot([row(1)]));
    const old=JSON.parse(db.prepare('SELECT content_json FROM opportunities').get().content_json);
    delete old.fullTextSignatures;
    db.prepare('UPDATE opportunities SET content_json=?').run(JSON.stringify(old));
    db.exec('ALTER TABLE collection_runs DROP COLUMN full_content_hash');
    db.close();
    db=openStore(path);
    assert.equal(exportCatalogue(db).sources[0].fullContentHash,null);
    saveSnapshot(db,snapshot([row(1)],'2026-12-01T12:01:00.000Z','2026-11-30T12:00:00.000Z'));
    assert.match(exportCatalogue(db).sources[0].fullContentHash,/^[a-f0-9]{64}$/);
    assert.equal(db.prepare("SELECT count(*) AS n FROM observed_events WHERE event_type='changed'").get().n,0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM opportunity_revisions').get().n,2);
  } finally {db.close();rmSync(dir,{recursive:true,force:true});}
});
