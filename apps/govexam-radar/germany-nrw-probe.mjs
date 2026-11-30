// NRW public Open Data search; factual metadata only. Research until native verification.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const HOST="api.karriere.nrw",ROOT="https://"+HOST,PATH="/v1.0/opennrw/suche";
const source={id:"de-nrw-public-jobs",url:ROOT+PATH};
const policy={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[PATH],allowedContentTypes:["application/json"]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text=(x,n)=>typeof x==="string"&&x.trim()&&x.length<=n&&!/[<>\u0000-\u001f\u007f]/.test(x)?x.trim():null;
function date(x){if(typeof x!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(x))return null;const n=Date.parse(x+"T00:00:00Z");return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===x?x:null;}
export function berlinDay(now){const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);return ["year","month","day"].map(k=>parts.find(p=>p.type===k).value).join("-");}
export function parseNrwSearch(payload,{today}={}){
 if(!date(today)||!Number.isSafeInteger(payload?.results_count)||!Array.isArray(payload.results)||payload.results_count!==payload.results.length||payload.results.length>10000)throw Error("nrw_snapshot_schema_or_count");
 const rows=[],seen=new Set();let rejected=0;
 for(const r of payload.results){
  const ref=typeof r?.uuid==="string"&&uuid.test(r.uuid)?r.uuid.toLowerCase():null;
  if(!ref||seen.has(ref))throw Error("nrw_reference_invalid_or_duplicate");seen.add(ref);
  const title=text(r.titel_der_stelle,220),employer=text(r.ausschreibende_behoerde,220),region=text(r.ort,160),publishedDate=date(r.erscheinungsdatum),closingDate=date(r.bewerbungsfrist);
  if(!title||!employer||!region||!publishedDate||!closingDate||publishedDate>today||closingDate<=today||closingDate<publishedDate){rejected++;continue;}
  rows.push({sourceId:source.id,sourceRef:ref,title,employer,region,country:"Germany",jurisdictionId:"DE-NW",publishedDate,closingDate,sourcePage:ROOT+"/v1.0/opennrw/stellenausschreibungen/"+ref+"/"});
 }
 return {rows,rejected,received:payload.results.length,publicationAuthorized:false};
}
export function parseNrwPage(payload,{today}={}){
 if(!Number.isSafeInteger(payload?.count)||payload.count<0||!Number.isSafeInteger(payload.pages)||payload.pages<0||!Array.isArray(payload.items)||payload.items.length>1000||payload.items.length>payload.count||payload.count>0&&(payload.pages===0||payload.items.length===0))throw Error("nrw_pagination_invalid");
 const rows=payload.items.map(r=>({uuid:r.uuid,titel_der_stelle:r.title,ausschreibende_behoerde:r.authority,ort:r.location,erscheinungsdatum:r.published,bewerbungsfrist:r.deadline}));
 return {...parseNrwSearch({results_count:rows.length,results:rows},{today}),total:payload.count,pages:payload.pages};
}
export async function probeNrw({fetcher=fetch,sleep,now=Date.now(),maxPages=2,startPage=null}={}){
 if(!Number.isSafeInteger(maxPages)||maxPages<1||maxPages>120)throw Error("nrw_page_budget");
 const fetchPage=async (page)=>{const url=new URL(source.url);if(page!==null)url.searchParams.set("page",String(page));const r=await fetchOfficialSource({source,url:url.href,policyOverride:policy,fetcher,sleep,maxBytes:8*1024*1024});return {r,payload:JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(r.bytes))};};
 if(startPage!==null&&(!Number.isSafeInteger(startPage)||startPage<1||startPage>120))throw Error("nrw_start_page_budget");
 const {r,payload}=await fetchPage(null);
 if(Array.isArray(payload?.items)&&Number.isSafeInteger(payload.count)&&Number.isSafeInteger(payload.pages)){
  const today=berlinDay(now),first=parseNrwPage(payload,{today}),rows=[],seen=new Set();let received=0,rejected=0,bytes=0,pagesRead=0;
  const hash=createHash("sha256");
  const start=startPage===null?1:Math.min(startPage,Math.max(1,first.pages));
  for(let i=start;i<start+Math.min(maxPages,Math.max(1,first.pages)-start+1);i++){
   const item=i===1?{r,payload}:await fetchPage(i),parsed=parseNrwPage(item.payload,{today});
   if(parsed.total!==first.total||parsed.pages!==first.pages){if(startPage===null)throw Error("nrw_snapshot_changed");return {rows:[],received:0,rejected:0,publicationAuthorized:false,pagination:{total:first.total,pages:first.pages,pagesRead,complete:false,changed:true}};}
   // Validate all references, including expired and otherwise rejected rows.
   for(const job of item.payload.items){const ref=job.uuid.toLowerCase();if(seen.has(ref))throw Error("nrw_repeated_page_or_reference");seen.add(ref);}
   received+=parsed.received;rejected+=parsed.rejected;rows.push(...parsed.rows);hash.update(item.r.bytes);bytes+=item.r.bytes.length;pagesRead++;
  }
  const complete=startPage===null&&pagesRead===Math.max(1,first.pages)&&received===first.total;
  // Count-complete does not imply a server-side immutable snapshot; membership
  // may be used only after an independent complete, matching reference scan.
  const referenceDigest=createHash("sha256").update([...seen].sort().join("\n")).digest("hex");
  return {rows,received,rejected,publicationAuthorized:false,sha256:hash.digest("hex"),bytes,pagination:{total:first.total,pages:first.pages,pagesRead,startPage:start,complete,referenceDigest,dateShapes:payload.items.slice(0,3).map(x=>({published:typeof x.published==="string"?x.published.replace(/\d/g,"#").slice(0,40):typeof x.published,deadline:typeof x.deadline==="string"?x.deadline.replace(/\d/g,"#").slice(0,40):typeof x.deadline}))}};
 }
 try{return {...parseNrwSearch(payload,{today:berlinDay(now)}),sha256:createHash("sha256").update(r.bytes).digest("hex"),bytes:r.bytes.length};}
 catch(e){if(e.message==="nrw_snapshot_schema_or_count"){e.diagnostics={rootArray:Array.isArray(payload),rootType:typeof payload,rootFields:Object.keys(payload??{}).slice(0,20).filter(k=>/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(k)).map(k=>({key:k,type:Array.isArray(payload[k])?"array":typeof payload[k],length:Array.isArray(payload[k])?payload[k].length:undefined,childKeys:payload[k]&&typeof payload[k]==="object"&&!Array.isArray(payload[k])?Object.keys(payload[k]).slice(0,15).filter(x=>/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(x)):undefined})),countType:typeof payload?.results_count,count:Number.isSafeInteger(payload?.results_count)?payload.results_count:null,resultsType:Array.isArray(payload?.results)?"array":typeof payload?.results,resultsLength:Array.isArray(payload?.results)?payload.results.length:null};}throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const r=await probeNrw();console.log(JSON.stringify({sourceId:source.id,publicationAuthorized:false,received:r.received,accepted:r.rows.length,rejected:r.rejected,sha256:r.sha256,bytes:r.bytes,pagination:r.pagination??null}));if(!r.rows.length)process.exitCode=1;}catch(e){console.log(JSON.stringify({sourceId:source.id,state:"blocked",publicationAuthorized:false,errorCode:String(e.message).slice(0,100),diagnostics:e.diagnostics??null}));process.exitCode=1;}
}
