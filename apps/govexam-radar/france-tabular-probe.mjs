// Independent, documented public API route, not a workaround for robots denial.
// Probe only resource availability, not the CSV file host or raw vacancy content.
import {probeFrance} from "./france-csp-probe.mjs";
import {fetchOfficialSource} from "./source-connectors.mjs";
import {pathToFileURL} from "node:url";
const HOST="tabular-api.data.gouv.fr";
export async function probeFrenchTabular({fetcher=fetch,sleep,metadata=null}={}){
 const m=metadata??await probeFrance({fetcher,sleep});
 if(m?.license!=="lov2"||m.sourceId!=="fr-csp-dataset-metadata"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(m.latest?.id))throw Error("fr_tabular_metadata_invalid");
 const path="/api/resources/"+m.latest.id+"/",source={id:"fr-csp-tabular-research",url:"https://"+HOST+path};
 const policy={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[path],allowedContentTypes:["application/json"]};
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:1024*1024});
 const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(r.bytes));
 if(!Array.isArray(data?.links)||!data.links.some(x=>x.rel==="data"&&x.href===path+"data/"))throw Error("fr_tabular_schema_unverified");
 return {sourceId:source.id,resourceId:m.latest.id,available:true,publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await probeFrenchTabular()));}catch(e){console.log(JSON.stringify({sourceId:"fr-csp-tabular-research",state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
