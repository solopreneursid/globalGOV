import test from 'node:test';
import assert from 'node:assert/strict';
import { findPreviousRun, selectPreviousRun } from '../scripts/find-previous-run.mjs';
const accepted = (id, overrides={}) => ({id,status:'completed',conclusion:'success',head_branch:'main',head_repository:{full_name:'solopreneursid/globalGOV'},event:'schedule',...overrides});

test('checkpoint discovery accepts only the newest successful canonical scheduled or manually dispatched run',()=>{
  assert.equal(selectPreviousRun([accepted(9),accepted(8)],10),9);
  assert.equal(selectPreviousRun([accepted(10),accepted(9,{event:'workflow_dispatch'})],10),9);
  assert.equal(selectPreviousRun([],10),null);
  assert.throws(()=>selectPreviousRun([accepted(9,{head_repository:{full_name:'someone/fork'}})],10),/unexpected run/);
  assert.throws(()=>selectPreviousRun([accepted(9,{event:'pull_request'})],10),/unexpected run/);
  assert.throws(()=>selectPreviousRun([accepted(9,{head_branch:'other'})],10),/unexpected run/);
});

test('failed or malformed GitHub history cannot be mistaken for an empty history',async()=>{
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>new Response('',{status:503})}),/HTTP 503/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>new Response('{invalid')}),/invalid/);
  await assert.rejects(findPreviousRun({token:'test',runId:'10',fetcher:async()=>new Response('{}')}),/unavailable/);
  const result=await findPreviousRun({token:'test',runId:'10',fetcher:async url=>{
    assert.equal(url.origin,'https://api.github.com');
    assert.equal(url.searchParams.get('branch'),'main');
    return new Response(JSON.stringify({workflow_runs:[accepted(9)]}));
  }});
  assert.equal(result,9);
});
