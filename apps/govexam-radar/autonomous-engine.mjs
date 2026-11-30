// Provider-independent policy, scheduling and lifecycle decisions. No network or
// third-party services. Callers supply observations and durable slot accounting.
const H=3600000,D=24*H;
export const ENGINE_LIMITS=Object.freeze({maxSourcesPerSlot:2,fetchesPerDay:32,bytesPerDay:32*1024*1024,maxRecordsPerSource:10000});
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const id=v=>typeof v==="string"&&/^[a-z0-9][a-z0-9_-]{0,99}$/.test(v);
export function planCollection({sources,history={},now=Date.now(),reservedFetches=0,reservedBytes=0,fetchLimit=ENGINE_LIMITS.fetchesPerDay,byteLimit=ENGINE_LIMITS.bytesPerDay,recoveryIds=[]}={}){
 if(!Array.isArray(sources)||sources.length>10000||!int(now,1,Number.MAX_SAFE_INTEGER)||!int(reservedFetches,0,ENGINE_LIMITS.fetchesPerDay)||!int(reservedBytes,0,ENGINE_LIMITS.bytesPerDay)||!int(fetchLimit,0,ENGINE_LIMITS.fetchesPerDay)||!int(byteLimit,0,ENGINE_LIMITS.bytesPerDay)||reservedFetches>fetchLimit||reservedBytes>byteLimit)throw Error("invalid_scheduler_inputs");
 if(!Array.isArray(recoveryIds)||recoveryIds.length>10000||!recoveryIds.every(id))throw Error("invalid_recovery_ids");
 const recovery=new Set(recoveryIds),seen=new Set(),due=[],deferred=[];
 for(const s of sources){
  if(!id(s.id)||seen.has(s.id)||!int(s.intervalMs,H,7*D)||!int(s.fetchBudget,1,16)||!int(s.byteBudget,1,16*1024*1024)||!int(s.priority,0,10))throw Error("invalid_source_configuration");
  seen.add(s.id);
  if(s.automatedCollectionEnabled!==true||s.reuseApproved!==true||s.adapterVerified!==true){deferred.push({id:s.id,reason:"policy_or_adapter_pending"});continue;}
  const h=Object.hasOwn(history,s.id)?history[s.id]:null;
  if(h&&(!int(h.lastAttempt,1,now)||!int(h.failures,0,100)||!["ok","error","restricted"].includes(h.state)))throw Error("invalid_source_history");
  const delay=h?.state==="restricted"?7*D:Math.min(7*D,Math.max(s.intervalMs*2**Math.min(h?.failures||0,5),Number.isSafeInteger(h?.minimumDelayMs)?h.minimumDelayMs:0));
  const next=h?h.lastAttempt+delay:0;
  if(next>now){deferred.push({id:s.id,reason:"not_due",next});continue;}
  due.push({...s,next});
 }
 // Longest-overdue sources first; priority is only a tie-breaker, avoiding starvation.
 due.sort((a,b)=>a.next-b.next||Number(recovery.has(b.id))-Number(recovery.has(a.id))||b.priority-a.priority||a.id.localeCompare(b.id));
 const selected=[];
 for(const s of due){
  if(selected.length>=ENGINE_LIMITS.maxSourcesPerSlot||reservedFetches+s.fetchBudget>fetchLimit||reservedBytes+s.byteBudget>byteLimit){deferred.push({id:s.id,reason:"budget"});continue;}
  selected.push({id:s.id,fetchBudget:s.fetchBudget,byteBudget:s.byteBudget});reservedFetches+=s.fetchBudget;reservedBytes+=s.byteBudget;
 }
 return {selected,deferred,reservedFetches,reservedBytes};
}
export function classifyNotice({notice,now=Date.now(),maxAgeMs,sourceHealthy=true,withdrawal=null}={}){
 if(!notice||!int(now,1,Number.MAX_SAFE_INTEGER)||!int(maxAgeMs,H,30*D)||!int(notice.lastSeenAt,1,now)||!id(notice.sourceId)||typeof notice.reference!=="string"||!notice.reference||notice.reference.length>300||!["open","expired","withdrawn"].includes(notice.state))throw Error("invalid_notice");
 const deadline=Date.parse(notice.closingAt);
 if(typeof notice.closingAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(notice.closingAt)||!Number.isFinite(deadline))throw Error("invalid_deadline");
 if(notice.state==="withdrawn")return {visible:false,state:"withdrawn",reason:"recorded_withdrawal"};
 if(withdrawal){
  const w=withdrawal;
  if(w.sourceId!==notice.sourceId||w.reference!==notice.reference||w.kind!=="official_cancellation"||w.authorityVerified!==true||!int(w.observedAt,notice.lastSeenAt,now)||!(/^[a-f0-9]{64}$/.test(w.sha256||"")))throw Error("invalid_withdrawal_evidence");
  return {visible:false,state:"withdrawn",reason:"official_cancellation"};
 }
 if(deadline<=now||notice.state==="expired")return {visible:false,state:"expired",reason:"deadline"};
 if(sourceHealthy!==true||now-notice.lastSeenAt>maxAgeMs)return {visible:false,state:"open",reason:"stale_or_unconfirmed"};
 return {visible:true,state:"open",reason:"current_source_observation"};
}
// Only complete, validated snapshots can establish absence. Absence still
// hides rather than asserts cancellation. Partial pages and outages never do.
export function reconcileMembership({previous,current,sourceId,now=Date.now()}={}){
 if(!id(sourceId)||!previous||!current||previous.sourceId!==sourceId||current.sourceId!==sourceId||!int(previous.observedAt,1,now)||!int(current.observedAt,previous.observedAt+1,now))throw Error("invalid_snapshot_sequence");
 const refs=s=>{if(!Array.isArray(s.references)||s.references.length>ENGINE_LIMITS.maxRecordsPerSource||s.references.some(r=>typeof r!=="string"||!r||r.length>300)||new Set(s.references).size!==s.references.length)throw Error("invalid_membership");return new Set(s.references);};
 const before=refs(previous),after=refs(current);
 if(![previous,current].every(s=>s.complete===true&&s.validated===true&&/^[a-f0-9]{64}$/.test(s.sha256||""))||current.observedAt-previous.observedAt<2*H)return {hide:[],withdraw:[],reason:"insufficient_complete_evidence"};
 return {hide:[...before].filter(r=>!after.has(r)).sort(),withdraw:[],reason:"not_in_latest_complete_snapshot"};
}
// Safe cleanup uses existing audit tables. Preserve notices, protected data,
// current source gates and all source evidence; delete only old revision rows
// whose parent notice remains present. Bound each operation to 250 rows.
export async function cleanupRevisionBatch(db,{now=Date.now(),retentionDays=90,limit=250,apply=false}={}){
 if(!db||!int(now,1,Number.MAX_SAFE_INTEGER)||!int(retentionDays,90,365)||!int(limit,1,250))throw Error("invalid_cleanup_configuration");
 const cutoff=now-retentionDays*D;
 const where="observed_at < ? AND EXISTS (SELECT 1 FROM official_job_notices n WHERE n.id=notice_revisions.notice_id AND n.source_id=notice_revisions.source_id AND n.life_status IN ('expired','withdrawn'))";
 const selection="SELECT id FROM notice_revisions WHERE "+where+" ORDER BY observed_at,id LIMIT ?";
 if(!apply){const r=await db.prepare("SELECT COUNT(*) AS count FROM ("+selection+") candidates").bind(cutoff,limit).first();return {mode:"plan",eligible:Number(r?.count||0),deleted:0,limit};}
 // Atomic rechecks in the same statement; no destructive job or user deletion.
 const r=await db.prepare("DELETE FROM notice_revisions WHERE id IN ("+selection+")").bind(cutoff,limit).run();
 const deleted=Number(r?.meta?.changes);if(!int(deleted,0,limit))throw Error("cleanup_changes_unconfirmed");
 return {mode:"apply",deleted,limit};
}
