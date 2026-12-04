import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePilotData, mergePilotData, parsePilotData, summarizePilot, minuteSuccess, validateRecord } from '../web/pilot-data.mjs';

const outcome=(values={})=>({completed:'yes',route:'yes',evidence:'yes',help:'no',seconds:120,...values});
const record=(id='P01',values={})=>({id,sequence:'ga-ob',device:'phone',globalgov:outcome(),official:outcome(),issue:'no',note:'The date label was clear.',consent:true,tasks:{a:'793614',b:'813376',checkedOn:'2026-12-02',sessionOn:'2026-12-02'},...values});

test('pilot notes round-trip only the supported coded information',()=>{
  const original=[record()];
  assert.deepEqual(parsePilotData(encodePilotData(original)),original);
  for (const invalid of [record('Sid'),record('P00'),record('P01',{consent:false}),record('P01',{name:'Private'}),record('P01',{globalgov:outcome({seconds:-1})}),record('P01',{note:'x'.repeat(401)}),record('P01',{tasks:{a:'1',b:'1',checkedOn:'2026-12-02',sessionOn:'2026-12-02'}}),record('P01',{tasks:{a:'private-name',b:null,checkedOn:null,sessionOn:null}}),record('P01',{tasks:{a:null,b:null,checkedOn:'2026-02-30',sessionOn:null}}),record('P01',{tasks:{a:null,b:null,checkedOn:null,sessionOn:'2026-02-30'}})]) {
    assert.throws(()=>validateRecord(invalid),/invalid/);
  }
});

test('pilot restore adds new codes and preserves existing edits',()=>{
  const current=record('P01',{note:'Current observation'}), older=record('P01',{note:'Older observation'}), added=record('P02');
  const result=mergePilotData([current],[older,added]);
  assert.deepEqual(result,{sessions:[current,added],added:1,skipped:1});
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:3,study:'nyc-pilot',sessions:[added,added]})),/duplicate/);
  assert.throws(()=>parsePilotData('{broken'),/valid JSON/);
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:5,study:'nyc-pilot',sessions:[]})),/not a supported/);
  assert.throws(()=>parsePilotData('x'.repeat(128*1024+1)),/too large/);
});

test('summary never treats missing, helped or unpaired results as successful',()=>{
  const sessions=[record('P01'),record('P02',{globalgov:outcome({help:'unknown'}),issue:'unknown'}),record('P03',{globalgov:outcome({evidence:'no'}),issue:'yes'}),record('P04',{official:outcome({completed:'no'})})];
  assert.deepEqual(summarizePilot(sessions),{recorded:4,completedBoth:3,globalgovUnassisted:1,decisionEligible:1,concerns:1,issuesUnchecked:1,taskContextMissing:0,taskDateMismatch:0,timedPairs:1,globalgovFaster:0,officialFaster:0,tied:1});
  assert.deepEqual(summarizePilot([]),{recorded:0,completedBoth:0,globalgovUnassisted:0,decisionEligible:0,concerns:0,issuesUnchecked:0,taskContextMissing:0,taskDateMismatch:0,timedPairs:0,globalgovFaster:0,officialFaster:0,tied:0});
});

test('older notes remain readable and missing task context is not invented',()=>{
  const {tasks,...legacy}=record();
  const decoded=parsePilotData(JSON.stringify({schemaVersion:1,study:'nyc-pilot',sessions:[legacy]}));
  assert.deepEqual(decoded[0].tasks,{a:null,b:null,checkedOn:null,sessionOn:null});
  assert.equal(decoded[0].note,legacy.note);
  assert.equal(summarizePilot(decoded).taskContextMissing,1);
  assert.equal(summarizePilot(decoded).timedPairs,0);
  assert.equal(JSON.parse(encodePilotData(decoded)).schemaVersion,3);
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:1,study:'nyc-pilot',sessions:[{...legacy,tasks}]})),/unsupported/);
});

test('version 2 notes retain their examples but do not invent a session date',()=>{
  const original=record();
  const {sessionOn,...oldTasks}=original.tasks;
  const oldRecord={...original,tasks:oldTasks};
  const decoded=parsePilotData(JSON.stringify({schemaVersion:2,study:'nyc-pilot',sessions:[oldRecord]}));
  assert.deepEqual(decoded[0].tasks,{...oldTasks,sessionOn:null});
  assert.equal(summarizePilot(decoded).decisionEligible,0);
  assert.equal(summarizePilot(decoded).timedPairs,0);
  assert.throws(()=>parsePilotData(JSON.stringify({schemaVersion:2,study:'nyc-pilot',sessions:[original]})),/invalid/);
});

test('missing or different session dates cannot qualify a task comparison',()=>{
  const sessions=[record('P01'),record('P02',{tasks:{a:'1',b:'2',checkedOn:'2026-12-01',sessionOn:'2026-12-02'}}),record('P03',{tasks:{a:'1',b:'2',checkedOn:'2026-12-02',sessionOn:null}})];
  const summary=summarizePilot(sessions);
  assert.equal(summary.globalgovUnassisted,3);
  assert.equal(summary.decisionEligible,1);
  assert.equal(summary.timedPairs,1);
  assert.equal(summary.taskContextMissing,1);
  assert.equal(summary.taskDateMismatch,1);
});

test('timing comparisons exclude incomplete, assisted and inaccurate task pairs',()=>{
  const sessions=[record('P01',{globalgov:outcome({seconds:90}),official:outcome({seconds:120})}),record('P02',{globalgov:outcome({seconds:130}),official:outcome({seconds:120})}),record('P03',{globalgov:outcome({help:'yes',seconds:20})}),record('P04',{official:outcome({evidence:'unknown'})}),record('P05',{official:outcome({seconds:null})})];
  const summary=summarizePilot(sessions);
  assert.equal(summary.timedPairs,2); assert.equal(summary.globalgovFaster,1); assert.equal(summary.officialFaster,1); assert.equal(summary.tied,0);
});

test('entry-level results survive backup and require exact matching evidence within one minute',()=>{
  const m={source:'1234',employer:'1234',help:'no',requirement:'yes',seconds:60};
  const sessions=[record('P01',{minute:m}),record('P02')];
  assert.deepEqual(parsePilotData(encodePilotData(sessions)),sessions);
  assert.equal(minuteSuccess(m),true);
  for (const override of [{seconds:61},{seconds:null},{employer:null},{employer:'5678'},{help:'yes'},{requirement:'unknown'}]) {
    assert.equal(minuteSuccess({...m,...override}),false);
  }
  assert.throws(()=>encodePilotData([record('P01',{minute:{...m,source:'name'}})]));
});
