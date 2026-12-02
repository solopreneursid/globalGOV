import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePilotData, mergePilotData, parsePilotData, summarizePilot, validateRecord } from '../web/pilot-data.mjs';

const outcome=(values={})=>({completed:'yes',route:'yes',evidence:'yes',help:'no',seconds:120,...values});
const record=(id='P01',values={})=>({id,sequence:'ga-ob',device:'phone',globalgov:outcome(),official:outcome(),issue:'no',note:'The date label was clear.',consent:true,...values});

test('pilot notes round-trip only the supported coded information',()=>{
  const original=[record()];
  assert.deepEqual(parsePilotData(encodePilotData(original)),original);
  for (const invalid of [record('Sid'),record('P00'),record('P01',{consent:false}),record('P01',{name:'Private'}),record('P01',{globalgov:outcome({seconds:-1})}),record('P01',{note:'x'.repeat(401)})]) {
    assert.throws(()=>validateRecord(invalid),/invalid/);
  }
});

test('pilot restore adds new codes and preserves existing edits',()=>{
  const current=record('P01',{note:'Current observation'}), older=record('P01',{note:'Older observation'}), added=record('P02');
  const result=mergePilotData([current],[older,added]);
  assert.deepEqual(result,{sessions:[current,added],added:1,skipped:1});
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:1,study:'nyc-pilot',sessions:[added,added]})),/duplicate/);
  assert.throws(()=>parsePilotData('{broken'),/valid JSON/);
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:2,study:'nyc-pilot',sessions:[]})),/not a supported/);
  assert.throws(()=>parsePilotData('x'.repeat(128*1024+1)),/too large/);
});

test('summary never treats missing, helped or unpaired results as successful',()=>{
  const sessions=[record('P01'),record('P02',{globalgov:outcome({help:'unknown'}),issue:'unknown'}),record('P03',{globalgov:outcome({evidence:'no'}),issue:'yes'}),record('P04',{official:outcome({completed:'no'})})];
  assert.deepEqual(summarizePilot(sessions),{recorded:4,completedBoth:3,globalgovUnassisted:1,concerns:1,issuesUnchecked:1});
  assert.deepEqual(summarizePilot([]),{recorded:0,completedBoth:0,globalgovUnassisted:0,concerns:0,issuesUnchecked:0});
});
