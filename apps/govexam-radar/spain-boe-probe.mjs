// Research-only official Spanish gazette acquisition. No personal exam results,
// appointments, applicant lists, invented deadlines or automatic publication.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const origin="https://www.boe.es",base="/datosabiertos/api/boe/sumario/";
const source={id:"es-boe-recruitment",url:origin+base};
const policy={sourceId:source.id,host:"www.boe.es",automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[base],allowedContentTypes:["application/json"]};
const arr=x=>x==null?[]:Array.isArray(x)?x:[x];
const str=(s,max)=>typeof s==="string"&&s.trim()&&s.length<=max&&!/[<>\u0000-\u001f\u007f]/.test(s)?s.trim():null;
function day(value){if(typeof value!=="string"||!/^20\d{6}$/.test(value))throw Error("boe_date_invalid");const iso=value.slice(0,4)+"-"+value.slice(4,6)+"-"+value.slice(6),n=Date.parse(iso+"T00:00:00Z");if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==iso)throw Error("boe_date_invalid");return iso;}
export function parseBoeSummary(payload,date){
 const issued=day(date),s=payload?.data?.sumario;
 if(Number(payload?.status?.code)!==200||!s||String(s.metadatos?.fecha_publicacion)!==date||!s.diario)throw Error("boe_summary_schema_or_date");
 const rows=[],ids=new Set();let considered=0;
 for(const issue of arr(s.diario))for(const section of arr(issue.seccion)){
  if(section.codigo!=="2B")continue;
  for(const dept of arr(section.departamento)){
   const authority=str(dept.nombre,250);if(!authority)throw Error("boe_authority_invalid");
   const items=[...arr(dept.item),...arr(dept.epigrafe).flatMap(x=>arr(x.item))];
   for(const item of items){
    if(++considered>2000)throw Error("boe_item_budget");
    const title=str(item.titulo,1800),id=str(item.identificador,60);
    if(!title||!id||!/^BOE-A-20\d{2}-\d+$/.test(id))throw Error("boe_identity_invalid");
    // Strict opening-call candidates, not appointments, admission lists or results.
    if(!/\b(?:se convocan?\s+(?:procesos?\s+selectivos?|pruebas?\s+selectivas?|concursos?|oposiciones?|plazas?)|convocatoria\s+para\s+proveer)\b/i.test(title)||/\b(?:se modifica|se corrigen?|correcci[oó]n|se resuelve|lista[s]?\s+de|admitidos|excluidos|nombramiento[s]?)\b/i.test(title))continue;
    if(ids.has(id))continue;ids.add(id);
    rows.push({reference:id,title,authority,publishedDate:issued,officialUrl:origin+"/diario_boe/txt.php?id="+id,classification:"opening_call_candidate",publicationAuthorized:false});
   }
  }
 }
 return {considered,rows};
}
export async function probeBoe({date,fetcher=fetch,sleep}={}){
 day(date);
 const result=await fetchOfficialSource({source,url:origin+base+date,policyOverride:policy,fetcher,maxBytes:8*1024*1024,sleep});
 const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(result.bytes));
 return {...parseBoeSummary(data,date),sha256:createHash("sha256").update(result.bytes).digest("hex"),bytes:result.bytes.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const date=process.argv[2];const r=await probeBoe({date});console.log(JSON.stringify({researchOnly:true,publicationAuthorized:false,date,considered:r.considered,openingCandidates:r.rows.length,sha256:r.sha256,bytes:r.bytes}));if(!r.rows.length)process.exitCode=1;}
 catch(e){console.log(JSON.stringify({researchOnly:true,state:"blocked",errorCode:String(e?.message||e).slice(0,100),networkCause:typeof e?.cause?.code==="string"?e.cause.code.slice(0,60):null}));process.exitCode=1;}
}
