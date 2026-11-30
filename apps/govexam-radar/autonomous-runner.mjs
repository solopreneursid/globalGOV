// Provider-independent runner using the existing portable SQL adapter and audit schema.
// One claim per three-hour slot; crashes consume the reservation, never replay writes.
import {planCollection,ENGINE_LIMITS} from "./autonomous-engine.mjs";
import {DFE_SOURCE,ingestDfE} from "./official-feed.mjs";
import {ISRO_SOURCE,ingestIsro} from "./isro-feed.mjs";
import {fetchOfficialSource,sourceAutomationPolicy} from "./source-connectors.mjs";
import {pathToFileURL} from "node:url";
import {discoverRecruitmentLinks} from "./recruitment-discovery.mjs";
import {createHash} from "node:crypto";
const H=3600000,SLOT=3*H,LEDGER="globalgov-autonomous-budget";
const MAX_FETCH=ENGINE_LIMITS.fetchesPerDay/8,MAX_BYTES=ENGINE_LIMITS.bytesPerDay/8;
const safeCode=e=>String(e?.message||e||"collection_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100);
const configs=[{id:DFE_SOURCE.id,url:DFE_SOURCE.api,run:async(db,transport,now)=>ingestDfE(db,async url=>{const source={id:DFE_SOURCE.id,url:DFE_SOURCE.api};const r=await fetchOfficialSource({source,url:String(url),policyOverride:sourceAutomationPolicy(source),fetcher:transport,maxBytes:2*1024*1024,minIntervalMs:5000});return new Response(r.bytes,{status:r.status,headers:{"content-type":r.contentType}});},now,{origin:"scheduled"}),priority:5},{id:ISRO_SOURCE.id,url:ISRO_SOURCE.url,run:ingestIsro,priority:10}];
export function approvedCollectors(){return configs.map(s=>{const policy=sourceAutomationPolicy(s);return {...s,intervalMs:SLOT-15*60000,fetchBudget:2,byteBudget:2*1024*1024,automatedCollectionEnabled:policy.automatedCollectionEnabled,reuseApproved:policy.commercialReuseApproved,adapterVerified:true};});}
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
  result[s.id]={lastAttempt:Number(records[0].started_at),failures,state:records[0].state==="ok"?"ok":/robots|policy|restricted|forbidden/i.test(records[0].error_code||"")?"restricted":"error"};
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
  const bytes=Buffer.concat(chunks,size);if(observe)await observe({url:String(input),status:r.status,contentType:(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),bytes});
  return new Response([204,205,304].includes(r.status)?null:bytes,{status:r.status,statusText:r.statusText,headers:r.headers});
 }};
}
export async function runAutonomousSlot({db,now=Date.now(),fetcher=fetch,sources=approvedCollectors()}={}){
 if(!db||!Array.isArray(sources))throw Error("runner_configuration_invalid");
 const key=await claimSlot(db,now);if(!key)return {state:"not_due_or_claimed",outcomes:[]};
 const outcomes=[];let failure=null;
 try{
  const history=await historyFor(db,sources,now),plan=planCollection({sources,history,now});
  // Fixed slot allocation across all sources: never borrow another slot's budget.
  let fetches=0,bytes=0;
  for(const selected of plan.selected){
   if(fetches+selected.fetchBudget>MAX_FETCH||bytes+selected.byteBudget>MAX_BYTES)continue;
   fetches+=selected.fetchBudget;bytes+=selected.byteBudget;
   const source=sources.find(s=>s.id===selected.id),discovered=[];
   const transport=budgetTransport(fetcher,selected,{observe:payload=>{const evidence=discoverFromCollectedPayload(source,payload);if(evidence)discovered.push(evidence);}});
   let result;try{result=await source.run(db,transport.fetch,now);if(result?.state!=="ok")throw Error(result?.errorCode||"source_failed");}
   catch(e){result={state:"error",errorCode:safeCode(e)};}
   outcomes.push({id:source.id,state:result.state,accepted:result.accepted||0,errorCode:result.errorCode||null,...transport.counters,discovered:result.state==="ok"?discovered.slice(0,1):[]});
  }
 }catch(e){failure=safeCode(e);}
 const ok=!failure&&outcomes.every(o=>o.state==="ok");
 const final=await db.prepare("UPDATE source_ingest_runs SET finished_at=?,state=?,error_code=?,details=? WHERE id=? AND source_id=? AND error_code='autonomous_reserved'").bind(Math.max(now,Date.now()),ok?"ok":"error",failure||(ok?null:"source_failure"),JSON.stringify({reservedFetches:MAX_FETCH,reservedBytes:MAX_BYTES,outcomes}),key,LEDGER).run();
 if(final?.meta?.changes!==1)throw Error("slot_finalization_unconfirmed");
 return {state:ok?"ok":"error",outcomes,errorCode:failure};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.env.GLOBALGOV_AUTONOMOUS_RUNNER!=="true")throw Error("autonomous_runner_not_enabled");
  const {createPostgresPoolFromEnv,createPostgresD1Database}=await import("./postgres-d1.mjs");
  const pool=await createPostgresPoolFromEnv(),db=createPostgresD1Database(pool);
  try{const result=await runAutonomousSlot({db});console.log(JSON.stringify(result));if(result.state==="error")process.exitCode=1;}finally{await db.close();}
 }catch(e){console.error(JSON.stringify({state:"blocked",errorCode:safeCode(e)}));process.exitCode=1;}
}

// Discovery reuses the exact approved HTML/XML response. No extra request,
// no recursively visited candidate, and no automatic rights approval.
export function discoverFromCollectedPayload(source,{url,status,contentType,bytes}){
 if(!source||source.automatedCollectionEnabled!==true||source.reuseApproved!==true||source.adapterVerified!==true||status!==200||!["text/html","application/xml","text/xml","application/rss+xml"].includes(contentType)||!Buffer.isBuffer(bytes)||bytes.length>512*1024||!source.url)return null;
 try{
  const u=new URL(url),seed=new URL(source.url);
  if(u.origin!==seed.origin||u.pathname!==seed.pathname||u.search!==seed.search||u.hash)return null;
  const links=discoverRecruitmentLinks(new TextDecoder("utf-8",{fatal:true}).decode(bytes),u.href,contentType);
  return {sha256:createHash("sha256").update(bytes).digest("hex"),sourceUrl:u.href,candidates:links,publicationAuthorized:false,recursiveFetch:false};
 }catch{return null;}
}
