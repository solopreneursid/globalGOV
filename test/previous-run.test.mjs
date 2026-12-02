import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseCheckpointSource, findPreviousRun, selectPreviousRun } from '../scripts/find-previous-run.mjs';

const accepted = (id, overrides={}) => ({id,status:'completed',conclusion:'success',head_branch:'main',head_repository:{full_name:'solopreneursid/globalGOV'},event:'schedule',...overrides});
const candidate = (id, conclusion='success', overrides={}) => ({run_id:id,name:'candidate',status:'completed',conclusion,...overrides});
const json = value => new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});

function api(runs, jobsByRun, totalCount=runs.length) {
  return async url => {
    assert.equal(url.origin,'https://api.github.com');
    if (url.pathname.endsWith('/rebuild-refresh.yml/runs')) {
      assert.equal(url.searchParams.get('branch'),'main');
      assert.equal(url.searchParams.get('status'),'success');
      return json({workflow_runs:runs,total_count:totalCount});
    }
    const match=/\/runs\/(\d+)\/jobs$/.exec(url.pathname);
    assert.ok(match);
    assert.equal(url.searchParams.get('filter'),'latest');
    const jobs=jobsByRun[match[1]];
    if (!jobs) return new Response('',{status:503});
    return json({total_count:jobs.length,jobs});
  };
}

test('checkpoint discovery ignores skipped candidate jobs and accepts the newest successful canonical one',async()=>{
  assert.equal(await selectPreviousRun([accepted(10),accepted(9),accepted(8)],10,async id=>id===9?'skipped':'success'),8);
  assert.equal(await selectPreviousRun([accepted(9,{event:'workflow_dispatch'})],10,async()=> 'success'),9);
  assert.equal(await selectPreviousRun([],10,async()=> 'success'),null);
  await assert.rejects(selectPreviousRun([accepted(9,{head_repository:{full_name:'someone/fork'}})],10,async()=> 'success'),/unexpected run/);
  await assert.rejects(selectPreviousRun([accepted(9,{event:'pull_request'})],10,async()=> 'success'),/unexpected run/);
  await assert.rejects(selectPreviousRun([accepted(9,{head_branch:'other'})],10,async()=> 'success'),/unexpected run/);
  await assert.rejects(selectPreviousRun([accepted(9)],10,async()=> 'failure'),/unclear/);
});

test('successful workflow runs with skipped jobs are bypassed without discarding history',async()=>{
  const fetcher=api([accepted(9),accepted(8)],{9:[candidate(9,'skipped')],8:[candidate(8)]});
  assert.equal(await findPreviousRun({token:'test',runId:'10',fetcher}),8);
  assert.equal(await findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9,'skipped')]})}),null);
});

test('a separately protected staging job does not hide the candidate outcome',async()=>{
  const staging=(id,conclusion='skipped')=>({run_id:id,name:'staging-preview',status:'completed',conclusion});
  assert.equal(await findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9),staging(9)]})}),9);
  assert.equal(await findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[staging(9,'success'),candidate(9)]})}),9);
  assert.equal(await findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9,'skipped'),staging(9)]})}),null);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9),candidate(9)]})}),/invalid/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9),{...staging(9),name:'unknown'}]})}),/invalid/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9),staging(8)]})}),/invalid/);
});

test('incomplete, failed or unexpected job history never authorizes a new bootstrap',async()=>{
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>new Response('',{status:503})}),/HTTP 503/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>new Response('{invalid')}),/invalid/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>json({})}),/unavailable/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[]})}),/incomplete/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(8)]})}),/invalid/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{},1)}),/HTTP 503/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:api([accepted(9)],{9:[candidate(9,'skipped')]},31)}),/inspection limit/);
});

test('the first run requires an explicit, pinned history seed and never replaces an accepted run',()=>{
  const hash='a'.repeat(64);
  assert.deepEqual(chooseCheckpointSource({previous:9,event:'schedule'}),{previous:9,seedRunId:'',seedDatabaseSha:''});
  assert.deepEqual(chooseCheckpointSource({event:'workflow_dispatch',seedRunId:'12',seedDatabaseSha:hash}),{previous:null,seedRunId:'12',seedDatabaseSha:hash});
  for (const input of [
    {event:'schedule',seedRunId:'12',seedDatabaseSha:hash},
    {event:'workflow_dispatch'}, {event:'workflow_dispatch',seedRunId:'12'},
    {event:'workflow_dispatch',seedRunId:'12;echo bad',seedDatabaseSha:hash},
    {event:'workflow_dispatch',seedRunId:'12',seedDatabaseSha:'bad'},
    {event:'workflow_dispatch',seedRunId:'9007199254740992',seedDatabaseSha:hash},
  ]) assert.throws(()=>chooseCheckpointSource(input),/trusted seed/);
  assert.throws(()=>chooseCheckpointSource({previous:9,event:'workflow_dispatch',seedRunId:'12',seedDatabaseSha:hash}),/cannot replace/);
});
