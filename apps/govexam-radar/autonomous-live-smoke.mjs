// Read-only native-source compatibility rehearsal. All writes stay in an
// ephemeral SQLite database, with no live credentials or deployment.
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {runAutonomousSlot,slotFor,approvedCollectors} from "./autonomous-runtime-core.mjs";
const sql=new DatabaseSync(":memory:");
try{
 sql.exec(readFileSync(new URL("./official-notices.sql",import.meta.url),"utf8"));
 for(const column of ["jurisdiction_code","jurisdiction_name","government_tier","employer_type"])sql.exec("ALTER TABLE official_job_notices ADD COLUMN "+column+" TEXT");
 sql.exec(readFileSync(new URL("./official-notices-revisions.sql",import.meta.url),"utf8"));
 const wrap=(q,values=[])=>({q,values,bind(...args){return wrap(q,args);},async first(){return sql.prepare(q).get(...values)??null;},async all(){return{results:sql.prepare(q).all(...values)};},async run(){return{success:true,meta:{changes:Number(sql.prepare(q).run(...values).changes)}};}});
 const db={prepare:q=>wrap(q),async batch(stmts){sql.exec("BEGIN");try{const result=[];for(const s of stmts)result.push(await s.run());sql.exec("COMMIT");return result;}catch(e){sql.exec("ROLLBACK");throw e;}}};
 const now=slotFor(Date.now());
 const r=await runAutonomousSlot({db,now,maintenance:true,sources:approvedCollectors()});
 const counts=sql.prepare("SELECT source_id,COUNT(*) AS notices FROM official_job_notices GROUP BY source_id ORDER BY source_id").all();
 const audit=sql.prepare("SELECT source_id,state,error_code,accepted FROM source_ingest_runs ORDER BY source_id").all();
 console.log(JSON.stringify({rehearsalOnly:true,actualNetwork:true,scheduledEvidence:false,publicationAuthorized:false,state:r.state,outcomes:r.outcomes.map(({discovered,...o})=>({...o,candidates:discovered.reduce((n,x)=>n+x.candidates.length,0)})),maintenance:r.maintenance,counts,audit}));
 assert.equal(r.state,"ok");
 assert.equal(r.outcomes.length,2);
 assert.ok(r.outcomes.some(o=>o.id==="uk-dfe-teaching-vacancies"&&o.accepted>0));
 assert.ok(r.outcomes.every(o=>o.fetches<=2&&o.bytes<=2*1024*1024));
 assert.equal((await runAutonomousSlot({db,now})).state,"not_due_or_claimed");
}finally{sql.close();}
