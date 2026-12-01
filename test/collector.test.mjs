import test from 'node:test';
import assert from 'node:assert/strict';
import { collectNYC } from '../src/collector.mjs';
const row = n => ({job_id:String(n),posting_type:'External',business_title:'Analyst',agency:'CITY'});
const response = value => new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const meta = version => ({id:'kpav-sd4t',rowsUpdatedAt:version});
test('collector completes bounded pages and verifies the source version',async()=>{
  const calls=[];
  const fetcher=async url=>{
    calls.push(url); const u=new URL(url);
    if (u.pathname.startsWith('/api/views')) return response(meta(1700000000));
    const offset=Number(u.searchParams.get('$offset'));
    assert.equal(u.searchParams.get('$where'),"posting_type = 'External'");
    assert.equal(u.searchParams.get('$order'),':id');
    return response(offset===0 ? Array.from({length:500},(_,i)=>row(i+1)) : [row(501)]);
  };
  const result=await collectNYC({fetcher,now:()=>new Date('2026-12-01T00:00:00Z')});
  assert.equal(result.rows.length,501); assert.equal(calls.length,4);
  assert.equal(result.sourceVersion,'2023-11-14T22:13:20.000Z');
});
test('collector rejects an unstable dataset version',async()=>{
  let versions=0;
  const fetcher=async url=>new URL(url).pathname.startsWith('/api/views') ? response(meta(1700000000 + versions++)) : response([row(1)]);
  await assert.rejects(collectNYC({fetcher}),/changed during collection/);
});
test('collector refuses unknown metadata, invalid JSON, and empty pages',async()=>{
  await assert.rejects(collectNYC({fetcher:async()=>response({id:'wrong'})}),/identity or dataset version/);
  await assert.rejects(collectNYC({fetcher:async()=>new Response('garbage',{headers:{'content-type':'application/json'}})}),/invalid JSON/);
  await assert.rejects(collectNYC({fetcher:async url=>new URL(url).pathname.startsWith('/api/views') ? response(meta(1700000000)) : response([])}),/No unambiguous/);
});
