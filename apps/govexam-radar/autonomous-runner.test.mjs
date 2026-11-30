import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {claimSlot,runAutonomousSlot,budgetTransport,approvedCollectors} from "./autonomous-runner.mjs";
const now=Date.parse("2026-11-30T00:00:00Z"),H=3600000;
function fixture(){const sql=new DatabaseSync(":memory:");sql.exec(readFileSync(new URL("./official-notices.sql",import.meta.url),"utf8"));const db={prepare(q){return {bind(...a){return{async run(){return{meta:{changes:Number(sql.prepare(q).run(...a).changes)}}},async all(){return{results:sql.prepare(q).all(...a)}}}}}}};return {sql,db};}
test("durable slot claim is exclusive across workers, retries and clock windows",async()=>{const {sql,db}=fixture();try{const claims=await Promise.all(Array.from({length:10},()=>claimSlot(db,now)));assert.equal(claims.filter(Boolean).length,1);assert.equal(await claimSlot(db,now+16*60000),null);assert.ok(await claimSlot(db,now+3*H));assert.equal(sql.prepare("SELECT COUNT(*) n FROM source_ingest_runs").get().n,2);}finally{sql.close();}});
test("runner executes independent sources, isolates failure and prevents repeat spend",async()=>{const {sql,db}=fixture();try{const calls=[];const sources=["india","uk"].map(id=>({id,intervalMs:3*H,fetchBudget:2,byteBudget:2048,priority:5,automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true,async run(db,fetcher){calls.push(id);await fetcher("https://example.test/");return id==="india"?{state:"error",errorCode:"source_http_503"}:{state:"ok",accepted:3};}}));const r=await runAutonomousSlot({db,now,sources,fetcher:async()=>new Response("ok")});assert.equal(r.state,"error");assert.deepEqual(calls,["india","uk"]);assert.equal(r.outcomes[1].accepted,3);assert.equal((await runAutonomousSlot({db,now,sources})).state,"not_due_or_claimed");assert.equal(calls.length,2);}finally{sql.close();}});
test("transport rejects oversized payload and additional requests",async()=>{const t=budgetTransport(async()=>new Response("123456"),{fetchBudget:1,byteBudget:4});await assert.rejects(t.fetch("https://example.test"),/byte_budget/);await assert.rejects(t.fetch("https://example.test"),/transport_budget/);assert.equal(t.counters.fetches,1);assert.equal(approvedCollectors().length,2);assert.ok(approvedCollectors().every(s=>s.reuseApproved&&s.automatedCollectionEnabled));});

test("owned registry has explicit national and subnational coverage and no fabricated ingestion",async()=>{
 const {authorityRegistry,jurisdictionCoverage,groupVerifiedDuplicates}=await import("./authority-registry.mjs");
 const rows=authorityRegistry(),j=jurisdictionCoverage(rows);
 assert.ok(rows.length>=59);assert.ok(j.some(x=>x.code==="IN-ML"));assert.ok(j.some(x=>x.code==="CA-ON"));assert.ok(j.some(x=>x.code==="US-NY-NYC"));assert.ok(rows.every(x=>x.coverage==="official_portal_directory"));
 const a={id:"1",sourceId:"india-isro-opportunities",reference:"AD-1:02",issuerReferenceVerified:true,evidenceSha256:"a".repeat(64),observedAt:now};
 const b={...a,id:"2",sourceId:"isro-india-careers",observedAt:now-1000};
 const unrelated={...a,id:"3",sourceId:"uk-dfe-teaching-vacancies"};
 const r=groupVerifiedDuplicates([a,b,unrelated]);
 assert.equal(r.retained.length,2);assert.equal(r.duplicates.length,1);
 assert.equal(groupVerifiedDuplicates([a,{...b,evidenceSha256:"b".repeat(64)}]).quarantined.length,2);
 assert.equal(groupVerifiedDuplicates([{...a,issuerReferenceVerified:false},{...b,issuerReferenceVerified:false}]).retained.length,2);
});

