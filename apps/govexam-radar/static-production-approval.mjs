// Production is opt-in, exact-origin scoped, and cannot be enabled by a preview flag.
const HOUR=3600000,DAY=24*HOUR,ORIGIN="https://globalgov-static.pages.dev";
export function parseProductionApproval(raw,now=Date.now()){
 if(!raw)return null;
 let x;try{x=JSON.parse(raw);}catch{throw Error("invalid_production_approval");}
 const validHash=h=>typeof h==="string"&&/^[a-f0-9]{64}$/.test(h)&&!/^0+$/.test(h);
 const recovery=Date.parse(x?.backupVerifiedAt),approved=Date.parse(x?.approvedAt);
 if(x?.origin!==ORIGIN||x.indexingScope!=="homepage-only"||x.sharedAccountCostAccepted!==true||x.ownerApproved!==true||!validHash(x.primaryBackupSha256)||!validHash(x.ukBackupSha256)||x.primaryBackupSha256===x.ukBackupSha256||!Number.isFinite(recovery)||!Number.isFinite(approved)||recovery>approved||approved>now+60000||approved-recovery>7*DAY)throw Error("invalid_production_approval");
 return {approvedAt:approved,backupVerifiedAt:recovery};
}
export function validateScheduledEvidence(releases,now=Date.now()){
 const sorted=[...new Set(releases.filter(t=>Number.isSafeInteger(t)&&t<=now&&t>=now-12*HOUR))].sort((a,b)=>b-a);
 return sorted.length>=2&&now-sorted[0]<=5*HOUR&&sorted[0]-sorted[1]>=2*HOUR&&sorted[0]-sorted[1]<=6*HOUR;
}
export async function verifyProductionHistory({token,sha,event,initial,approval,fetcher=fetch,now=Date.now()}){
 if(!approval||!token||!/^[a-f0-9]{40}$/.test(sha||""))throw Error("production_evidence_credentials_required");
 if(initial&&now-approval.approvedAt>7*DAY)throw Error("initial_production_approval_expired");
 if(!["push","workflow_dispatch","schedule","workflow_run"].includes(event))throw Error("invalid_production_event");
 const get=githubEvidenceReader(token,fetcher);
 if(!["push","workflow_dispatch"].includes(event))await verifyTestedRevision({token,sha,fetcher});
 if(initial){
  const times=[];
  for(const type of ["schedule","workflow_run"]){
   const runs=(await get("/workflows/globalgov-static.yml/runs?branch=main&event="+type+"&per_page=30")).workflow_runs||[];
   for(const r of runs.filter(r=>r.conclusion==="success"&&Date.parse(r.created_at)>=now-12*HOUR).slice(0,12)){
    if(!Number.isSafeInteger(r.id))continue;
    const jobs=(await get("/runs/"+r.id+"/jobs?per_page=30")).jobs||[];
    const j=jobs.find(j=>j.name==="refresh-preview"&&j.conclusion==="success");
    if(j?.steps?.some(s=>s.name==="Verify published static assets and security headers"&&s.conclusion==="success"))times.push(Date.parse(j.completed_at));
   }
  }
  if(!validateScheduledEvidence(times,now))throw Error("production_scheduled_refresh_evidence_pending");
 }
 return true;
}

// A valid future launch request must not suppress the preview that supplies its evidence.
export async function selectPublicationMode({approval,productionTarget,previewTarget,verifyHistory}){
 if(!approval)return {...previewTarget,publicationAuthorized:false};
 try{await verifyHistory();return {...productionTarget,publicationAuthorized:true};}
 catch(error){
  if(!productionTarget.latestSuccessfulProduction&&["production_scheduled_refresh_evidence_pending","production_commit_tests_unconfirmed"].includes(error?.message))
   return {...previewTarget,publicationAuthorized:false,productionDeferred:error.message};
  throw error;
 }
}

function githubEvidenceReader(token,fetcher){
 if(typeof token!=="string"||!token)throw Error("production_evidence_credentials_required");
 const base="https://api.github.com/repos/solopreneursid/globalGOV/actions";
 return async path=>{
  const r=await fetcher(base+path,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("production_evidence_http_"+r.status);
  return r.json();
 };
}
// A scheduled deployment must not bypass failing or absent revision tests.
export async function verifyTestedRevision({token,sha,fetcher=fetch}){
 if(!/^[a-f0-9]{40}$/.test(sha||""))throw Error("invalid_publication_revision");
 const get=githubEvidenceReader(token,fetcher);
 const runs=(await get("/workflows/globalgov-static.yml/runs?branch=main&head_sha="+sha+"&per_page=30")).workflow_runs||[];
 for(const r of runs.filter(r=>["push","workflow_dispatch"].includes(r.event)&&r.head_sha===sha).slice(0,5)){
  if(!Number.isSafeInteger(r.id))continue;
  const jobs=(await get("/runs/"+r.id+"/jobs?per_page=30")).jobs||[];
  if(["verify","browser"].every(name=>jobs.some(j=>j.name===name&&j.conclusion==="success")))return true;
 }
 throw Error("production_commit_tests_unconfirmed");
}
