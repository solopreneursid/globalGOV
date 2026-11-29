// Read-only Pages deployment preflight. No resource creation, DNS, plan
// changes or paid API calls. Refuse any project other than the dedicated preview.
import {pathToFileURL} from "node:url";
import {parseProductionApproval,verifyProductionHistory,selectPublicationMode,verifyTestedRevision} from "./static-production-approval.mjs";
import {checkLiveHealth} from "./static-live-health.mjs";
const ACCOUNT="69234e51e08d8013980a7ff869746609",PROJECT="globalgov-static",BRANCH="zero-cost-preview";
export async function verifyStaticTarget({account,token,approved,production=false,fetcher=fetch,now=Date.now()}={}){
 if(approved!=="true"||account!==ACCOUNT||typeof token!=="string"||token.length<20)throw Error("zero_cost_owner_approval_required");
 const base="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT+"/pages/projects";
 const read=async path=>{
  const r=await fetcher(base+path,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("pages_preflight_"+(path.includes("/deployments?")?"deployments":"project")+"_http_"+r.status);
  const d=await r.json();if(d.success!==true)throw Error("pages_preflight_rejected");return d;
 };
 const p=(await read("/"+PROJECT)).result;
 if(p?.name!==PROJECT||p.production_branch!=="main"||p.source||!Array.isArray(p.domains)||p.domains.some(d=>d!==PROJECT+".pages.dev"))throw Error("unexpected_static_target");
 const month=new Date(now).toISOString().slice(0,7);
 let count=0,complete=false,latestSuccessfulPreview=0,latestSuccessfulProduction=0;
 const pageSize=25,maxPages=16;
 const seenIds=new Set();
 for(let page=1;page<=maxPages;page++){
  const d=await read("/"+PROJECT+"/deployments?page="+page+"&per_page="+pageSize);
  if(!Array.isArray(d.result))throw Error("pages_deployment_history_unconfirmed");
  for(const x of d.result){if(typeof x.id!=="string"||!x.id||seenIds.has(x.id))throw Error("pages_deployment_history_inconsistent");seenIds.add(x.id);if(typeof x.created_on!=="string"||!Number.isFinite(Date.parse(x.created_on)))throw Error("pages_deployment_timestamp_invalid");if(x.created_on.slice(0,7)===month)count++;if(x.environment==="preview"&&x.latest_stage?.status==="success"&&x.deployment_trigger?.metadata?.branch===BRANCH)latestSuccessfulPreview=Math.max(latestSuccessfulPreview,Date.parse(x.created_on));if(x.environment==="production"&&x.latest_stage?.status==="success"&&x.deployment_trigger?.metadata?.branch==="main")latestSuccessfulProduction=Math.max(latestSuccessfulProduction,Date.parse(x.created_on));}
  if(count>=250)throw Error("static_monthly_deployment_budget");
  if(d.result.length>pageSize)throw Error("pages_deployment_history_inconsistent");
  if(d.result_info){const total=Number(d.result_info.total_pages);if(!Number.isSafeInteger(total)||total<0||Number(d.result_info.page)!==page||Number(d.result_info.per_page)!==pageSize)throw Error("pages_deployment_history_unconfirmed");if(total<=page){complete=true;break;}if(d.result.length!==pageSize)throw Error("pages_deployment_history_inconsistent");}
  else if(d.result.length<pageSize){complete=true;break;}
 }
 if(!complete)throw Error("pages_deployment_history_incomplete");
 const latest=production?latestSuccessfulProduction:latestSuccessfulPreview;
 return {project:PROJECT,branch:production?"main":BRANCH,mode:production?"production":"preview",deploymentsThisMonth:count,latestSuccessfulPreview,latestSuccessfulProduction,refreshDue:!latest||now-latest>=165*60000,publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const approval=parseProductionApproval(process.env.GLOBALGOV_PRODUCTION_APPROVAL);
  const preview=await verifyStaticTarget({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,approved:process.env.GLOBALGOV_ZERO_COST_APPROVED});
  const latest=preview.latestSuccessfulProduction;
  const production={...preview,branch:"main",mode:"production",refreshDue:!latest||Date.now()-latest>=165*60000};
  const result=await selectPublicationMode({approval,productionTarget:production,previewTarget:preview,verifyHistory:()=>verifyProductionHistory({token:process.env.GITHUB_TOKEN,sha:process.env.GITHUB_SHA,event:process.env.GITHUB_EVENT_NAME,initial:!latest,approval})});
  const scheduled=["schedule","workflow_run"].includes(process.env.GITHUB_EVENT_NAME);
  if(scheduled&&!result.refreshDue){const latest=result.mode==="production"?result.latestSuccessfulProduction:result.latestSuccessfulPreview;result.liveHealth=await checkLiveHealth({mode:result.mode,latestDeployment:latest});if(!result.liveHealth.healthy)result.refreshDue=true;}
  if(scheduled&&result.refreshDue)await verifyTestedRevision({token:process.env.GITHUB_TOKEN,sha:process.env.GITHUB_SHA});
  console.log(JSON.stringify(result));
 }catch(e){console.error(JSON.stringify({state:"blocked",errorCode:String(e?.message||"preflight_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100)}));process.exitCode=1;}
}
