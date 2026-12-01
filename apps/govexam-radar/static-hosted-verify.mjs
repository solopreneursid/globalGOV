// Read-only hosted static integrity and security smoke. Never request application APIs.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const expected=JSON.parse(readFileSync(process.argv[2],"utf8"));
const production=expected.indexable===true;
const origin=production?"https://globalgov-static.pages.dev":"https://zero-cost-preview.globalgov-static.pages.dev";
const seen=new Set();
let transferred=0,requests=0;
async function get(path,status=200){
 assert.match(path,/^\/[a-zA-Z0-9_./-]*$/);assert.ok(!path.includes("..")&&!path.startsWith("//"));
 const r=await fetch(origin+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,status,path);requests++;
 const bytes=await r.arrayBuffer();transferred+=bytes.byteLength;
 assert.ok(transferred<=16*1024*1024,"hosted verification byte budget exceeded");
 return {r,text:new TextDecoder().decode(bytes)};
}
// Cloudflare alias propagation is asynchronous. Retry only a valid older
// generation, never accept a different/newer deployment as this release.
let m;
for(let attempt=0;attempt<10;attempt++){
 const {text:manifest}=await get("/index/manifest.json");
 m=JSON.parse(manifest);
 assert.ok(Number.isSafeInteger(m.generatedAt),"invalid hosted generation");
 if(m.generatedAt===expected.generatedAt)break;
 assert.ok(m.generatedAt<expected.generatedAt,"unexpected newer hosted generation");
 if(attempt===9)throw Error("hosted_alias_generation_not_propagated");
 await new Promise(resolve=>setTimeout(resolve,10000));
}
assert.equal(m.generatedAt,expected.generatedAt);assert.equal(m.count,expected.jobs);
assert.ok(Date.now()<m.validUntil);assert.ok(Array.isArray(m.globalShards)&&m.globalShards.length<=40);
assert.equal(m.shards.reduce((n,s)=>n+s.count,0),m.count);
let first;
for(const shard of m.globalShards){
 assert.match(shard.path,/^\/index\/all-\d+\.json$/);
 const payload=JSON.parse((await get(shard.path)).text);
 assert.equal(payload.generatedAt,m.generatedAt);assert.equal(payload.rows.length,shard.count);
 for(const row of payload.rows){
  assert.match(row.id,/^[a-f0-9]{32}$/);assert.ok(!seen.has(row.id));seen.add(row.id);
  assert.ok(Number.isSafeInteger(row.until)&&row.until<=m.validUntil);
  if(!first&&row.until>Date.now())first=row;
 }
}
assert.equal(seen.size,m.count);assert.ok(first,"no current sample");
const home=await get("/");
if(production){assert.doesNotMatch(home.r.headers.get("x-robots-tag")||"",/noindex/i);assert.match(home.text,/content="index,follow"/);}else assert.match(home.r.headers.get("x-robots-tag")||"",/noindex/i);
assert.match(home.r.headers.get("content-security-policy")||"",/frame-ancestors 'none'/);
assert.equal(home.r.headers.get("x-content-type-options"),"nosniff");
assert.equal(home.r.headers.get("x-frame-options"),"DENY");
assert.match(home.text,/id="search"/);
const robots=(await get("/robots.txt")).text,sitemap=(await get("/sitemap.xml")).text;
if(production){assert.match(robots,/Allow: \/(?:\r?\n|$)/);assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1]),[origin+"/"]);}else{assert.match(robots,/Disallow: \/(?:\r?\n|$)/);assert.doesNotMatch(sitemap,/<loc>/);}
const job=await get("/job/"+first.id+"/");
assert.match(job.r.headers.get("x-robots-tag")||"",/noindex/i);
assert.match(job.text,/content="noindex,nofollow"/);
assert.match(job.text,new RegExp('article hidden data-job-id="'+first.id+'"'));
const active=JSON.parse((await get("/index/active/"+first.id.slice(0,2)+".json")).text);
assert.equal(active.generatedAt,m.generatedAt);
assert.ok(active.jobs[first.id]&&active.jobs[first.id].until===first.until);
assert.match(job.text,new RegExp('data-fingerprint="'+active.jobs[first.id].fingerprint+'"'));
assert.match(active.jobs[first.id].fingerprint,/^[a-f0-9]{64}$/);
assert.match(job.text,production?/href="https:\/\/(teaching-vacancies\.service\.gov\.uk\/jobs\/|www\.isro\.gov\.in\/|data\.cityofnewyork\.us\/resource\/kpav-sd4t\.json\?)/:/href="https:\/\/(teaching-vacancies\.service\.gov\.uk\/jobs\/|www\.isro\.gov\.in\/|data\.cityofnewyork\.us\/resource\/kpav-sd4t\.json\?|api\.karriere\.nrw\/v1\.0\/opennrw\/stellenausschreibungen\/)/);
await get("/job/"+("0".repeat(32))+"/",404);
console.log(JSON.stringify({verifiedStaticPreview:!production,verifiedStaticProduction:production,publicLaunchAuthorized:production,notices:m.count,requests,bytes:transferred,sourceReads:expected.usage?.rowsRead,sourceWrites:expected.usage?.rowsWritten,generatedAt:m.generatedAt}));
