import test from "node:test";import assert from "node:assert/strict";
import {berlinDayStart,toNrwPreviewRow,verifyNrwDetail} from "./nrw-preview.mjs";
import {compileCatalogue} from "./static-publisher.mjs";
const now=Date.parse("2026-11-30T12:00:00Z"),ref="01a95657-34ec-4211-8749-01dde9be09a3",row={sourceId:"de-nrw-public-jobs",sourceRef:ref,jurisdictionId:"DE-NW",title:"Teststelle",employer:"Testbehörde",region:"Düsseldorf",publishedDate:"2026-11-29",closingDate:"2026-12-15",sourcePage:"https://api.karriere.nrw/v1.0/opennrw/stellenausschreibungen/"+ref+"/"};
test("date only conservative cutoff observes winter and summer offsets",()=>{assert.equal(berlinDayStart("2026-12-15"),"2026-12-14T23:00:00.000Z");assert.equal(berlinDayStart("2026-07-15"),"2026-07-14T22:00:00.000Z");assert.throws(()=>berlinDayStart("2026-02-30"));});
test("preview catalogue is isolated from default and indexed production",()=>{const snapshot={rows:[toNrwPreviewRow(row,now)],generatedAt:now,sourceHealthy:true};assert.throws(()=>compileCatalogue(snapshot),/source_or_review_boundary/);assert.throws(()=>compileCatalogue({...snapshot,researchPreview:true,indexable:true,origin:"https://example.com"}));const result=compileCatalogue({...snapshot,researchPreview:true});assert.equal(result.manifest.jobs,1);assert.match(result.files.get("index.html"),/Germany/);const page=[...result.files].find(([k])=>k.startsWith("job/"))[1];assert.match(page,/Closing date: 2026-12-15/);assert.match(page,/Namensnennung/);assert.match(result.files.get("robots.txt"),/Disallow: \//);});
test("detail verifies identity, title and deadline and rejects changes",async()=>{const fetcher=async u=>u.pathname==="/robots.txt"?new Response("User-agent: *\nAllow: /",{headers:{"content-type":"text/plain"}}):Response.json({uuid:ref,title:row.title,deadline:row.closingDate,contact:"not stored"});assert.equal(await verifyNrwDetail(row,{fetcher,sleep:async()=>{}}),true);await assert.rejects(verifyNrwDetail({...row,closingDate:"2026-12-16"},{fetcher,sleep:async()=>{}}),/mismatch/);});

import {nrwRows} from './board-regional-collect.mjs';
test('additional NRW details accumulate only while the fresh index agrees',async()=>{
 const candidates=[1,2,3].map(n=>{
  const id=ref.slice(0,-1)+n;
  return {...row,sourceRef:id,sourcePage:row.sourcePage.replace(ref,id)};
 });
 const verify=async()=>true;
 const first=await nrwRows(candidates,null,now,verify,1);
 const second=await nrwRows(candidates,{rows:first},now+1,verify,1);
 assert.equal(second.length,2);
 assert.equal(second[0].detailCheckedAt,now);
 const changed={...candidates[1],title:'Changed title'};
 const next=await nrwRows([changed,candidates[2]],{rows:second},now+2,verify,1);
 assert.deepEqual(next.map(r=>r.title),['Changed title']);
 assert.equal(next[0].detailCheckedAt,now+2);
 const expired=await nrwRows([changed],{rows:next},now+86400003,async()=>{throw Error('source_http_410')},1);
 assert.deepEqual(expired,[]);
});
