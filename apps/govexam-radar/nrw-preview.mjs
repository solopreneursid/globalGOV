// Convert freshly observed NRW public search rows into conservative preview rows.
// Complete membership is NOT assumed: bounded pages do not prove withdrawals.
import {probeNrw,berlinDay} from "./germany-nrw-probe.mjs";
import {fetchOfficialSource} from "./source-connectors.mjs";
import {sourceRights} from "./source-rights.mjs";
import {createHash} from "node:crypto";
import {reconcilePublicationCandidates} from "./publication-reconcile.mjs";
const ID="de-nrw-public-jobs",HOST="api.karriere.nrw",PATH="/v1.0/opennrw/stellenausschreibungen/",UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const date=/^20\d{2}-\d{2}-\d{2}$/;
export function berlinDayStart(day){
 if(!date.test(day)||new Date(Date.parse(day+"T00:00:00Z")).toISOString().slice(0,10)!==day)throw Error("nrw_date_invalid");
 const guess=Date.parse(day+"T00:00:00Z");
 // Binary search for first UTC millisecond on given Berlin calendar date.
 let lo=guess-12*3600000,hi=guess+12*3600000;
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(berlinDay(mid)<day)lo=mid+1;else hi=mid;}
 if(berlinDay(lo)!==day)throw Error("nrw_timezone_invalid");return new Date(lo).toISOString();
}
export function toNrwPreviewRow(row,now){
 if(!Number.isSafeInteger(now)||row?.sourceId!==ID||row.jurisdictionId!=="DE-NW"||!UUID.test(row.sourceRef)||row.sourcePage!=="https://"+HOST+PATH+row.sourceRef+"/"||!date.test(row.publishedDate)||row.publishedDate>berlinDay(now))throw Error("nrw_preview_identity");
 const closing=berlinDayStart(row.closingDate);
 if(Date.parse(closing)<=now||row.closingDate<row.publishedDate)throw Error("nrw_preview_expired");
 const clean=(s,n)=>typeof s==="string"&&s.trim()&&s.length<=n&&!/[<>\u0000-\u001f\u007f]/.test(s);
 if(!clean(row.title,220)||!clean(row.employer,220)||!clean(row.region,120))throw Error("nrw_preview_fields");
 return {source_id:ID,source_ref:row.sourceRef,title:row.title,employer:row.employer,region:row.region,source_page:row.sourcePage,closing_at:closing,last_seen_at:now,review_state:"official_feed_unreviewed",life_status:"open",stream:"Unclassified",closing_date:row.closingDate};
}
export async function verifyNrwDetail(row,{fetcher=fetch,sleep}={}){
 const source={id:ID,url:row.sourcePage},policy={sourceId:ID,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[PATH],allowedContentTypes:["application/json"]};
 if(!UUID.test(row.sourceRef)||row.sourcePage!=="https://"+HOST+PATH+row.sourceRef+"/")throw Error("nrw_detail_identity");
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(r.bytes));
 // Exact identity and date must agree; no contact data copied.
 const x=data?.uuid?data:data?.item;
 if(x?.uuid?.toLowerCase()!==row.sourceRef||(x.deadline??x.bewerbungsfrist)!==row.closingDate||(x.title??x.titel_der_stelle)!==row.title){const e=Error("nrw_detail_mismatch");e.diagnostics={rootKeys:Object.keys(data??{}).slice(0,30).filter(k=>/^[a-zA-Z_][a-zA-Z0-9_]{0,50}$/.test(k)),detailKeys:Object.keys(x??{}).slice(0,30).filter(k=>/^[a-zA-Z_][a-zA-Z0-9_]{0,50}$/.test(k)),idMatches:x?.uuid?.toLowerCase()===row.sourceRef,deadlineMatches:(x?.deadline??x?.bewerbungsfrist)===row.closingDate,titleMatches:(x?.title??x?.titel_der_stelle)===row.title};throw e;}
 return true;
}
export async function buildNrwPreview({fetcher=fetch,sleep,now=Date.now(),maxPages=2,maxDetails=2,startPage=null}={}){
 if(sourceRights(ID)?.commercialReuseApprovedForCurrentFields!==true||!Number.isSafeInteger(maxDetails)||maxDetails<1||maxDetails>5)throw Error("nrw_preview_policy");
 const observed=await probeNrw({fetcher,sleep,now,maxPages,startPage}),rows=[];let detailRejected=0;const detailErrors=[];
 for(const row of observed.rows.slice(0,maxDetails)){try{const mapped=toNrwPreviewRow(row,now);await verifyNrwDetail(row,{fetcher,sleep});rows.push(mapped);}catch(e){detailRejected++;detailErrors.push({code:String(e.message).slice(0,80),diagnostics:e.diagnostics??null});}}
 if(!rows.length){const e=Error("nrw_no_verified_preview_rows");e.diagnostics=detailErrors;throw e;}
 const reconciled=reconcilePublicationCandidates(rows.map(row=>({id:row.source_ref,sourceId:ID,reference:row.source_ref,issuerReferenceVerified:true,evidenceSha256:createHash("sha256").update(JSON.stringify(row)).digest("hex"),observedAt:now,admitted:true,row})),{now});
 return {rows:reconciled.rows,generatedAt:now,sourceHealthy:true,usage:{researchPreview:true,partial:true,observed:observed.rows.length,detailVerified:rows.length,detailRejected,sha256:observed.sha256,pagination:observed.pagination??null}};
}
