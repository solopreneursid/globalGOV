import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePreferences, rankOpportunity, makeBaseline, compareWithBaseline, compareUnavailable, assessmentValue } from '../web/intelligence.mjs';
import { sourceSignatures } from '../src/changes.mjs';

const base = { id:'nyc-jobs:1',sourceId:'nyc-jobs',contentHash:'a'.repeat(64), title:'Data Analyst',organization:'City Health',category:'Technology',country:'United States',location:'Brooklyn',employment:'Full-time',deadlineDate:'2026-12-25',requirements:'A degree or equivalent experience.',residency:'Read residency rules.',instructions:'Apply online.' };
const source = {id:'nyc-jobs',sourceVersion:'2026-11-24T20:01:43Z'};
const prepared = row => ({...row,signatures:sourceSignatures(row)});

test('private preferences rank explicit field matches without excluding other opportunities',()=>{
  const p=normalizePreferences({interests:'data analyst, health',location:'brooklyn',employment:'Full-time'});
  const ranked=rankOpportunity(base,p);
  assert.ok(ranked.score > 0);
  assert.deepEqual(ranked.matched,['Role','Organization','Location','Working pattern']);
  assert.deepEqual(rankOpportunity({...base,title:'Planner',organization:'Transit',location:'Queens',employment:''},p),{score:0,matched:[]});
  assert.equal(normalizePreferences({employment:'untrusted'}).employment,'');
});
test('change tracking reports new source evidence but does not infer a change from old data',()=>{
  const saved={baseline:makeBaseline(prepared(base),source)};
  const revised={...base,deadlineDate:'2027-01-15',requirements:'A relevant qualification.',contentHash:'b'.repeat(64)};
  assert.deepEqual(compareWithBaseline(saved,prepared(revised),{...source,sourceVersion:'2026-11-30T20:00:00Z'}),{state:'changed',fields:['Date','Qualifications'],historyIncomplete:true});
  assert.equal(compareWithBaseline(saved,prepared(revised),{...source,sourceVersion:'2026-11-01T00:00:00Z'}).state,'older');
  assert.equal(compareWithBaseline(saved,prepared(revised),source).state,'uncertain');
  assert.equal(compareWithBaseline({},prepared(base),source).state,'untracked');
  assert.equal(compareWithBaseline({baseline:{...saved.baseline,signatures:{}}},prepared(revised),{...source,sourceVersion:'2026-11-30T20:00:00Z'}).state,'untracked');
  assert.equal(compareUnavailable(saved,{...source,quarantinedIds:[]},base.id),'not_listed');
  assert.equal(compareUnavailable(saved,{...source,quarantinedIds:[base.id]},base.id),'conflicted');
  assert.equal(compareUnavailable(saved,{...source,quarantinedIds:null},base.id),'unavailable');
  assert.equal(compareUnavailable(saved,{...source,sourceVersion:'2026-11-01T00:00:00Z',quarantinedIds:[base.id]},base.id),'older');
  assert.equal(compareUnavailable(saved,null,base.id),'unavailable');
});
test('legacy personal assessments remain private and understandable after the upgrade',()=>{
  assert.equal(assessmentValue({check:'yes'},'qualifications'),'appears_yes');
  assert.equal(assessmentValue({check:'unsure'},'qualifications'),'interpretation');
  assert.equal(assessmentValue({check:'no'},'residency'),'unknown');
  assert.equal(assessmentValue({assessments:{residency:'appears_no'}},'residency'),'appears_no');
});

test('full-text tracking detects changes beyond excerpts and does not invent a legacy baseline',()=>{
  const full={qualifications:'1'.repeat(64),residency:'2'.repeat(64),description:'3'.repeat(64),application:'4'.repeat(64)};
  const record={...prepared(base),fullTextSignatures:full};
  const saved={baseline:makeBaseline(record,source)};
  const changed={...record,fullTextSignatures:{...full,qualifications:'5'.repeat(64)}};
  assert.deepEqual(compareWithBaseline(saved,changed,{...source,sourceVersion:'2026-11-30T20:00:00Z'}),{state:'changed',fields:['Qualifications'],historyIncomplete:false});
  assert.equal(compareWithBaseline(saved,changed,source).state,'uncertain');
  const legacy={baseline:{...saved.baseline,fullTextSignatures:null}};
  assert.equal(compareWithBaseline(legacy,record,{...source,sourceVersion:'2026-11-30T20:00:00Z'}).state,'upgrade');
  assert.equal(compareWithBaseline(saved,{...record,fullTextSignatures:null},{...source,sourceVersion:'2026-11-30T20:00:00Z'}).state,'partial');
});
