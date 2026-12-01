import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createPreviewHandler } from '../src/preview-worker.mjs';

const body = '<h1>globalGOV</h1>';
const detailPath = `/details/${'a'.repeat(64)}.json`;
const asset = (value,type) => ({type,hash:'b'.repeat(64),gzip:gzipSync(value).toString('base64')});
const worker = createPreviewHandler({
  '/index.html':asset(body,'text/html; charset=utf-8'),
  [detailPath]:asset('{"ok":true}','application/json; charset=utf-8'),
});

test('preview serves independently compressed assets with security headers',async()=>{
  const response=await worker.fetch(new Request('https://preview.example/',{headers:{'Accept-Encoding':'gzip'}}));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-encoding'),'gzip');
  assert.equal(gunzipSync(Buffer.from(await response.arrayBuffer())).toString(),body);
  assert.match(response.headers.get('content-security-policy'),/default-src 'self'/);
  assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
  const detail=await worker.fetch(new Request(`https://preview.example${detailPath}`,{headers:{'Accept-Encoding':'gzip'}}));
  assert.match(detail.headers.get('cache-control'),/immutable/);
});

test('preview honors identity encoding, conditional requests and bounded routing',async()=>{
  const identity=await worker.fetch(new Request('https://preview.example/',{headers:{'Accept-Encoding':'gzip;q=0, identity'}}));
  assert.equal(identity.headers.get('content-encoding'),null);
  assert.equal(await identity.text(),body);
  const conditional=await worker.fetch(new Request('https://preview.example/',{headers:{'If-None-Match':identity.headers.get('etag')}}));
  assert.equal(conditional.status,304);
  const head=await worker.fetch(new Request('https://preview.example/',{method:'HEAD',headers:{'Accept-Encoding':'gzip'}}));
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal((await worker.fetch(new Request('https://preview.example/private'))).status,404);
  assert.equal((await worker.fetch(new Request('https://preview.example/',{method:'POST'}))).status,405);
});

test('preview also serves text assets and preserves conditional requests and HEAD',async()=>{
  const textWorker=createPreviewHandler({'/index.html':{type:'text/html; charset=utf-8',hash:'c'.repeat(64),body}});
  const response=await textWorker.fetch(new Request('https://preview.example/',{headers:{'Accept-Encoding':'gzip'}}));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-encoding'),null);
  assert.equal(await response.text(),body);
  assert.equal((await textWorker.fetch(new Request('https://preview.example/',{method:'HEAD'}))).body,null);
  assert.equal((await textWorker.fetch(new Request('https://preview.example/',{headers:{'If-None-Match':response.headers.get('etag')}}))).status,304);
});
