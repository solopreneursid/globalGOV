// Durable source membership evidence using the existing portable audit table.
// Only validated complete source observations participate in absence detection.
// No schema change; no deletion or change of job state in this evidence layer.
import {reconcileMembership} from "./autonomous-engine.mjs";
const ID=/^[a-z0-9][a-z0-9_-]{0,90}$/,HEX=/^[a-f0-9]{64}$/;
function validate(source,s,now){
 if(!ID.test(source)||s?.sourceId!==source||!Number.isSafeInteger(s.observedAt)||s.observedAt<=0||s.observedAt>now||typeof s.complete!=="boolean"||typeof s.validated!=="boolean"||!HEX.test(s.sha256||"")||!Array.isArray(s.references)||s.references.length>1500||s.references.some(x=>typeof x!=="string"||!x||x.length>80)||new Set(s.references).size!==s.references.length)throw Error("membership_evidence_invalid");
 const out={sourceId:source,observedAt:s.observedAt,complete:s.complete,validated:s.validated,sha256:s.sha256,references:[...s.references].sort()};if(new TextEncoder().encode(JSON.stringify(out)).length>65536)throw Error("membership_evidence_budget");return out;
}
export async function recordMembershipEvidence(db,{sourceId,snapshot,now=Date.now()}={}){
 if(!db||!Number.isSafeInteger(now))throw Error("membership_database_required");
 const s=validate(sourceId,snapshot,now),scope="membership:"+sourceId,key=scope+":"+s.observedAt,encoded=JSON.stringify(s);
 // Append-only idempotent observation; conflicting replay is rejected.
 const write=await db.prepare("INSERT INTO source_ingest_runs(id,source_id,started_at,finished_at,state,received,accepted,discarded,details) VALUES(?,?,?,?,'ok',?,?,0,?) ON CONFLICT(id) DO NOTHING").bind(key,scope,s.observedAt,s.observedAt,s.references.length,s.references.length,encoded).run();
 if(write?.meta?.changes===0){const old=await db.prepare("SELECT details FROM source_ingest_runs WHERE id=? AND source_id=?").bind(key,scope).first();if(old?.details!==encoded)throw Error("membership_conflicting_replay");}
 else if(write?.meta?.changes!==1)throw Error("membership_write_unconfirmed");
 const result=await db.prepare("SELECT details FROM source_ingest_runs WHERE source_id=? AND started_at<=? ORDER BY started_at DESC LIMIT 2").bind(scope,s.observedAt).all();
 const list=(result.results||[]).map(x=>validate(sourceId,JSON.parse(x.details),now));
 if(list.length<2)return {hide:[],withdraw:[],reason:"first_observation",recorded:true};
 return {...reconcileMembership({previous:list[1],current:list[0],sourceId,now}),recorded:true};
}
