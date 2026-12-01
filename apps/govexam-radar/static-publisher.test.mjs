import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {compileCatalogue,LIMITS} from "./static-publisher.mjs";
import {buildRelease} from "./static-build.mjs";
import {SNAPSHOT_SQL,acquireSnapshot} from "./static-snapshot.mjs";
import {verifyStaticTarget} from "./static-deploy-preflight.mjs";
import {collectionSlot,reserveCollection,BUDGET,runZeroCostCollection} from "./zero-cost-collector.mjs";
const now=Date.parse("2026-11-28T12:00:00Z"),hour=3600000;
const row={source_id:"uk-dfe-teaching-vacancies",title:"Synthetic <test> role",employer:"Synthetic school",region:"Test region",source_page:"https://teaching-vacancies.service.gov.uk/jobs/synthetic-role",closing_at:new Date(now+hour).toISOString(),last_seen_at:now-1000,review_state:"official_feed_unreviewed",life_status:"open"};
const snapshot={rows:[row],generatedAt:now,sourceHealthy:true};
test("static catalogue has no runtime API calls and escapes upstream content",()=>{
 const a=compileCatalogue(snapshot),b=compileCatalogue(snapshot);
 assert.equal(a.manifest.digest,b.manifest.digest);
 const path=[...a.files.keys()].find(p=>p.startsWith("job/"));
 assert.match(a.files.get(path),/Synthetic &lt;test&gt; role/);
 assert.match(a.files.get(path),/noindex,nofollow/);
 assert.match(a.files.get(path),new RegExp("data-until=\""+(now+hour)+"\""));
 assert.doesNotMatch(a.files.get(path),/JobPosting/);
 assert.doesNotMatch(a.files.get("catalogue.js"),/\/api\//);
 assert.doesNotThrow(()=>new Function(a.files.get("catalogue.js")));
 assert.equal(JSON.parse(a.files.get("index/manifest.json")).count,1);
 assert.equal(a.files.get("robots.txt"),"User-agent: *\nDisallow: /\n");
});
test("source, duplicate, expiry, unhealthy and file budgets fail closed",()=>{
 for(const changed of [{source_id:"manitoba-jobs"},{source_page:"https://teaching-vacancies.service.gov.uk.evil.test/jobs/x"},{closing_at:new Date(now).toISOString()},{last_seen_at:now-15*86400000},{review_state:"requires_review"}])assert.throws(()=>compileCatalogue({...snapshot,rows:[{...row,...changed}]}));
 assert.throws(()=>compileCatalogue({...snapshot,sourceHealthy:false}));
 assert.throws(()=>compileCatalogue({...snapshot,rows:[row,row]}),/duplicate/);
 assert.throws(()=>compileCatalogue({...snapshot,rows:Array(LIMITS.jobs+1).fill(row)}));
 assert.throws(()=>compileCatalogue({...snapshot,indexable:true}));
});
test("atomic output does not overwrite existing release or leave an invalid directory",async()=>{
 const root=await mkdtemp(join(tmpdir(),"globalgov-static-"));
 try{
  const output=join(root,"release");
  await buildRelease({snapshot,output});
  const original=await readFile(join(output,"public","index.html"),"utf8");
  await assert.rejects(buildRelease({snapshot,output}),/exists/);
  await assert.rejects(buildRelease({snapshot:{...snapshot,sourceHealthy:false},output:join(root,"invalid")}));
  assert.equal(await readFile(join(output,"public","index.html"),"utf8"),original);
 }finally{await rm(root,{recursive:true,force:true});}
});
function dbFixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec("CREATE TABLE source_ingest_runs(id TEXT,source_id TEXT,started_at INTEGER,finished_at INTEGER,state TEXT,details TEXT,error_code TEXT); CREATE TABLE official_job_notices(id TEXT,source_id TEXT,title TEXT,employer TEXT,region TEXT,source_page TEXT,closing_at TEXT,last_seen_at INTEGER,review_state TEXT,life_status TEXT,source_ref TEXT,stream TEXT);");
 sql.prepare("INSERT INTO official_job_notices VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("test",...Object.values(row),"test-ref","Technical");
 const add=sql.prepare("INSERT INTO source_ingest_runs VALUES(?,?,?,?,?,?,?)");
 for(const t of [now-hour,now-4*hour])add.run(String(t),row.source_id,t,t+100,"ok",'{"origin":"scheduled"}',null);
 return sql;
}
test("D1 snapshot SQL includes only licensed current notices with two native cycles",()=>{
 const db=dbFixture();
 try{
  const args=[row.source_id,now-8*hour,2*hour,now-5*hour,now+60000,row.source_id,new Date(now).toISOString(),now-5*86400000,10001];
  assert.equal(db.prepare(SNAPSHOT_SQL).all(...args).length,1);
  db.prepare("INSERT INTO source_ingest_runs VALUES(?,?,?,?,?,?,?)").run("failure",row.source_id,now-500,now-400,"error","failure","network");
  assert.equal(db.prepare(SNAPSHOT_SQL).all(...args).length,0);
 }finally{db.close();}
});
test("snapshot API refuses unverified cost and oversized responses",async()=>{
 const account="69234e51e08d8013980a7ff869746609",token="synthetic-read-only-token";
 const fetcher=async()=>Response.json({success:true,result:[{success:true,results:[row],meta:{rows_read:100,rows_written:0}}]});
 assert.equal((await acquireSnapshot({account,token,fetcher,now})).usage.rowsRead,100);
 await assert.rejects(acquireSnapshot({account,token,now,fetcher:async()=>Response.json({success:true,result:[{success:true,results:[row],meta:{rows_read:100001,rows_written:0}}]})}),/budget|exceeded/);
 await assert.rejects(acquireSnapshot({account:"wrong",token,fetcher,now}),/credentials/);
});
test("durable SQLite ledger allows eight slots and denies repeated claims",async()=>{
 const sql=new DatabaseSync(":memory:");
 try{
  sql.exec("CREATE TABLE source_ingest_runs(id TEXT PRIMARY KEY,source_id TEXT,started_at INTEGER,finished_at INTEGER,state TEXT,http_status INTEGER,received INTEGER,accepted INTEGER,discarded INTEGER,error_code TEXT,details TEXT);");
  const db={prepare(q){return{bind(...args){return{async run(){const r=sql.prepare(q).run(...args);return{meta:{changes:Number(r.changes)}}}}}}}};
  const start=Date.parse("2026-11-28T00:00:00Z");
  for(let i=0;i<8;i++){const t=start+i*3*hour,s=collectionSlot(t);assert.equal(await reserveCollection(db,s,t),true);assert.equal(await reserveCollection(db,s,t),false);}
  const r=sql.prepare("SELECT COUNT(*) AS n,SUM(json_extract(details,'$.reservedReads')) AS reads,SUM(json_extract(details,'$.reservedWrites')) AS writes,SUM(json_extract(details,'$.reservedFetches')) AS fetches FROM source_ingest_runs").get();
  assert.equal(r.n,8);assert.equal(r.reads,BUDGET.reads);assert.equal(r.writes,BUDGET.writes);assert.equal(r.fetches,BUDGET.fetches);
  assert.equal((await runZeroCostCollection({db,scheduledTime:start,now:start,fetcher:async()=>{throw Error("must not fetch")}})).state,"blocked");
 }finally{sql.close();}
});

test("deployment preflight refuses production, external domains and absent approval",async()=>{
 const account="69234e51e08d8013980a7ff869746609",token="synthetic-pages-test-token";
 const project={name:"globalgov-static",production_branch:"main",source:null,domains:["globalgov-static.pages.dev"]};
 const fetcher=async url=>Response.json({success:true,result:url.includes("/deployments?")?[]:project});
 assert.equal((await verifyStaticTarget({account,token,approved:"true",fetcher,now})).branch,"zero-cost-preview");
 await assert.rejects(verifyStaticTarget({account,token,approved:"false",fetcher,now}),/approval/);
 project.production_branch="zero-cost-preview";
 await assert.rejects(verifyStaticTarget({account,token,approved:"true",fetcher,now}),/unexpected/);
 project.production_branch="main";project.domains.push("globalgov.example.com");
 await assert.rejects(verifyStaticTarget({account,token,approved:"true",fetcher,now}),/unexpected/);
});

test("individual page is unchanged after refresh, changed on amendment and absent on withdrawal",async()=>{
 const second={...row,source_page:"https://teaching-vacancies.service.gov.uk/jobs/second",title:"Second vacancy"};
 const a=compileCatalogue({...snapshot,rows:[row,second]});
 const b=compileCatalogue({...snapshot,generatedAt:now+1000,rows:[{...row,last_seen_at:now},second]});
 const p=[...a.files.keys()].find(p=>p.startsWith("job/")&&a.files.get(p).includes("Synthetic &lt;test&gt;"));
 assert.equal(a.files.get(p),b.files.get(p));
 assert.match(b.files.get(p),/article hidden data-job-id=/);
 const amended=compileCatalogue({...snapshot,rows:[{...row,title:"Amended"},second]});
 assert.notEqual(amended.files.get(p),a.files.get(p));
 const withdrawn=compileCatalogue({...snapshot,rows:[second]});
 assert.equal(withdrawn.files.has(p),false);
 const root=await mkdtemp(join(tmpdir(),"globalgov-incremental-"));
 try{
  const first=join(root,"first"),next=join(root,"next");
  await buildRelease({snapshot:{...snapshot,rows:[row,second]},output:first});
  const r=await buildRelease({snapshot:{...snapshot,generatedAt:now+1000,rows:[second]},output:next,previous:first});
  assert.ok(r.reusedAssets>0);assert.ok(r.changedAssets>0);
  await assert.rejects(readFile(join(next,"public",p)),/ENOENT/);
 }finally{await rm(root,{recursive:true,force:true});}
});
test("ISRO requires complete native snapshots and latest membership independently of UK",()=>{
 const db=dbFixture(),source="india-isro-opportunities";
 try{
  const add=db.prepare("INSERT INTO source_ingest_runs VALUES(?,?,?,?,?,?,?)");
  for(const t of [now-hour,now-4*hour])add.run(source+t,source,t,t+100,"ok",'{"origin":"scheduled","snapshot":"complete"}',null);
  const insert=db.prepare("INSERT INTO official_job_notices VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
  const india={...row,source_id:source,title:"Synthetic Indian engineer",employer:"ISRO",region:"ISRO",source_page:"https://www.isro.gov.in/Recruitment.html",last_seen_at:now-hour};
  insert.run("india-current",...Object.values(india),"india-ref","Technical");
  insert.run("india-old",...Object.values({...india,last_seen_at:now-hour-1}),"old-ref","Technical");
  const args=[row.source_id,now-8*hour,2*hour,now-5*hour,now+60000,row.source_id,new Date(now).toISOString(),now-5*86400000,10001];
  const rows=db.prepare(SNAPSHOT_SQL).all(...args);
  assert.equal(rows.length,2);
  const release=compileCatalogue({...snapshot,rows});
  assert.deepEqual(release.manifest.sources,[source,row.source_id]);
  assert.ok([...release.files.keys()].some(p=>p.startsWith("jobs/india/")));
  add.run("india-failed",source,now-500,now-400,"error","failed","network");
  assert.equal(db.prepare(SNAPSHOT_SQL).all(...args).length,1);
 }finally{db.close();}
});

test("production SEO assets are scoped to explicit HTTPS canonical origin, previews are never indexed",()=>{
 const preview=compileCatalogue(snapshot);
 assert.equal(preview.files.get("robots.txt"),"User-agent: *\nDisallow: /\n");
 assert.match(preview.files.get("404.html"),/noindex,nofollow/);
 assert.doesNotMatch(preview.files.get("sitemap.xml"),/<loc>/);
 const production=compileCatalogue({...snapshot,origin:"https://jobs.example.test",indexable:true});
 const jobPath=[...production.files.keys()].find(p=>p.startsWith("job/"));
 const canonical="https://jobs.example.test/"+jobPath.replace(/index\.html$/,"");
 assert.ok(production.files.get(jobPath).includes('rel="canonical" href="'+canonical+'"'));
 assert.ok(production.files.get("sitemap.xml").includes("<loc>https://jobs.example.test/</loc>"));
 assert.doesNotMatch(production.files.get("sitemap.xml"),/\/job\/|\/jobs\//);
 assert.match(production.files.get(jobPath),/content="noindex,nofollow"/);
 assert.match(production.files.get("index.html"),/content="index,follow"/);
 assert.match(production.files.get("_headers"),/\/job\/\*\n  X-Robots-Tag: noindex, nofollow/);
 assert.match(production.files.get("404.html"),/noindex,nofollow/);
 assert.doesNotMatch(production.files.get(jobPath),/JobPosting/);
 for(const origin of ["http://jobs.example.test","https://jobs.example.test/subpath","https://user@jobs.example.test","https://jobs.example.test:8443"])
  assert.throws(()=>compileCatalogue({...snapshot,origin,indexable:true}),/invalid_origin/);
});

test("Pages preflight uses live-compatible pagination and enforces the 250 deployment cap",async()=>{
 const account="69234e51e08d8013980a7ff869746609",token="synthetic-pages-test-token";
 const project={name:"globalgov-static",production_branch:"main",source:null,domains:["globalgov-static.pages.dev"]};
 const date=new Date(now).toISOString();
 const calls=[];
 const mock=total=>async raw=>{
  const url=new URL(raw);
  if(!url.pathname.endsWith("/deployments"))return Response.json({success:true,result:project});
  const page=Number(url.searchParams.get("page")),size=Number(url.searchParams.get("per_page"));
  assert.equal(size,25);calls.push(page);
  const result=Array.from({length:Math.max(0,Math.min(size,total-(page-1)*size))},(_,i)=>({id:"synthetic-"+((page-1)*size+i),created_on:date}));
  return Response.json({success:true,result,result_info:{page,per_page:size,total_pages:Math.ceil(total/size)}});
 };
 const ok=await verifyStaticTarget({account,token,approved:"true",fetcher:mock(249),now});
 assert.equal(ok.deploymentsThisMonth,249);assert.equal(calls.length,10);
 await assert.rejects(verifyStaticTarget({account,token,approved:"true",fetcher:mock(250),now}),/monthly_deployment_budget/);
});

test("global search partitions remain bounded even with many independent regions",()=>{
 const rows=Array.from({length:100},(_,i)=>({...row,region:"Region "+i,source_page:"https://teaching-vacancies.service.gov.uk/jobs/partition-"+i}));
 const {files}=compileCatalogue({...snapshot,rows});
 const m=JSON.parse(files.get("index/manifest.json"));
 assert.equal(m.shards.length,100);assert.equal(m.globalShards.length,1);
 assert.equal(JSON.parse(files.get(m.globalShards[0].path.slice(1))).rows.length,100);
});

test("scheduled preview refresh uses the exact branch and minimum deployment interval",async()=>{
 const project={name:"globalgov-static",production_branch:"main",source:null,domains:["globalgov-static.pages.dev"]};
 const account="69234e51e08d8013980a7ff869746609",token="synthetic-pages-test-token";
 const run={id:"preview",created_on:new Date(now-60*60000).toISOString(),environment:"preview",latest_stage:{status:"success"},deployment_trigger:{metadata:{branch:"zero-cost-preview"}}};
 const fetcher=async url=>Response.json({success:true,result:url.includes("/deployments?")?[run]:project});
 const verify=clock=>verifyStaticTarget({account,token,approved:"true",fetcher,now:clock});
 assert.equal((await verify(now)).refreshDue,false);
 assert.equal((await verify(now+105*60000)).refreshDue,true);
 run.deployment_trigger.metadata.branch="unrelated";assert.equal((await verify(now)).refreshDue,true);
 run.deployment_trigger.metadata.branch="zero-cost-preview";run.latest_stage.status="failure";assert.equal((await verify(now)).refreshDue,true);
});

test("production launch requires explicit scoped owner approval and two separate fresh scheduled releases",async()=>{
 const {parseProductionApproval,validateScheduledEvidence}=await import("./static-production-approval.mjs");
 assert.equal(parseProductionApproval("",now),null);
 const a={origin:"https://globalgov-static.pages.dev",indexingScope:"homepage-only",ownerApproved:true,sharedAccountCostAccepted:true,primaryBackupSha256:"a".repeat(64),ukBackupSha256:"b".repeat(64),backupVerifiedAt:new Date(now-hour).toISOString(),approvedAt:new Date(now).toISOString()};
 assert.ok(parseProductionApproval(JSON.stringify(a),now));
 for(const change of [{ownerApproved:false},{origin:"https://example.com"},{primaryBackupSha256:"0".repeat(64)},{indexingScope:"all"}])assert.throws(()=>parseProductionApproval(JSON.stringify({...a,...change}),now),/invalid_production_approval/);
 assert.equal(validateScheduledEvidence([now-hour,now-4*hour],now),true);
 assert.equal(validateScheduledEvidence([now-hour,now-hour],now),false);
 assert.equal(validateScheduledEvidence([now-hour,now-8*hour],now),false);
 assert.equal(validateScheduledEvidence([now-6*hour,now-9*hour],now),false);
});

test("production authorization waits without starving preview and cannot override an existing production failure",async()=>{
 const {selectPublicationMode,verifyProductionHistory}=await import("./static-production-approval.mjs");
 const approval={approvedAt:now,backupVerifiedAt:now-hour},preview={mode:"preview",branch:"zero-cost-preview",latestSuccessfulProduction:0},production={mode:"production",branch:"main",latestSuccessfulProduction:0};
 const pending=async()=>{throw Error("production_scheduled_refresh_evidence_pending")};
 const r=await selectPublicationMode({approval,previewTarget:preview,productionTarget:production,verifyHistory:pending});
 assert.equal(r.mode,"preview");assert.equal(r.publicationAuthorized,false);assert.match(r.productionDeferred,/evidence_pending/);
 await assert.rejects(selectPublicationMode({approval,previewTarget:preview,productionTarget:{...production,latestSuccessfulProduction:now-hour},verifyHistory:pending}),/evidence_pending/);
 await assert.rejects(selectPublicationMode({approval,previewTarget:preview,productionTarget:production,verifyHistory:async()=>{throw Error("production_evidence_http_403")}}),/403/);
 assert.equal((await selectPublicationMode({approval:null,previewTarget:preview,productionTarget:production,verifyHistory:()=>{throw Error("must not call")}})).mode,"preview");
 assert.equal((await selectPublicationMode({approval,previewTarget:preview,productionTarget:production,verifyHistory:async()=>true})).publicationAuthorized,true);
 const sha="a".repeat(40);
 const runs=[{id:1,event:"schedule",conclusion:"success",created_at:new Date(now-hour).toISOString()},{id:2,event:"schedule",conclusion:"success",created_at:new Date(now-4*hour).toISOString()}];
 const fetcher=async raw=>{
  const u=new URL(raw);
  if(u.pathname.endsWith("/runs")){
   if(u.searchParams.has("head_sha"))return Response.json({workflow_runs:[{id:3,event:"push",head_sha:sha}]});
   return Response.json({workflow_runs:u.searchParams.get("event")==="schedule"?runs:[]});
  }
  const id=Number(u.pathname.match(/runs\/(\d+)\/jobs$/)[1]);
  return Response.json({jobs:id===3?[{name:"verify",conclusion:"success"},{name:"browser",conclusion:"success"}]:[{name:"refresh-preview",conclusion:"success",completed_at:runs[id-1].created_at,steps:[{name:"Verify published static assets and security headers",conclusion:"success"}]}]});
 };
 assert.equal(await verifyProductionHistory({token:"mock",sha,event:"schedule",initial:true,approval,fetcher,now}),true);
});

test("scheduled refresh requires a tested exact revision and verifies live snapshot before skipping",async()=>{
 const {verifyTestedRevision}=await import("./static-production-approval.mjs");
 const {checkLiveHealth}=await import("./static-live-health.mjs");
 const sha="c".repeat(40);
 const fixture=(status)=>async raw=>Response.json(raw.includes("/jobs?")?{jobs:[{name:"verify",conclusion:"success"},{name:"browser",conclusion:status}]}:{workflow_runs:[{id:1,head_sha:sha,event:"push"}]});
 assert.equal(await verifyTestedRevision({token:"mock",sha,fetcher:fixture("success")}),true);
 await assert.rejects(verifyTestedRevision({token:"mock",sha,fetcher:fixture("failure")}),/tests_unconfirmed/);
 const generatedAt=now-60000,latestDeployment=now-30000,validUntil=generatedAt+6*hour;
 const manifest={generatedAt,validUntil,count:1,globalShards:[{path:"/index/all-0.json",count:1}]};
 const response=async raw=>{
  const url=new URL(raw);assert.equal(url.origin,"https://zero-cost-preview.globalgov-static.pages.dev");
  if(url.pathname==="/index/manifest.json")return Response.json(manifest);
  if(url.pathname==="/")return new Response('<form id="search">',{headers:{"x-robots-tag":"noindex, nofollow","x-content-type-options":"nosniff","content-security-policy":"default-src 'self'; frame-ancestors 'none'"}});
  return Response.json({generatedAt:manifest.generatedAt,rows:[{id:"a".repeat(32),until:validUntil}]});
 };
 assert.equal((await checkLiveHealth({mode:"preview",latestDeployment,now,fetcher:response})).healthy,true);
 manifest.generatedAt-=hour;
 assert.equal((await checkLiveHealth({mode:"preview",latestDeployment,now,fetcher:response})).healthy,false);
 assert.equal((await checkLiveHealth({mode:"preview",latestDeployment,now,fetcher:async()=>new Response("error",{status:503})})).healthy,false);
});

test("full product scope is retained, not replaced by a vacancy index",async()=>{const {files}=compileCatalogue(snapshot);const {productDirectory}=await import("./static-product-ui.mjs");const home=files.get("index.html");for(const id of ["radar","alerts","feeds","saved","community","guide"])assert.match(home,new RegExp('id="'+id+'"'));for(const name of ["UPSC","Staff Selection Commission","Jharkhand Public Service Commission"])assert.ok(home.includes(name));assert.ok(productDirectory().length>=58);assert.match(home,/Community posting is paused/);assert.match(home,/No verified examination-event feed/);assert.doesNotThrow(()=>new Function(files.get("product.js")));assert.doesNotMatch(files.get("product.js"),/\/api\//);});

test("healthy Indian publication is independent of a failed UK source",()=>{
 const db=dbFixture(),source="india-isro-opportunities";
 try{const add=db.prepare("INSERT INTO source_ingest_runs VALUES(?,?,?,?,?,?,?)");for(const t of [now-hour,now-4*hour])add.run(source+t,source,t,t+100,"ok",'{"origin":"scheduled","snapshot":"complete"}',null);
 const india={...row,source_id:source,title:"Synthetic India role",employer:"ISRO",region:"ISRO",source_page:"https://www.isro.gov.in/Recruitment.html",last_seen_at:now-hour};
 db.prepare("INSERT INTO official_job_notices VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("india",...Object.values(india),"india-ref","Technical");
 add.run("uk-failure",row.source_id,now-500,now-400,"error","failure","network");
 const args=[row.source_id,now-8*hour,2*hour,now-5*hour,now+60000,row.source_id,new Date(now).toISOString(),now-5*86400000,10001];
 const rows=db.prepare(SNAPSHOT_SQL).all(...args);assert.deepEqual(rows.map(r=>r.source_id),[source]);assert.equal(compileCatalogue({...snapshot,rows}).manifest.jobs,1);
 }finally{db.close();}
});

test("release assets require revalidation across catalogue generations",()=>{const {files}=compileCatalogue(snapshot);assert.match(files.get("_headers"),/Cache-Control: no-cache, max-age=0, must-revalidate/);assert.doesNotMatch(files.get("_headers"),/max-age=300/);});

test("NYC preview uses exact official evidence links, attribution and date-only wording",()=>{const nyc={...row,source_id:"us-nyc-dcas-open-jobs",source_ref:"1234",source_page:"https://data.cityofnewyork.us/resource/kpav-sd4t.json?job_id=1234&posting_type=External",region:"New York City",closing_at:"2026-12-01T05:00:00.000Z"};const a=compileCatalogue({...snapshot,rows:[row,nyc]});assert.equal(a.manifest.jobs,2);assert.ok(a.manifest.sources.includes(nyc.source_id));assert.ok([...a.files].some(([p,v])=>p.startsWith("job/")&&v.includes("Find this job on NYC Jobs")&&v.includes("date only")));assert.throws(()=>compileCatalogue({...snapshot,rows:[{...nyc,source_ref:"4321"}]}),/reference/);assert.throws(()=>compileCatalogue({...snapshot,rows:[{...nyc,source_page:nyc.source_page+"&extra=1"}]}),/invalid/);});

test("vacancy filter lists only observed countries; directory still includes India",()=>{const result=compileCatalogue(snapshot);const html=result.files.get("index.html");const country=/<select id="country">([\s\S]*?)<\/select>/.exec(html)[1],directory=/<select id="portal-country">([\s\S]*?)<\/select>/.exec(html)[1];assert.match(country,/United Kingdom \(1\)/);assert.doesNotMatch(country,/value="India"/);assert.match(directory,/value="India"/);assert.match(html,/Absence of imported notices does not mean/);});
