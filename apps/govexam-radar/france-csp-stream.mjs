// Native research scan: read the licensed dataset once, discard all records,
// retain only schema, counts and digest. No public catalogue or personal data.
import {probeFrance} from "./france-csp-probe.mjs";
import {fetchOfficialSource} from "./source-connectors.mjs";
import {scanCsv} from "./streaming-csv.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const HOST="static.data.gouv.fr",PREFIX="/resources/les-offres-diffusees-sur-choisir-le-service-public/",MAX=200*1024*1024;
export function validateResource(resource){
 const u=new URL(resource?.downloadUrl);if(u.protocol!=="https:"||u.hostname!==HOST||u.port||u.username||u.password||u.search||u.hash||!new RegExp("^"+PREFIX+"20[0-9]{6}-[0-9]{6}/offres-datagouv-20[0-9]{6}\\.csv$").test(u.pathname)||!Number.isSafeInteger(resource.bytes)||resource.bytes<1||resource.bytes>MAX||!/^20\d{2}-\d{2}-\d{2}$/.test(resource.dated)||!u.pathname.endsWith("/offres-datagouv-"+resource.dated.replaceAll("-","")+".csv"))throw Error("fr_resource_unapproved");
 return u;
}
export async function scanFrance({fetcher=fetch,sleep,metadata=null}={}){
 const m=metadata??await probeFrance({fetcher,sleep});if(m.license!=="lov2"||m.sourceId!=="fr-csp-dataset-metadata")throw Error("fr_resource_license_unconfirmed");
 const u=validateResource(m.latest);const source={id:"fr-csp-streaming-research",url:u.href},policy={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[u.pathname],allowedContentTypes:["text/csv"]};
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:Math.min(MAX,m.latest.bytes+1024),streamConsumer:async chunks=>{
  const hash=createHash("sha256");const it=chunks[Symbol.asyncIterator]();let prefix=[],size=0,found=false;
  while(!found){const {done,value}=await it.next();if(done)break;hash.update(value);prefix.push(value);size+=value.byteLength;if(size>1024*1024)throw Error("fr_header_budget");found=value.includes(10);}
  if(!found)throw Error("fr_header_missing");const first=Buffer.concat(prefix).toString("utf8").split(/\r?\n/,1)[0];
  const scores=[",",";","\t"].map(d=>({d,n:first.split(d).length})).sort((a,b)=>b.n-a.n);if(scores[0].n<2||scores[0].n===scores[1].n)throw Error("fr_delimiter_unconfirmed");
  async function* all(){yield* prefix;for(;;){const {done,value}=await it.next();if(done)return;hash.update(value);yield value;}}
  const scan=await scanCsv(all(),{delimiter:scores[0].d,maxBytes:MAX});return {...scan,delimiter:scores[0].d,sha256:hash.digest("hex")};
 }});
 if(r.byteLength!==m.latest.bytes)throw Error("fr_resource_size_changed");
 return {...r.streamResult,bytes:r.byteLength,resourceId:m.latest.id,publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await scanFrance()));}catch(e){console.log(JSON.stringify({sourceId:"fr-csp-streaming-research",state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
