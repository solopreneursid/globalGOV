// Official French municipal open data: compatibility evidence only. No publication or persistence of raw records.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {fetchOfficialSource} from "./source-connectors.mjs";
const HOST="data.tours-metropole.fr";
const DATASETS=["offres-emploi-tmvl","offres-emploi-tours"];
const ROOT="/api/explore/v2.1/catalog/datasets/";
const MAX_ROWS=100,MAX_BYTES=512*1024;
const cleanKey=x=>typeof x==="string"&&/^[a-zA-Z0-9_]{1,100}$/.test(x);
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
function findField(fields,labels){
 const wanted=new Set(labels.map(norm));return fields.find(f=>wanted.has(norm(f.label))||wanted.has(norm(f.name)))?.name||null;
}
export function assessToursSchema(meta){
 if(!Array.isArray(meta?.fields)||meta.fields.length<1||meta.fields.length>150||meta.fields.some(f=>!cleanKey(f.name))||new Set(meta.fields.map(f=>f.name)).size!==meta.fields.length)throw Error("tours_schema_unconfirmed");
 const fields=meta.fields;
 const mapping={id:findField(fields,["id","reference de l'annonce","reference"]),title:findField(fields,["titre","title"]),deadline:findField(fields,["date de fin","end_date","closing_date","date_fin"]),status:findField(fields,["status","statut"]),employer:findField(fields,["nom de l'organisation","organization_name","organisation_name"]),url:findField(fields,["url de l'annonce","job_url","offer_url","url"]),intranet:findField(fields,["intranet"]),updated:findField(fields,["date mise a jour","updated_at","updated_date","date_update"])};
 if(Object.values(mapping).some(x=>!x)||new Set(Object.values(mapping)).size!==Object.keys(mapping).length)throw Error("tours_required_fields_unconfirmed");
 return mapping;
}
export function assessToursRecords(payload,mapping,now=Date.now()){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(payload?.total_count)||payload.total_count<0||payload.total_count>MAX_ROWS||!Array.isArray(payload.results)||payload.results.length!==payload.total_count)throw Error("tours_incomplete_or_oversized_snapshot");
 let eligible=0;const rejected={},ids=new Set(),duplicateIds=new Set(),valid=new Set(),linkHosts=new Set();
 const reject=k=>{rejected[k]=(rejected[k]||0)+1;};
 for(const row of payload.results){
  if(!row||typeof row!=="object"||Object.values(mapping).some(k=>!Object.hasOwn(row,k)))throw Error("tours_record_schema_changed");
  const id=String(row[mapping.id]??""),status=String(row[mapping.status]??"").toLowerCase(),intranet=row[mapping.intranet];
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id)){reject("invalid_id");continue;}
  if(ids.has(id)){duplicateIds.add(id);valid.delete(id);reject("duplicate_id");continue;}ids.add(id);
  if(status!=="open"||![false,0,"Faux","faux","false","Non","non"].includes(intranet)){reject("not_confirmed_public_open");continue;}
  const date=row[mapping.deadline],changed=row[mapping.updated];
  // Date-only values are not exact deadlines. Withhold from the prior UTC day
  // (conservative for France); exact clock interpretation requires policy review.
  const cutoff=typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+"T00:00:00Z")-86400000:NaN;
  const updated=typeof changed==="string"?Date.parse(changed):NaN;
  if(!Number.isFinite(cutoff)||cutoff<=now||!Number.isFinite(updated)||updated>now+86400000){reject("invalid_or_closed_dates");continue;}
  if([mapping.title,mapping.employer].some(k=>typeof row[k]!=="string"||!row[k].trim()||row[k].length>220||/[<>\u0000-\u001f]/.test(row[k]))){reject("invalid_metadata");continue;}
  try{const u=new URL(row[mapping.url]);if(u.protocol!=="https:"||u.username||u.password||u.port||u.href.length>1000)throw Error("unsafe");linkHosts.add(u.hostname);}catch{reject("unsafe_link");continue;}
  valid.add(id);
 }
 eligible=valid.size;
 return {received:payload.results.length,eligibleResearchCandidates:eligible,rejected,duplicateIds:duplicateIds.size,linkHosts:[...linkHosts].sort(),publicationAuthorized:false};
}
export async function probeToursSource(dataset,{fetcher=fetch,now=Date.now(),sleep}={}){
 if(!DATASETS.includes(dataset))throw Error("tours_dataset_not_allowlisted");
 const base="https://"+HOST+ROOT+dataset;
 const source={id:"fr-tours-"+dataset,url:base};
 const policy={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_public_dataset_probe",reuseStatus:"conditional_open_data",allowedPaths:[ROOT+dataset,ROOT+dataset+"/records"],allowedContentTypes:["application/json"]};
 const get=async(url,maxBytes)=>fetchOfficialSource({source,url,policyOverride:policy,fetcher,maxBytes,minIntervalMs:5000,sleep});
 const metadata=await get(base,MAX_BYTES);
 const meta=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(metadata.bytes));
 const mapping=assessToursSchema(meta);
 const url=new URL(base+"/records");url.searchParams.set("select",Object.values(mapping).join(","));url.searchParams.set("limit",String(MAX_ROWS));
 const records=await get(url.href,MAX_BYTES),payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(records.bytes));
 return {sourceId:source.id,checkedAt:new Date(now).toISOString(),mapping,...assessToursRecords(payload,mapping,now),sha256:createHash("sha256").update(records.bytes).digest("hex"),metadataSha256:createHash("sha256").update(metadata.bytes).digest("hex"),bytes:metadata.bytes.length+records.bytes.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const results=[];
 for(const dataset of DATASETS){try{results.push(await probeToursSource(dataset));}catch(e){results.push({dataset,state:"blocked",errorCode:String(e?.message||"probe_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100),publicationAuthorized:false});}}
 console.log(JSON.stringify({researchOnly:true,results}));
 if(results.every(r=>r.state==="blocked"))process.exitCode=1;
}
