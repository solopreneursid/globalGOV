// Each real source is independent. Never weaken freshness to make smoke pass.
import {fetchNycSnapshot,NYC_SOURCE} from "./nyc-feed.mjs";
import {DFE_SOURCE,parseOfficialFeed} from "./official-feed.mjs";
import {sourceAutomationPolicy,fetchOfficialSource} from "./source-connectors.mjs";
import {expandPreview} from "./static-expansion.mjs";
import {buildIcmrPreview} from "./icmr-preview.mjs";
import {buildRelease} from "./static-build.mjs";
const baseRow=(source,now,r)=>({source_id:source,source_ref:r.sourceRef,title:r.title,employer:r.employer,region:r.region||"England",source_page:r.sourcePage,closing_at:r.closingAt,closing_date:r.closingDate,last_seen_at:now,review_state:"official_feed_unreviewed",life_status:"open",stream:r.stream||"Unclassified"});
async function uk(now){const source={id:DFE_SOURCE.id,url:DFE_SOURCE.api};const result=await fetchOfficialSource({source,policyOverride:sourceAutomationPolicy(source),maxBytes:3200000});const parsed=parseOfficialFeed(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(result.bytes)),now);return parsed.jobs??parsed.valid??parsed.rows??[];}
try{
 const now=Date.now(),results=await Promise.allSettled([uk(now),fetchNycSnapshot({policy:sourceAutomationPolicy(NYC_SOURCE),now})]),rows=[],baseOutcomes=[];
 for(const [i,result] of results.entries()){const source=i===0?DFE_SOURCE.id:NYC_SOURCE.id;if(result.status==="fulfilled"){const records=i===0?result.value:result.value.rows;rows.push(...records.map(r=>baseRow(source,now,i===0?r:{...r,region:"New York City"})));baseOutcomes.push({source,state:"ok",accepted:records.length});}else baseOutcomes.push({source,state:"unavailable",errorCode:String(result.reason?.message||"failed").slice(0,80)});}
 console.log(JSON.stringify({baseOutcomes,publicationAuthorized:false}));
 const snapshot=await expandPreview({rows,generatedAt:now,sourceHealthy:true,usage:{baseOutcomes}},{collectIndia:buildIcmrPreview});const manifest=await buildRelease({snapshot,output:process.argv[2]});console.log(JSON.stringify({state:"ok",jobs:manifest.jobs,sources:manifest.sources,outcomes:snapshot.usage.expansionOutcomes,publicationAuthorized:false}));if(!manifest.sources.includes("de-nrw-public-jobs"))process.exitCode=1;
}catch(e){console.log(JSON.stringify({state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}
