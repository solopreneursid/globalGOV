// Provider-independent runner using the existing portable SQL adapter and audit schema.
// One claim per three-hour slot; crashes consume the reservation, never replay writes.
import {planCollection,ENGINE_LIMITS} from "./autonomous-engine.mjs";
import {DFE_SOURCE,ingestDfE} from "./official-feed.mjs";
import {ISRO_SOURCE,ingestIsro} from "./isro-feed.mjs";
import {fetchOfficialSource,sourceAutomationPolicy} from "./source-connectors.mjs";
import {discoverRecruitmentLinks} from "./recruitment-link-parser.mjs";
import {sourcePolicyAllowsUrl} from "./source-policy.mjs";
import {expireKnownDeadlines} from "./notice-lifecycle.mjs";
import {classifyAcquisitionFailure,chooseRecoveryChannels} from "./autonomous-acquisition.mjs";
import {canonicalAuthority} from "./authority-registry.mjs";
const H=3600000,SLOT=3*H,LEDGER="globalgov-autonomous-budget";
const MAX_FETCH=ENGINE_LIMITS.fetchesPerDay/8,MAX_BYTES=ENGINE_LIMITS.bytesPerDay/8;
const safeCode=e=>String(e?.message||e||"collection_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100);
const configs=[{id:DFE_SOURCE.id,url:DFE_SOURCE.api,run:async(db,transport,now)=>ingestDfE(db,async url=>{const source={id:DFE_SOURCE.id,url:DFE_SOURCE.api};const r=await fetchOfficialSource({source,url:String(url),policyOverride:sourceAutomationPolicy(source),fetcher:transport,maxBytes:2*1024*1024,minIntervalMs:5000});return new Response(r.bytes,{status:r.status,headers:{"content-type":r.contentType}});},now,{origin:"scheduled",reserveAudit:true}),priority:5},{id:ISRO_SOURCE.id,url:ISRO_SOURCE.url,run:ingestIsro,priority:10}];
export function approvedCollectors(){return configs.map(s=>{const policy=sourceAutomationPolicy(s);return {...s,authorityId:canonicalAuthority(s.id),intervalMs:SLOT-30*60000,fetchBudget:2,byteBudget:2*1024*1024,automatedCollectionEnabled:policy.automatedCollectionEnabled,reuseApproved:policy.commercialReuseApproved,adapterVerified:true};});}
export function slotFor(now){if(!Number.isSafeInteger(now)||now<=0)throw Error("invalid_clock");return Math.floor(now/SLOT)*SLOT;}
export async function claimSlot(db,now){
 const slot=slotFor(now);
 if(now-slot>15*60000)return null;
 const key=LEDGER+":"+new Date(slot).toISOString();
 const r=await db.prepare("INSERT INTO source_ingest_runs(id,source_id,started_at,finished_at,state,http_status,received,accepted,discarded,error_code,details) VALUES(?,?,?,?,'error',NULL,0,0,0,'autonomous_reserved',?) ON CONFLICT(id) DO NOTHING").bind(key,LEDGER,now,now,JSON.stringify({reservedFetches:MAX_FETCH,reservedBytes:MAX_BYTES})).run();
 if(r?.meta?.changes===0)return null;
 if(r?.meta?.changes!==1)throw Error("slot_claim_unconfirmed");
 return key;
}
async function historyFor(db,sources,now){
 const result=Object.create(null);
 for(const s of sources){
  const r=await db.prepare("SELECT started_at,state,error_code FROM source_ingest_runs WHERE source_id=? AND started_at<=? ORDER BY started_at DESC,finished_at DESC LIMIT 6").bind(s.id,now).all();
  const records=r.results||[];if(!records.length)continue;
  let failures=0;for(const item of records){if(item.state==="ok")break;failures++;}
  const diagnosis=classifyAcquisitionFailure(records[0].error_code);
  result[s.id]={lastAttempt:Number(records[0].started_at),failures,state:records[0].state==="ok"?"ok":diagnosis.state,errorCode:records[0].error_code,minimumDelayMs:records[0].state==="ok"?0:diagnosis.delayMs};
 }
 return result;
}
export function budgetTransport(fetcher,budget,{observe}={}){
 const counters={fetches:0,bytes:0};
 return {counters,fetch:async(input,options)=>{
  if(counters.fetches>=budget.fetchBudget||counters.bytes>=budget.byteBudget)throw Error("source_transport_budget");
  counters.fetches++;
  const r=await fetcher(input,options);
  const remaining=budget.byteBudget-counters.bytes;
  if(Number(r.headers.get("content-length")||0)>remaining){await r.body?.cancel();throw Error("source_byte_budget");}
  if(!r.body)return r;
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;counters.bytes+=value.byteLength;if(counters.bytes>budget.byteBudget){await reader.cancel();throw Error("source_byte_budget");}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}if(observe)await observe({url:String(input),status:r.status,contentType:(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),bytes});
  return new Response([204,205,304].includes(r.status)?null:bytes,{status:r.status,statusText:r.statusText,headers:r.headers});
 }};
}
export async function runAutonomousSlot({db,now=Date.now(),fetcher=fetch,sources=approvedCollectors(),requireDbUsage=false,resolvePolicy=null,maintenance=false}={}){
 if(!db||!Array.isArray(sources))throw Error("runner_configuration_invalid");
 const key=await claimSlot(db,now);if(!key)return {state:"not_due_or_claimed",outcomes:[]};
 const outcomes=[];let failure=null,maintenanceResult=null,collectionState="not_planned",deferred=[];
 const usage={reads:0,writes:0};const collectionDb=requireDbUsage?meterCollectionDb(db,usage):db;
 try{
  const history=await historyFor(collectionDb,sources,now),recoveryIds=new Set();
  for(const failed of sources){const status=history[failed.id];if(!failed.authorityId||!status||status.state==="ok")continue;
   for(const id of chooseRecoveryChannels({failed,channels:sources,history,now})){const alternative=history[id];if(!alternative||alternative.lastAttempt<status.lastAttempt)recoveryIds.add(id);}
  }
  const plan=planCollection({sources,history,now,fetchLimit:MAX_FETCH,byteLimit:MAX_BYTES,recoveryIds:[...recoveryIds]});
  deferred=plan.deferred;collectionState=plan.selected.length?"attempted":"idle";
  // Fixed slot allocation across all sources: never borrow another slot's budget.
  let fetches=0,bytes=0;
  for(const selected of plan.selected){
   if(fetches+selected.fetchBudget>MAX_FETCH||bytes+selected.byteBudget>MAX_BYTES)continue;
   fetches+=selected.fetchBudget;bytes+=selected.byteBudget;
   const source=sources.find(s=>s.id===selected.id),discovered=[];
   const transport=budgetTransport(fetcher,selected,{observe:async payload=>{const evidence=await discoverFromCollectedPayload(source,payload);if(evidence)discovered.push(evidence);}});
   let result;try{
    const policy=resolvePolicy?await resolvePolicy(source,now):null;
    if(resolvePolicy&&(!policy||policy.sourceId!==source.id||policy.commercialReuseApproved!==true||!sourcePolicyAllowsUrl(policy,source.url)))throw Error("source_policy_not_permitted");
    const guarded=policy?constrainTransport(transport.fetch,policy):transport.fetch;
    result=await source.run(collectionDb,guarded,now);if(result?.state!=="ok")throw Error(result?.errorCode||"source_failed");}
   catch(e){result={state:"error",errorCode:safeCode(e)};}
   const diagnosis=result.state==="ok"?null:classifyAcquisitionFailure(result.errorCode);
   const alternatives=diagnosis&&source.authorityId?chooseRecoveryChannels({failed:source,channels:sources,history,now}):[];
   outcomes.push({id:source.id,state:result.state,accepted:result.accepted||0,errorCode:result.errorCode||null,...transport.counters,discovered:result.state==="ok"?discovered.slice(0,1):[],diagnosis,alternatives});
   // Persist runner-level failures even when a collector never reached its own audit.
   if(diagnosis){const audit=await collectionDb.prepare("INSERT INTO source_ingest_runs(id,source_id,started_at,finished_at,state,http_status,received,accepted,discarded,error_code,details) VALUES(?,?,?, ?,\'error\',NULL,0,0,0,?,?) ON CONFLICT(id) DO NOTHING").bind(key+":"+source.id,source.id,now,Math.max(now,Date.now()),result.errorCode,JSON.stringify({origin:"runner_failure",diagnosis,alternatives})).run();if(audit?.meta?.changes!==1)throw Error("source_failure_audit_unconfirmed");}
  }
  if(maintenance){maintenanceResult=await expireKnownDeadlines(collectionDb,now);if(maintenanceResult.error)throw Error("autonomous_maintenance_failed");}
 }catch(e){failure=safeCode(e);}
 const ok=!failure&&outcomes.every(o=>o.state==="ok");
 const final=await db.prepare("UPDATE source_ingest_runs SET finished_at=?,state=?,error_code=?,details=? WHERE id=? AND source_id=? AND error_code='autonomous_reserved'").bind(Math.max(now,Date.now()),ok?"ok":"error",failure||(ok?null:"source_failure"),JSON.stringify({reservedFetches:MAX_FETCH,reservedBytes:MAX_BYTES,usage,outcomes,collectionState,deferred,maintenance:maintenanceResult}),key,LEDGER).run();
 if(final?.meta?.changes!==1)throw Error("slot_finalization_unconfirmed");
 return {state:ok?"ok":"error",outcomes,errorCode:failure,usage,collectionState,deferred,maintenance:maintenanceResult};
}
// Discovery reuses the exact approved HTML/XML response. No extra request,
// no recursively visited candidate, and no automatic rights approval.
export async function discoverFromCollectedPayload(source,{url,status,contentType,bytes}){
 if(!source||source.automatedCollectionEnabled!==true||source.reuseApproved!==true||source.adapterVerified!==true||status!==200||!["text/html","application/xml","text/xml","application/rss+xml"].includes(contentType)||!(bytes instanceof Uint8Array)||bytes.length>512*1024||!source.url)return null;
 try{
  const u=new URL(url),seed=new URL(source.url);
  if(u.origin!==seed.origin||u.pathname!==seed.pathname||u.search!==seed.search||u.hash)return null;
  const links=discoverRecruitmentLinks(new TextDecoder("utf-8",{fatal:true}).decode(bytes),u.href,contentType);
  return {sha256:[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join(""),sourceUrl:u.href,candidates:links,publicationAuthorized:false,recursiveFetch:false};
 }catch{return null;}
}

// D1 usage is provider-reported after operations; stop before subsequent calls.
// One statement may exceed the remaining budget; no claim of a hard billing cap.
export function meterCollectionDb(db,usage){
 const MAX_READS=25000,MAX_WRITES=1500;
 const check=()=>{if(usage.reads>=MAX_READS||usage.writes>=MAX_WRITES)throw Error("collection_db_budget");};
 const record=r=>{const m=r?.meta;if(!Number.isSafeInteger(m?.rows_read)||m.rows_read<0||!Number.isSafeInteger(m?.rows_written)||m.rows_written<0)throw Error("collection_db_usage_unconfirmed");usage.reads+=m.rows_read;usage.writes+=m.rows_written;return r;};
 const after=()=>{if(usage.reads>MAX_READS||usage.writes>MAX_WRITES)throw Error("collection_db_budget_exceeded");};
 const wrap=raw=>({raw,bind(...a){return wrap(raw.bind(...a));},async all(){check();const r=record(await raw.all());after();return r;},async run(){check();const r=record(await raw.run());after();return r;},async first(){check();const r=record(await raw.all());after();return r.results?.[0]??null;}});
 return {prepare(q){return wrap(db.prepare(q));},async batch(statements){check();if(statements.length>100)throw Error("collection_batch_limit");const results=await db.batch(statements.map(s=>s.raw));for(const r of results)record(r);after();return results;}};
}

// A reviewed portable policy narrows, rather than replaces, the adapter's
// built-in allowlist. Robots checks are always permitted only on its own host.
export function constrainTransport(fetcher,policy,{clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let last=0;
 return async(input,options={})=>{
  const url=new URL(String(input)),robots=url.pathname==="/robots.txt"&&!url.search;
  if(url.protocol!=="https:"||url.hostname!==policy.host||url.port||url.username||url.password||url.hash||(options.method||"GET").toUpperCase()!=="GET"||!robots&&!sourcePolicyAllowsUrl(policy,url.href))throw Error("reviewed_source_path_blocked");
  const delay=Math.max(5000,Number(policy.minIntervalMs)||0);if(delay>300000)throw Error("reviewed_source_delay_unconfirmed");
  if(last){const remaining=last+delay-clock();if(remaining>0)await sleep(remaining);}
  last=clock();
  const response=await fetcher(input,{...options,redirect:"manual"});
  if(!robots&&response.status===200){
   const type=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
   if(!policy.allowedContentTypes.includes(type)){await response.body?.cancel();throw Error("reviewed_source_type_blocked");}
   // Inner transport has already bounded the response bytes to <=2 MiB.
   const max=Number(policy.maxBytes||2*1024*1024);
   if(!Number.isSafeInteger(max)||max<1)throw Error("reviewed_source_bytes_unconfirmed");
   const body=new Uint8Array(await response.arrayBuffer());
   if(body.byteLength>max)throw Error("reviewed_source_byte_limit");
   return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
  }
  return response;
 };
}
