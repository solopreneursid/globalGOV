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

test('temporary timeouts and service failures share a bounded collection retry budget',async()=>{
  let metadataCalls=0, pageCalls=0;
  const delays=[];
  const fetcher=async url=>{
    if (new URL(url).pathname.startsWith('/api/views')) {
      if (++metadataCalls===1) throw new DOMException('Timed out','TimeoutError');
      return response(meta(1700000000));
    }
    if (++pageCalls===1) return new Response('unavailable',{status:503});
    return response([row(1)]);
  };
  const result=await collectNYC({fetcher,wait:async ms=>delays.push(ms)});
  assert.equal(result.rows.length,1);
  assert.deepEqual(delays,[1000,2000]);
  assert.equal(metadataCalls,3);
  assert.equal(pageCalls,2);
});

test('a timeout while reading the source body retries without accepting partial JSON',async()=>{
  let calls=0;
  const delays=[];
  const fetcher=async url=>{
    if (calls++===0) {
      let sent=false;
      return new Response(new ReadableStream({pull(controller){
        if (!sent) { sent=true; controller.enqueue(new TextEncoder().encode('{"id":')); }
        else controller.error(new DOMException('Timed out','TimeoutError'));
      }}),{headers:{'content-type':'application/json'}});
    }
    return new URL(url).pathname.startsWith('/api/views') ? response(meta(1700000000)) : response([row(1)]);
  };
  const result=await collectNYC({fetcher,wait:async ms=>delays.push(ms)});
  assert.equal(result.rows.length,1);
  assert.equal(calls,4);
  assert.deepEqual(delays,[1000]);
});

test('body timeouts cannot exceed the shared retry budget',async()=>{
  let calls=0;
  const fetcher=async()=>{
    calls++;
    return new Response(new ReadableStream({pull(controller){controller.error(new DOMException('Timed out','TimeoutError'));}}),{headers:{'content-type':'application/json'}});
  };
  await assert.rejects(collectNYC({fetcher,wait:async()=>{}}),/Source \/api\/views\/kpav-sd4t\.json failed after the retry budget \(TimeoutError\)/);
  assert.equal(calls,3);
});

test('retries stop after two attempts and never retry permanent or long rate-limit failures',async()=>{
  let calls=0;
  const delays=[];
  await assert.rejects(collectNYC({fetcher:async()=>{calls++;return new Response('',{status:503});},wait:async ms=>delays.push(ms)}),/HTTP 503/);
  assert.equal(calls,3);
  assert.deepEqual(delays,[1000,2000]);
  calls=0;
  await assert.rejects(collectNYC({fetcher:async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'60'}});},wait:async()=>assert.fail('must not retry early')}),/HTTP 429/);
  assert.equal(calls,1);
  calls=0;
  await assert.rejects(collectNYC({fetcher:async()=>{calls++;return new Response('',{status:403});},wait:async()=>assert.fail('must not retry')}),/HTTP 403/);
  assert.equal(calls,1);
});

test('a short Retry-After is honored before retrying',async()=>{
  let calls=0;
  const delays=[];
  const fetcher=async url=>{
    if (calls++===0) return new Response('',{status:503,headers:{'retry-after':'5'}});
    return new URL(url).pathname.startsWith('/api/views') ? response(meta(1700000000)) : response([row(1)]);
  };
  assert.equal((await collectNYC({fetcher,wait:async ms=>delays.push(ms)})).rows.length,1);
  assert.deepEqual(delays,[5000]);
});
