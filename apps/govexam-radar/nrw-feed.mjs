// First-party NRW public-sector open-data adapter. The search response is a
// complete membership snapshot only if results_count equals results.length.
// No detailed descriptions, contact information or applicant data retained.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
export const NRW_SOURCE=Object.freeze({id:"de-nrw-government-jobs",url:"https://api.karriere.nrw/v1.0/opennrw/suche",country:"Germany",region:"North Rhine-Westphalia",jurisdictionCode:"DE-NW"});
const POLICY=Object.freeze({sourceId:NRW_SOURCE.id,host:"api.karriere.nrw",automatedCollectionEnabled:true,automationStatus:"documented_open_data_probe",allowedPaths:["/v1.0/opennrw/suche"],allowedContentTypes:["application/json"]});
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const clean=(x,n)=>typeof x==="string"&&x.trim()&&x.trim().length<=n&&!/[<>\u0000-\u001f\u007f]/.test(x)?x.trim():null;
function date(value){
 if(typeof value!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(value))return NaN;
 const n=Date.parse(value+"T00:00:00Z");
 return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value?n:NaN;
}
export function parseNrwSnapshot(payload,now=Date.now()){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(payload?.results_count)||payload.results_count<1||payload.results_count>10000||!Array.isArray(payload.results)||payload.results.length!==payload.results_count)throw Error("nrw_snapshot_incomplete");
 const rows=[],references=new Set();const rejected={};
 const reject=k=>{rejected[k]=(rejected[k]||0)+1;};
 for(const r of payload.results){
  if(!r||typeof r!=="object"||typeof r.uuid!=="string"||!UUID.test(r.uuid))throw Error("nrw_identity_invalid");
  const id=r.uuid.toLowerCase();if(references.has(id))throw Error("nrw_duplicate_reference");references.add(id);
  const title=clean(r.titel_der_stelle,220),employer=clean(r.ausschreibende_behoerde,220),region=clean(r.ort,160);
  const issued=date(r.erscheinungsdatum),closing=date(r.bewerbungsfrist);
  if(!title||!employer||!region||!Number.isFinite(issued)||!Number.isFinite(closing)||closing<issued||issued>now){reject("invalid_metadata");continue;}
  // Source supplies date only. Hide at the preceding UTC day boundary:
  // conservative visibility cutoff, NOT an assertion of exact closing time.
  const cutoff=closing-86400000;
  if(cutoff<=now){reject("closed_or_near_cutoff");continue;}
  rows.push({sourceId:NRW_SOURCE.id,sourceRef:id,title,employer,region,country:"Germany",jurisdictionCode:"DE-NW",publishedDate:r.erscheinungsdatum,closingDate:r.bewerbungsfrist,visibilityUntil:new Date(cutoff).toISOString(),officialEvidenceUrl:"https://api.karriere.nrw/v1.0/opennrw/stellenausschreibungen/"+id,stream:"Unclassified"});
 }
 return {received:payload.results.length,rows,rejected,complete:true};
}
export async function probeNrw({now=Date.now(),fetcher=fetch,sleep}={}){
 const r=await fetchOfficialSource({source:NRW_SOURCE,url:NRW_SOURCE.url,policyOverride:POLICY,fetcher,maxBytes:2*1024*1024,sleep});
 const bytes=Buffer.from(r.bytes);
 const payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 try{return {...parseNrwSnapshot(payload,now),sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length};}
 catch(e){console.log(JSON.stringify({diagnosticOnly:true,topLevel:Array.isArray(payload)?"array":Object.keys(payload||{}).slice(0,30),resultsCountType:typeof payload?.results_count,resultsCount:Number.isSafeInteger(payload?.results_count)?payload.results_count:null,resultsLength:Array.isArray(payload?.results)?payload.results.length:null,firstRecordKeys:Object.keys(payload?.results?.[0]||{}).slice(0,40),responseBytes:bytes.length}));throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const r=await probeNrw();console.log(JSON.stringify({researchOnly:true,publicationAuthorized:false,source:NRW_SOURCE.id,received:r.received,eligible:r.rows.length,rejected:r.rejected,sha256:r.sha256,bytes:r.bytes,complete:r.complete}));if(!r.rows.length)process.exitCode=1;}catch(e){console.log(JSON.stringify({researchOnly:true,publicationAuthorized:false,state:"blocked",errorCode:String(e?.message||"probe_failed").slice(0,100)}));process.exitCode=1;}
}
