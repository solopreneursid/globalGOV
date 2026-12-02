import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDate, normalizeNYC, snapshotRows } from '../src/domain.mjs';

const record = {job_id:'42',posting_type:'External',business_title:'Analyst',agency:'CITY AGENCY',post_until:'02/29/2028',minimum_qual_requirements:'A degree or equivalent experience.'};
test('calendar-only dates are validated without inventing a time zone',()=>{
  assert.equal(calendarDate('02/29/2028'),'2028-02-29');
  assert.equal(calendarDate('2027-02-29'),null);
  assert.equal(calendarDate('2026-12-01T00:00:00.000'),'2026-12-01');
  assert.equal(calendarDate('Until Filled'),null);
  assert.equal(calendarDate('31/12/2026'),null);
  assert.equal(calendarDate('07-DEC-2026'),'2026-12-07');
  assert.equal(calendarDate('29-Feb-2028'),'2028-02-29');
  assert.equal(calendarDate('29-FEB-2027'),null);
  assert.equal(calendarDate('01-XYZ-2026'),null);
});
test('external source records retain qualification evidence and unknown dates',()=>{
  const item=normalizeNYC({...record,post_until:'',full_time_part_time_indicator:'F'});
  assert.equal(item.employment,'Full-time');
  assert.equal(item.id,'nyc-jobs:42'); assert.equal(item.deadlineDate,null);
  assert.equal(item.requirements,'A degree or equivalent experience.');
  assert.equal(new URL(item.evidenceUrl).searchParams.get('job_id'),'42');
  assert.equal(new URL(item.applyUrl).hostname,'cityjobs.nyc.gov');
  assert.throws(()=>normalizeNYC({...record,posting_type:'Internal'}),/not an external/);
  assert.throws(()=>normalizeNYC({...record,job_id:'../../evil'}),/valid job reference/);
});
test('duplicate identities cannot silently replace conflicting evidence',()=>{
  assert.equal(snapshotRows([record,record]).rows.length,1);
  const result=snapshotRows([record,{...record,business_title:'Different'},{...record,job_id:'43'}]);
  assert.deepEqual(result.quarantined,['nyc-jobs:42']);
  assert.equal(result.rows[0].reference,'43');
  assert.throws(()=>snapshotRows([]),/No unambiguous/);
});
test('conflicts after an excerpt boundary are not hidden by truncation',()=>{
  const prefix='x'.repeat(8000);
  const result=snapshotRows([{...record,minimum_qual_requirements:prefix+'A'},{...record,minimum_qual_requirements:prefix+'B'},{...record,job_id:'43'}]);
  assert.deepEqual(result.quarantined,['nyc-jobs:42']);
  assert.equal(result.rows[0].reference,'43');
});
test('full-text signatures preserve evidence beyond the displayed excerpt without changing legacy identity',()=>{
  const prefix='x'.repeat(8000);
  const first=normalizeNYC({...record,minimum_qual_requirements:prefix+'A'});
  const second=normalizeNYC({...record,minimum_qual_requirements:prefix+'B'});
  assert.equal(first.requirements,second.requirements);
  assert.equal(first.contentHash,second.contentHash);
  assert.notEqual(first.fullTextSignatures.qualifications,second.fullTextSignatures.qualifications);
  assert.equal(first.fullTextSignatures.residency,second.fullTextSignatures.residency);
});
