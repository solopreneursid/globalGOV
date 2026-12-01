// Source-specific research probes for additional national recruitment routes.
// Public factual metadata only; never collect applicant or contact information.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const SOURCES=Object.freeze({
 IT:Object.freeze({id:"it-inpa-research",url:"https://www.inpa.gov.it/bandi-e-avvisi/"}),
 KR:Object.freeze({id:"kr-gojobs-research",url:"https://www.gojobs.go.kr/apmList.do?menuNo=401"}),
 AU:Object.freeze({id:"au-aps-gazette-research",url:"https://www.apsjobs.gov.au/s/job-search"}),
 CA:Object.freeze({id:"ca-psc-dataset-research",url:"https://open.canada.ca/data/en/api/3/action/package_show?id=e61c8587-2cc9-4775-b34e-f1041ad00410"})
});
const clean=s=>s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/\s+/g," ").trim();
function validDay(x){return /^20\d{2}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+"T00:00:00Z"))&&new Date(Date.parse(x+"T00:00:00Z")).toISOString().slice(0,10)===x;}
export function countKoreanOpeningRows(html,today){
 if(!validDay(today))throw Error("kr_today_invalid");
 const rows=[];for(const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  if(rows.length>=200)throw Error("kr_row_budget");const cells=[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>clean(c[1]));
  if(cells.length<5||cells.length>10)continue;
  const dates=cells.filter(validDay);if(dates.length!==2||dates[0]>today||dates[1]<=today)continue;
  const title=cells.find(c=>/채용\s*(?:공고|시험)|모집\s*공고|채용.*공고/.test(c));if(!title||/합격자|합격발표|면접\s*(?:시험|안내)|서류전형\s*(?:결과|합격)|정정|취소|연장/.test(title))continue;
  rows.push({publishedDate:dates[0],closingDate:dates[1]});
 }return rows.length;
}
export function countItalyLinks(html){
 const seen=new Set();for(const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)){
  let u;try{u=new URL(m[1].replaceAll("&amp;","&"),SOURCES.IT.url);}catch{continue;}
  if(u.origin==="https://www.inpa.gov.it"&&u.pathname==="/bandi-e-avvisi/dettaglio-bando-avviso/"&&[...u.searchParams].length===1&&/^[a-f0-9]{32}$/i.test(u.searchParams.get("concorso_id")||""))seen.add(u.searchParams.get("concorso_id").toLowerCase());
  if(seen.size>2000)throw Error("it_link_budget");
 }return seen.size;
}
export function countAustraliaLinks(html){
 const seen=new Set();for(const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)){
  let u;try{u=new URL(m[1].replaceAll("&amp;","&"),SOURCES.AU.url);}catch{continue;}
  if(u.origin==="https://www.apsjobs.gov.au"&&/^\/s\/job-details\/?$/.test(u.pathname)&&[...u.searchParams].length===1&&/^[A-Za-z0-9]{15,18}$/.test(u.searchParams.get("title")||""))seen.add(u.searchParams.get("title"));
  if(seen.size>2000)throw Error("au_link_budget");
 }return seen.size;
}
export function parseCanadaDataset(payload){
 const d=payload?.result;if(payload?.success!==true||d?.id!=="e61c8587-2cc9-4775-b34e-f1041ad00410"||!Array.isArray(d.resources)||d.resources.length>1000)throw Error("ca_dataset_identity");
 const csv=d.resources.filter(r=>String(r.format).toLowerCase()==="csv");return {resources:csv.length,metadataOnly:true,activeVacancyEvidence:false,licence:typeof d.license_id==="string"?d.license_id.slice(0,80):null};
}
export async function probeAdditional({country,fetcher=fetch,sleep,now=Date.now()}={}){
 const source=Object.hasOwn(SOURCES,country)?SOURCES[country]:null;if(!source)throw Error("country_unknown");
 const u=new URL(source.url),json=country==="CA",policy={sourceId:source.id,host:u.hostname,automatedCollectionEnabled:true,automationStatus:"documented_public_research",allowedPaths:[u.pathname],allowedContentTypes:[json?"application/json":"text/html"]};
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 const text=new TextDecoder("utf-8",{fatal:true}).decode(r.bytes);
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const counts=json?parseCanadaDataset(JSON.parse(text)):{candidates:country==="IT"?countItalyLinks(text):country==="KR"?countKoreanOpeningRows(text,today):countAustraliaLinks(text)};
 if(!json&&!counts.candidates)throw Error("no_native_candidates_or_client_rendered");
 return {country,sourceId:source.id,...counts,sha256:createHash("sha256").update(r.bytes).digest("hex"),publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await probeAdditional({country:process.argv[2]})));}catch(e){console.log(JSON.stringify({country:process.argv[2],state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
