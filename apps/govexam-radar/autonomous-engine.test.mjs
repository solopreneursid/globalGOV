import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {planCollection,classifyNotice,reconcileMembership,cleanupRevisionBatch} from "./autonomous-engine.mjs";
const now=Date.parse("2026-11-30T00:00:00Z"),H=3600000,D=24*H;
const source=(id,x={})=>({id,intervalMs:3*H,fetchBudget:4,byteBudget:1024,priority:5,automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true,...x});
test("scheduler isolates failure, respects access, fairness and resource ceilings",()=>{
 const sources=[source("india"),source("uk"),source("blocked",{reuseApproved:false}),source("new",{priority:10})];
 const p=planCollection({sources,now,history:{india:{lastAttempt:now-H,failures:3,state:"error"},uk:{lastAttempt:now-4*H,failures:0,state:"ok"}}});
 assert.deepEqual(p.selected.map(s=>s.id),["new","uk"]);
 assert.equal(p.deferred.find(s=>s.id==="blocked").reason,"policy_or_adapter_pending");
 assert.equal(p.deferred.find(s=>s.id==="india").reason,"not_due");
 assert.equal(planCollection({sources,now,reservedFetches:31}).selected.length,0);
 assert.equal(planCollection({sources,now,reservedBytes:32*1024*1024}).selected.length,0);
 assert.equal(planCollection({sources:[source("india")],now,history:{india:{lastAttempt:now-D,failures:0,state:"restricted"}}}).selected.length,0);
});
test("expired and stale notices disappear; only authority evidence changes withdrawal state",()=>{
 const n={sourceId:"india",reference:"AD-1",lastSeenAt:now-H,closingAt:new Date(now+H).toISOString(),state:"open"};
 assert.equal(classifyNotice({notice:n,now,maxAgeMs:2*H}).visible,true);
 assert.deepEqual(classifyNotice({notice:n,now,maxAgeMs:H,sourceHealthy:false}),{visible:false,state:"open",reason:"stale_or_unconfirmed"});
 assert.equal(classifyNotice({notice:n,now:now+H,maxAgeMs:2*H}).state,"expired");
 const w={sourceId:"india",reference:"AD-1",kind:"official_cancellation",authorityVerified:true,observedAt:now,sha256:"a".repeat(64)};
 assert.equal(classifyNotice({notice:n,now,maxAgeMs:2*H,withdrawal:w}).state,"withdrawn");
 assert.throws(()=>classifyNotice({notice:n,now,maxAgeMs:2*H,withdrawal:{...w,sourceId:"uk"}}),/withdrawal/);
});
test("complete membership disappearance hides without inferring withdrawal",()=>{
 const a={sourceId:"india",observedAt:now-3*H,complete:true,validated:true,sha256:"a".repeat(64),references:["A","B"]};
 const b={...a,observedAt:now,sha256:"b".repeat(64),references:["B"]};
 assert.deepEqual(reconcileMembership({previous:a,current:b,sourceId:"india",now}).hide,["A"]);
 assert.deepEqual(reconcileMembership({previous:a,current:{...b,complete:false},sourceId:"india",now}).hide,[]);
 assert.deepEqual(reconcileMembership({previous:a,current:b,sourceId:"india",now}).withdraw,[]);
});
test("cleanup dry run and atomic bounded cleanup preserve live notices and recent evidence",async()=>{
 const sql=new DatabaseSync(":memory:");
 try{
  sql.exec("CREATE TABLE official_job_notices(id TEXT PRIMARY KEY,source_id TEXT,life_status TEXT); CREATE TABLE notice_revisions(id INTEGER PRIMARY KEY,notice_id TEXT,source_id TEXT,observed_at INTEGER); INSERT INTO official_job_notices VALUES('expired','india','expired'),('live','india','open');");
  const insert=sql.prepare("INSERT INTO notice_revisions(notice_id,source_id,observed_at) VALUES(?,?,?)");
  for(let i=0;i<300;i++)insert.run("expired","india",now-100*D);
  insert.run("expired","india",now-D);insert.run("live","india",now-100*D);insert.run("missing","india",now-100*D);
  const db={prepare(q){return{bind(...a){return{async first(){return sql.prepare(q).get(...a)},async run(){return{meta:{changes:Number(sql.prepare(q).run(...a).changes)}}}}}}}};
  assert.equal((await cleanupRevisionBatch(db,{now})).eligible,250);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM notice_revisions").get().n,303);
  assert.equal((await cleanupRevisionBatch(db,{now,apply:true})).deleted,250);
  assert.equal((await cleanupRevisionBatch(db,{now,apply:true})).deleted,50);
  assert.equal((await cleanupRevisionBatch(db,{now,apply:true})).deleted,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM official_job_notices").get().n,2);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM notice_revisions").get().n,3);
 }finally{sql.close();}
});

test("existing scheduled lifecycle bounds expiry and revision cleanup without deleting jobs",async()=>{
 const {expireKnownDeadlines}=await import("./notice-lifecycle.mjs");
 const sql=new DatabaseSync(":memory:");
 try{
  sql.exec("CREATE TABLE official_job_notices(id TEXT PRIMARY KEY,source_id TEXT,life_status TEXT,closing_at TEXT); CREATE TABLE notice_revisions(id INTEGER PRIMARY KEY,notice_id TEXT,source_id TEXT,observed_at INTEGER);");
  const insert=sql.prepare("INSERT INTO official_job_notices VALUES(?,?,?,?)");
  for(let i=0;i<300;i++)insert.run("old-"+i,"india","open",new Date(now-H).toISOString());
  insert.run("current","india","open",new Date(now+H).toISOString());
  const db={prepare(q){return{bind(...a){return{async run(){return{meta:{changes:Number(sql.prepare(q).run(...a).changes)}}}}}}}};
  assert.equal((await expireKnownDeadlines(db,now)).expired,250);
  assert.equal((await expireKnownDeadlines(db,now)).expired,50);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM official_job_notices").get().n,301);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM official_job_notices WHERE life_status='open'").get().n,1);
 }finally{sql.close();}
});
