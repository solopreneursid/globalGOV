// Scheduled preview-only expansion. Fresh per-row detail validation is mandatory.
// Keep stable sources independently available when a candidate feed fails.
import {buildIcmrPreview} from "./icmr-preview.mjs";
import {buildNrwPreview} from "./nrw-preview.mjs";
import {compileCatalogue,LIMITS} from "./static-publisher.mjs";
import {budgetTransport} from "./autonomous-runtime-core.mjs";
import {PREVIEW_ONLY_SOURCES} from "./publication-registry.mjs";
const ID="de-nrw-public-jobs",H=3600000;
export async function expandPreview(base,{now=base?.generatedAt,fetcher=fetch,sleep,collect=buildNrwPreview,collectIndia=null}={}){
 if(!base||base.sourceHealthy!==true||!Array.isArray(base.rows)||!Number.isSafeInteger(now)||base.generatedAt!==now||base.rows.some(r=>Object.hasOwn(PREVIEW_ONLY_SOURCES,r.source_id)))throw Error("preview_base_invalid");
 // Reuse the base validation first. Never hide an existing source regression.
 if(base.rows.length)compileCatalogue(base);
 const rows=[...base.rows],outcomes=[];const budget=budgetTransport(fetcher,{fetchBudget:8,byteBudget:4*1024*1024});
 try{
  const result=await collect({fetcher:budget.fetch,sleep,now,maxPages:1,maxDetails:2,startPage:null});
  if(result.generatedAt!==now||result.sourceHealthy!==true||result.rows.length>2||!result.rows.length||!result.rows.every(r=>r.source_id===ID&&r.last_seen_at===now)||result.usage?.detailVerified!==result.rows.length)throw Error("preview_candidate_unverified");
  // Validate the entire candidate before appending; no invalid candidate can
  // make the otherwise healthy stable release unavailable.
  if(rows.length+result.rows.length>LIMITS.jobs)throw Error("preview_asset_budget");
  compileCatalogue({rows:result.rows,generatedAt:now,sourceHealthy:true,researchPreview:true});
  compileCatalogue({rows:[...rows,...result.rows],generatedAt:now,sourceHealthy:true,researchPreview:true});
  rows.push(...result.rows);outcomes.push({source:ID,state:"ok",accepted:result.rows.length,partial:true,withdrawalInference:false,...budget.counters});
 }catch(e){outcomes.push({source:ID,state:"unavailable",accepted:0,partial:true,withdrawalInference:false,errorCode:String(e?.message||"source_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100),...budget.counters});}
 if(collectIndia){
  const indiaBudget=budgetTransport(fetcher,{fetchBudget:6,byteBudget:5*1024*1024}),id="in-icmr-recruitment";
  try{const data=await collectIndia({fetcher:indiaBudget.fetch,sleep,now,maxDetails:2});
   outcomes.push({source:id,state:"diagnostic",observed:data.usage?.observed??0,eligible:data.usage?.eligible??0,rejected:data.usage?.detailRejected??0,errors:(data.usage?.errors??[]).slice(0,3)});
   if(data.generatedAt!==now||data.sourceHealthy!==true||!data.rows.length||data.rows.length>2||!data.rows.every(r=>r.source_id===id&&r.last_seen_at===now)||data.usage?.detailVerified!==data.rows.length)throw Error("icmr_no_verified_preview_rows");
   compileCatalogue({rows:[...rows,...data.rows],generatedAt:now,sourceHealthy:true,researchPreview:true});rows.push(...data.rows);outcomes.push({source:id,state:"ok",accepted:data.rows.length,partial:true,withdrawalInference:false,...indiaBudget.counters});
  }catch(e){outcomes.push({source:id,state:"unavailable",accepted:0,partial:true,withdrawalInference:false,errorCode:String(e.message).replace(/[^a-zA-Z0-9_]/g,"_").slice(0,80),...indiaBudget.counters});}
 }
 if(!rows.length)throw Error("no_verified_preview_sources");
 return {...base,rows,researchPreview:true,usage:{...base.usage,expansionOutcomes:outcomes}};
}
