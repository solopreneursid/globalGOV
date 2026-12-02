import test from 'node:test';
import assert from 'node:assert/strict';
import { createListBackup, mergeListBackup, MAX_BACKUP_BYTES } from '../web/backup.mjs';

const signatureKeys = ['deadline','qualifications','residency','application','role','location','employment','pay','description'];
const fullKeys = ['qualifications','residency','description','application'];
const baseline = {
  sourceId:'nyc-jobs', sourceVersion:'2026-11-24T20:01:00.000Z', contentHash:'a'.repeat(64),
  signatures:Object.fromEntries(signatureKeys.map(key=>[key,'b'.repeat(64)])),
  fullTextSignatures:Object.fromEntries(fullKeys.map(key=>[key,'c'.repeat(64)])),
  deadlineDate:'2026-12-31', deadlineRaw:'12/31/2026',
  evidenceUrl:'https://data.cityofnewyork.us/resource/kpav-sd4t.json?job_id=123',
  applyUrl:'https://cityjobs.nyc.gov/',
};
const entry = {
  title:'Analyst', organization:'City', reference:'123', sourceId:'nyc-jobs', stage:'applied',
  assessments:{qualifications:'appears_yes',residency:'interpretation'},
  note:'Keep this private.\nSecond line.', baseline,
};
const envelope = entries => JSON.stringify({format:'globalgov-career-list',version:1,exportedAt:'2026-12-01T00:00:00.000Z',entries});

test('a private list backup round-trips notes, assessments and public change baselines',()=>{
  const original={'nyc-jobs:123':entry};
  const file=createListBackup(original,new Date('2026-12-01T00:00:00Z'));
  const restored=mergeListBackup({},file);
  assert.deepEqual(restored.saved,original);
  assert.equal(restored.added,1);
  assert.equal(restored.skipped,0);
  assert.equal(JSON.parse(file).format,'globalgov-career-list');
});

test('restore preserves existing entries and adds only missing records',()=>{
  const current={'nyc-jobs:123':{...entry,note:'newer note'}};
  const incoming={'nyc-jobs:123':entry,'nyc-jobs:456':{...entry,reference:'456',note:'second'}};
  const result=mergeListBackup(current,envelope(incoming));
  assert.equal(result.added,1);
  assert.equal(result.skipped,1);
  assert.equal(result.saved['nyc-jobs:123'].note,'newer note');
  assert.equal(result.saved['nyc-jobs:456'].note,'second');
  assert.deepEqual(Object.keys(current),['nyc-jobs:123']);
});

test('legacy self-assessments and absent full-text baselines remain recoverable',()=>{
  const legacy={'nyc-jobs:123':{title:'Analyst',organization:'City',stage:'saved',check:'yes',note:'note',
    baseline:{...baseline,fullTextSignatures:undefined}}};
  const result=mergeListBackup({},createListBackup(legacy));
  assert.equal(result.saved['nyc-jobs:123'].check,'yes');
  assert.equal(result.saved['nyc-jobs:123'].reference,'123');
  assert.equal(result.saved['nyc-jobs:123'].baseline.fullTextSignatures,null);
});

test('invalid, tampered or oversized backups fail before changing the current list',()=>{
  const current={'nyc-jobs:123':entry};
  for (const body of [
    '{',
    JSON.stringify({format:'globalgov-career-list',version:2,exportedAt:'2026-12-01',entries:{}}),
    envelope({'nyc-jobs:456':{...entry,reference:'wrong'}}),
    envelope({'nyc-jobs:456':{...entry,reference:'456',note:'x'.repeat(2001)}}),
    envelope({'nyc-jobs:456':{...entry,reference:'456',baseline:{...baseline,signatures:{}}}}),
    '{"format":"globalgov-career-list","version":1,"exportedAt":"2026-12-01","entries":{"__proto__":{"note":"polluted"}}}',
    'x'.repeat(MAX_BACKUP_BYTES+1),
  ]) assert.throws(()=>mergeListBackup(current,body));
  assert.deepEqual(Object.keys(current),['nyc-jobs:123']);
  assert.equal(current['nyc-jobs:123'].note,entry.note);
  assert.equal({}.polluted,undefined);
});

test('the exporter refuses unknown application data instead of silently discarding it',()=>{
  assert.throws(()=>createListBackup({'nyc-jobs:123':{...entry,futureField:'important'}}),/unsupported/);
});
