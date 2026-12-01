// Read-only dataset discovery. Never imports job rows or contact details.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {pathToFileURL} from "node:url";
const ID="6322e99e12175f7eb26ff465";
const PATH="/api/1/datasets/"+ID+"/";
const HOST="www.data.gouv.fr";
const source={id:"fr-csp-dataset-metadata",url:"https://"+HOST+PATH};
const policy={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[PATH],allowedContentTypes:["application/json"]};
export function parseFrenchDataset(payload){
 if(payload?.id!==ID||payload.license!=="lov2"||!Array.isArray(payload.resources)||payload.resources.length>1000)throw Error("fr_dataset_identity_or_license_unconfirmed");
 const resources=payload.resources.flatMap(r=>{
  const title=typeof r.title==="string"?r.title:"";
  const match=/^offres-datagouv-(20\d{6})\.csv$/i.exec(title);
  if(!match||typeof r.id!=="string"||!/^[0-9a-f-]{36}$/i.test(r.id)||String(r.format).toLowerCase()!=="csv")return [];
  const iso=match[1].replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3"),date=Date.parse(iso+"T00:00:00Z");
  if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==iso)return [];
  return [{id:r.id,dated:iso,bytes:Number.isSafeInteger(r.filesize)&&r.filesize>0?r.filesize:null,downloadUrl:typeof r.url==="string"&&r.url.length<2000?r.url:null}];
 }).sort((a,b)=>b.dated.localeCompare(a.dated)||a.id.localeCompare(b.id));
 if(!resources.length)throw Error("fr_dataset_no_matching_resources");
 return {sourceId:source.id,license:"lov2",latest:resources[0],resourceCount:resources.length,publicationAuthorized:false};
}
export async function probeFrance({fetcher=fetch,sleep}={}){
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 return parseFrenchDataset(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(r.bytes)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await probeFrance()));}catch(e){console.log(JSON.stringify({sourceId:source.id,state:"blocked",publicationAuthorized:false,errorCode:String(e.message).slice(0,100)}));process.exitCode=1;}
}
