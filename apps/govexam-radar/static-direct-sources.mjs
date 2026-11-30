// Direct public-source refresh. No live writes, paid search service or credentials
// for NYC. Independent source failures cannot suppress a healthy catalogue.
import {acquireSnapshot} from "./static-snapshot.mjs";
import {fetchNycSnapshot,NYC_SOURCE} from "./nyc-feed.mjs";
import {sourceAutomationPolicy} from "./source-connectors.mjs";
import {LIMITS} from "./static-publisher.mjs";
export async function acquirePublicationSnapshot({account,token,now=Date.now(),fetcher=fetch}={}){
 const policy=sourceAutomationPolicy(NYC_SOURCE);
 if(!policy.commercialReuseApproved||!policy.automatedCollectionEnabled)throw Error("nyc_public_source_policy_unavailable");
 const [d1,nyc]=await Promise.allSettled([acquireSnapshot({account,token,now,fetcher}),fetchNycSnapshot({policy,fetcher,now})]);
 const rows=[],outcomes=[];let usage={rowsRead:0,rowsWritten:0};
 if(d1.status==="fulfilled"){rows.push(...d1.value.rows);usage=d1.value.usage;outcomes.push({source:"canonical",state:"ok",accepted:d1.value.rows.length});}else outcomes.push({source:"canonical",state:"unavailable"});
 if(nyc.status==="fulfilled"){
  const n=nyc.value;
  if(rows.length+n.rows.length>LIMITS.jobs)outcomes.push({source:NYC_SOURCE.id,state:"budget_deferred"});
  else {for(const r of n.rows)rows.push({source_id:NYC_SOURCE.id,source_ref:r.sourceRef,title:r.title,employer:r.employer,region:"New York City",source_page:r.sourcePage,closing_at:r.closingAt,closing_date:r.closingDate,last_seen_at:now,review_state:"official_feed_unreviewed",life_status:"open",stream:"Unclassified"});
   outcomes.push({source:NYC_SOURCE.id,state:"ok",accepted:n.rows.length,sha256:n.sha256,latestProcessAt:n.latestProcessAt});}
 }else outcomes.push({source:NYC_SOURCE.id,state:"unavailable",errorCode:String(nyc.reason?.message||"source_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,80)});
 if(!rows.length)throw Error("no_current_public_sources");
 return {rows,generatedAt:now,sourceHealthy:true,usage:{...usage,directSourceOutcomes:outcomes}};
}
