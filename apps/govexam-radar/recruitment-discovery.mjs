// Bounded first-party candidate discovery; never treats a hyperlink as a vacancy.
// Discovery uses existing source permissions, no search API and no recursive crawl.
import { createHash } from "node:crypto";
import { getScheduledSourcePolicy, sourcePolicyAllowsUrl } from "./source-policy.mjs";
import { fetchOfficialSource } from "./source-connectors.mjs";
const MAX_BYTES=512*1024, MAX_LINKS=40, MAX_SEEDS=2;
const DAY=86400000;
export function discoveryDue(history, now){
 if(!history.length)return true;
 const latest=Number(history[0].finished_at);
 if(!Number.isSafeInteger(latest)||latest>now)return false;
 let failures=0;
 for(const run of history){if(run.state!=="error")break;failures++;}
 return now-latest >= DAY*Math.min(7,2**Math.min(failures,3));
}
const hash=x=>createHash("sha256").update(x).digest("hex");
import {governmentHost,discoverRecruitmentLinks} from "./recruitment-link-parser.mjs";
export {discoverRecruitmentLinks} from "./recruitment-link-parser.mjs";
export async function runRecruitmentDiscovery({pool,sources,slot,fetcher=fetch,now=Date.now}={}){
 if(!pool||!Array.isArray(sources)||typeof slot!=="string")throw Error("discovery_inputs_invalid");
 const seeds=[];
 for(const source of sources){
  if(!source?.id||!source?.url)continue;
  const u=new URL(source.url);
  if(u.protocol!=="https:"||!governmentHost(u.hostname))continue;
  const policy=await getScheduledSourcePolicy(pool,source,now());
  if(!policy||!sourcePolicyAllowsUrl(policy,source.url)||
    !policy.allowedContentTypes.some(t=>["text/html","application/xml","text/xml","application/rss+xml"].includes(t)))continue;
  const history=await pool.query("SELECT state,finished_at FROM source_connector_runs WHERE source_id=$1 AND automation_status='candidate_discovery' ORDER BY finished_at DESC LIMIT 4",[source.id]);
  if(!discoveryDue(history.rows,now()))continue;
  seeds.push({source,policy,lastAttempt:Number(history.rows[0]?.finished_at||0)});
 }
 const outcomes=[];
 for(const {source,policy} of seeds.sort((a,b)=>a.lastAttempt-b.lastAttempt||a.source.id.localeCompare(b.source.id)).slice(0,MAX_SEEDS)){
  const id="discovery:"+hash(slot+"|"+source.id),started=now();
  const claim=await pool.query(
   "INSERT INTO source_connector_runs(id,source_id,started_at,finished_at,state,automation_status,source_url,error_code,details) VALUES($1,$2,$3,$3,'error','candidate_discovery',$4,'discovery_interrupted','{}'::jsonb) ON CONFLICT(id) DO NOTHING RETURNING id",
   [id,source.id,started,source.url]);
  if(claim.rowCount!==1)continue;
  let fetched=null,links=[],errorCode=null;
  try{
   fetched=await fetchOfficialSource({source,url:source.url,fetcher,policyOverride:policy,maxBytes:MAX_BYTES,minIntervalMs:5000});
   links=discoverRecruitmentLinks(new TextDecoder("utf-8",{fatal:true}).decode(fetched.bytes),source.url,fetched.contentType);
  }catch(e){errorCode=String(e?.message||"discovery_error").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,80);}
  await pool.query(
   "UPDATE source_connector_runs SET finished_at=$1,state=$2,http_status=$3,fetched_bytes=$4,documents_found=$5,notices_candidate=$6,response_sha256=$7,error_code=$8,details=$9::jsonb WHERE id=$10",
   [now(),errorCode?"error":links.length?"ok":"no_change",fetched?.status||null,fetched?.bytes?.length||0,links.filter(x=>x.kind==="pdf").length,links.length,fetched?hash(fetched.bytes):null,errorCode,JSON.stringify({candidates:links,publicationAuthorized:false,recursiveFetch:false}),id]);
  outcomes.push({sourceId:source.id,candidates:links.length,state:errorCode?"error":"ok",errorCode});
 }
 return outcomes;
}