test("bounded discovery reuses official source bytes and makes no additional fetches",async()=>{
 const {discoverFromCollectedPayload}=await import("./autonomous-runner.mjs");
 const source={url:"https://www.isro.gov.in/ViewAllOpportunities.html",automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true};
 const bytes=Buffer.from('<a href="/Recruitment/new.pdf">Recruitment notice</a><a href="https://example.com/jobs">untrusted</a>');
 const payload={url:source.url,status:200,contentType:"text/html",bytes};
 const result=await discoverFromCollectedPayload(source,payload);
 assert.equal(result.candidates.length,1);assert.equal(result.publicationAuthorized,false);
 assert.equal(await discoverFromCollectedPayload({...source,reuseApproved:false},payload),null);
 assert.equal(await discoverFromCollectedPayload(source,{...payload,url:"https://evil.gov.in/jobs"}),null);
 const transport=budgetTransport(async()=>new Response(bytes,{headers:{"content-type":"text/html"}}),{fetchBudget:1,byteBudget:2048},{observe:async p=>assert.equal((await discoverFromCollectedPayload(source,p)).candidates.length,1)});
 await transport.fetch(source.url);assert.equal(transport.counters.fetches,1);
});

test("metered hosted database stops subsequent operations and accounts for batch usage",async()=>{const {meterCollectionDb}=await import("./autonomous-runtime-core.mjs");let calls=0;const raw={bind(){return this},async run(){calls++;return{meta:{rows_read:100,rows_written:750}}}};const db={prepare(){return raw}};const usage={reads:0,writes:0},bound=meterCollectionDb(db,usage);await bound.prepare("fixture").run();await bound.prepare("fixture").run();await assert.rejects(bound.prepare("fixture").run(),/budget/);assert.equal(calls,2);assert.equal(usage.writes,1500);});

test("reviewed portable policy restricts target paths, types and access",async()=>{const {constrainTransport}=await import("./autonomous-runtime-core.mjs");const p={host:"example.gov.in",automatedCollectionEnabled:true,allowedPaths:["/jobs"],allowedContentTypes:["application/json"],maxBytes:16,minIntervalMs:5000};let calls=0,clock=now;const transport=constrainTransport(async()=>{calls++;return new Response("{}",{headers:{"content-type":"application/json"}});},p,{clock:()=>clock,sleep:async ms=>{clock+=ms;}});await assert.rejects(transport("https://example.gov.in/unapproved"),/path_blocked/);await assert.rejects(transport("https://example.gov.in/jobs",{method:"POST"}),/path_blocked/);await transport("https://example.gov.in/robots.txt");await transport("https://example.gov.in/jobs");assert.equal(calls,2);assert.equal(clock,now+5000);const bad=constrainTransport(async()=>new Response("html",{headers:{"content-type":"text/html"}}),p);await assert.rejects(bad("https://example.gov.in/jobs"),/type_blocked/);});

test("legacy UK :20 collection is due at the next autonomous :00 slot",()=>{const sources=approvedCollectors(),uk=sources.find(s=>s.id==="uk-dfe-teaching-vacancies");assert.equal(uk.intervalMs,2.5*3600000);});

 test("per-slot budget selects a smaller due source rather than starving it",async()=>{const {sql,db}=fixture();try{const calls=[];const config=(id,fetchBudget,priority)=>({id,intervalMs:3*H,fetchBudget,byteBudget:1024,priority,automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true,async run(){calls.push(id);return{state:"ok",accepted:1};}});const r=await runAutonomousSlot({db,now,sources:[config("oversized",5,10),config("fits",2,1)]});assert.deepEqual(calls,["fits"]);assert.equal(r.collectionState,"attempted");assert.deepEqual(r.deferred,[{id:"oversized",reason:"budget"}]);const idle=await runAutonomousSlot({db,now:now+3*H,sources:[config("oversized",5,10)]});assert.equal(idle.collectionState,"idle");assert.equal(idle.outcomes.length,0);}finally{sql.close();}});
 test("eight durable slots enforce daily reservation ceilings across retries",async()=>{const {sql,db}=fixture();try{let calls=0;const source={id:"bounded",intervalMs:3*H,fetchBudget:2,byteBudget:1024,priority:5,automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true,async run(){calls++;return{state:"ok",accepted:1};}};for(let i=0;i<8;i++){const t=now+i*3*H;const r=await runAutonomousSlot({db,now:t,sources:[source]});assert.equal(r.collectionState,"attempted");assert.equal((await runAutonomousSlot({db,now:t,sources:[source]})).state,"not_due_or_claimed");}assert.equal(calls,8);const ledger=sql.prepare("SELECT COUNT(*) n,SUM(json_extract(details,'$.reservedFetches')) f,SUM(json_extract(details,'$.reservedBytes')) b FROM source_ingest_runs WHERE source_id='globalgov-autonomous-budget'").get();assert.equal(ledger.n,8);assert.equal(ledger.f,32);assert.equal(ledger.b,32*1024*1024);}finally{sql.close();}});
