// Disposable CI PostgreSQL only. Never use a live environment or customer records.
import test from "node:test";
import assert from "node:assert/strict";
import {Pool} from "pg";
import {PostgresD1Database} from "./postgres-d1.mjs";
import {claimSlot,runAutonomousSlot} from "./autonomous-runner.mjs";
test("autonomous slot ledger and execution survive concurrent PostgreSQL clients",async()=>{
 if(process.env.PGDATABASE!=="globalgov"||process.env.PGPASSWORD!=="globalgov-ci-only"||process.env.PGHOST!=="127.0.0.1")throw Error("isolated_ci_database_required");
 const pool=new Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT),user:process.env.PGUSER,password:process.env.PGPASSWORD,database:process.env.PGDATABASE,max:4}),db=new PostgresD1Database(pool);
 const now=Date.parse("2026-01-01T00:00:00Z"),next=now+3*3600000;
 try{
  const claims=await Promise.all(Array.from({length:8},()=>claimSlot(db,now)));
  assert.equal(claims.filter(Boolean).length,1);
  let calls=0;
  const sources=[{id:"synthetic-autonomous-test",intervalMs:3600000,fetchBudget:1,byteBudget:1024,priority:1,automatedCollectionEnabled:true,reuseApproved:true,adapterVerified:true,async run(_db,fetcher){calls++;await fetcher("https://example.test/");return {state:"ok",accepted:1};}}];
  const result=await runAutonomousSlot({db,now:next,sources,fetcher:async()=>new Response("fixture")});
  assert.equal(result.state,"ok");assert.equal(calls,1);
  assert.equal((await runAutonomousSlot({db,now:next,sources})).state,"not_due_or_claimed");
  assert.equal(calls,1);
 }finally{await db.prepare("DELETE FROM source_ingest_runs WHERE source_id=? AND started_at IN (?,?)").bind("globalgov-autonomous-budget",now,next).run();await db.close();}
});

 test("membership ledger persists and reconciles through PostgreSQL adapter",async()=>{if(process.env.PGDATABASE!=="globalgov"||process.env.PGPASSWORD!=="globalgov-ci-only"||process.env.PGHOST!=="127.0.0.1")throw Error("isolated_ci_database_required");const {recordMembershipEvidence}=await import("./membership-evidence-store.mjs");const pool=new Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT),user:process.env.PGUSER,password:process.env.PGPASSWORD,database:process.env.PGDATABASE,max:2}),db=new PostgresD1Database(pool);const sourceId="synthetic-membership-test",now=Date.parse("2026-01-01T00:00:00Z"),s=(observedAt,references)=>({sourceId,observedAt,references,complete:true,validated:true,sha256:"a".repeat(64)});try{await recordMembershipEvidence(db,{sourceId,snapshot:s(now,["one","two"]),now});const later=now+3*3600000;const result=await recordMembershipEvidence(db,{sourceId,snapshot:s(later,["one"]),now:later});assert.deepEqual(result.hide,["two"]);assert.deepEqual(result.withdraw,[]);}finally{await db.prepare("DELETE FROM source_ingest_runs WHERE source_id=?").bind("membership:"+sourceId).run();await db.close();}});
