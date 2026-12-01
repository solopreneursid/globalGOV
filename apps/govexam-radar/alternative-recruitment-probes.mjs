// Independently permitted, source-specific discovery routes. These records
// are research evidence, never published automatically.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const TOURS="https://data.tours-metropole.fr",TOURS_PATH="/api/explore/v2.1/catalog/datasets/offres-emploi-tours/records";
const ICMR="https://www.icmr.gov.in",ICMR_PATH="/employment-opportunities";
const IT="https://www.gazzettaufficiale.it",IT_PATH="/gazzetta/concorsi/caricaDettaglio";
const RDD="https://applyrdd.jharkhand.gov.in",RDD_PATH="/CurrentOpenings.aspx";
const TAS="https://nre.tas.gov.au",TAS_PATH="/about-the-department/careers/job-vacancies";
const configs=Object.freeze({AU:{id:"au-tas-nre-research",url:TAS+TAS_PATH,type:"text/html"},FR:{id:"fr-tours-research",url:TOURS+TOURS_PATH+"?limit=100",type:"application/json"},IN:{id:"in-icmr-research",url:ICMR+ICMR_PATH+"?status=Open",type:"text/html"},JH:{id:"in-jharkhand-rdd-research",url:RDD+RDD_PATH,type:"text/html"},IT:{id:"it-gazette-research",url:IT+IT_PATH+"?dataPubblicazioneGazzetta=2026-11-27&elenco30giorni=true&numeroGazzetta=92",type:"text/html"}});
const valid=s=>typeof s==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(Date.parse(s+"T00:00:00Z")).toISOString().slice(0,10)===s;
const months="jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const italian="gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(" ");
const text=s=>String(s??"").replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim();
function parseDate(raw,lang="en"){
 const m=lang==="it"?/^(\d{1,2})\s+([a-z]+)\s+(20\d{2})$/i.exec(raw):/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(20\d{2})$/i.exec(raw);
 if(!m)return null;const month=lang==="it"?italian.indexOf(m[2].toLowerCase())+1:months.indexOf(m[1].slice(0,3).toLowerCase())+1;
 const date=m[3]+"-"+String(month).padStart(2,"0")+"-"+String(lang==="it"?m[1]:m[2]).padStart(2,"0");return valid(date)?date:null;
}
function links(html,origin){const out=[];for(const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){let u;try{u=new URL(m[1].replaceAll("&amp;","&"),origin);}catch{continue;}if(u.origin===origin&&!u.username&&!u.password&&!u.port&&!u.hash)out.push({u,label:text(m[2])});if(out.length>3000)throw Error("local_link_budget");}return out;}
export function parseIcmr(html,today){
 if(!valid(today)||!(/Name\s+Of\s+Vacancy/i.test(text(html))&&/Last\s+Date/i.test(text(html))))throw Error("icmr_table_schema");
 const rows=[],refs=new Set();for(const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x=>text(x[1]));
  if(cells.length<6||cells.length>9||!/^\d+$/.test(cells[0])||cells[3]!=="Open"||!/^(?:Temporary|Permanent) Posts$/i.test(cells[4]))continue;
  const closingDate=parseDate(cells[5]);if(!closingDate||closingDate<=today||!/ICMR/i.test(cells[2])||/\b(?:result|shortlist|corrigendum|cancellation)\b/i.test(cells[1]))continue;
  const pdf=links(m[1],ICMR).find(x=>x.u.pathname.startsWith("/icmrobject/")&&x.u.pathname.toLowerCase().endsWith(".pdf")&&/advertisement/i.test(x.label)&&!x.u.search);
  if(!pdf||refs.has(pdf.u.href)||cells[1].length>500||cells[2].length>150)continue;refs.add(pdf.u.href);
  rows.push({title:cells[1],employer:cells[2],closingDate,officialUrl:pdf.u.href,publicationAuthorized:false});if(rows.length>200)throw Error("icmr_row_budget");
 }return rows;
}
export function parseTours(payload,today){
 if(!valid(today)||!Number.isSafeInteger(payload?.total_count)||payload.total_count<0||!Array.isArray(payload.results)||payload.results.length>100||payload.results.length>payload.total_count)throw Error("tours_schema");
 const rows=[],refs=new Set();
 for(const r of payload.results){
  const id=String(r.id??""),title=r.title??r.titre,employer=r.organization_name??r.organisation_name,day=r.end_date??r.date_fin??r.date_end,status=r.status,url=r.url;
  let u;try{u=new URL(url);}catch{continue;}
  if(!/^\d{1,15}$/.test(id)||refs.has(id)||typeof title!=="string"||!title.trim()||title.length>250||typeof employer!=="string"||!employer.trim()||employer.length>200||!valid(day)||day<=today||status!=="open"||u.protocol!=="https:"||u.username||u.password||u.port||!["tours.fr","www.tours.fr","tours-metropole.fr","www.tours-metropole.fr","emploi.tours.fr","emploi.tours-metropole.fr"].includes(u.hostname))continue;
  refs.add(id);rows.push({reference:id,title,employer,closingDate:day,officialUrl:u.href,publicationAuthorized:false});
 }
 return {received:payload.results.length,total:payload.total_count,complete:payload.results.length===payload.total_count,rows,schema:Object.keys(payload.results[0]??{}).filter(k=>/^[a-zA-Z_][a-zA-Z0-9_]{0,60}$/.test(k)).slice(0,70)};
}
export function parseItalyGazette(html,today){
 if(!valid(today)||!/Concorsi ed Esami/i.test(text(html)))throw Error("italy_gazette_schema");
 const rows=[],refs=new Set();
 for(const a of links(html,IT)){
  const m=/\bCONCORSO\s*\(scad\.\s*(\d{1,2}\s+[a-z]+\s+20\d{2})\)/i.exec(a.label);
  if(!m||!/\b(?:caricaDettaglioAtto|atto)\b/i.test(a.u.pathname)||refs.has(a.u.href))continue;
  const day=parseDate(m[1],"it");if(!day||day<=today)continue;refs.add(a.u.href);rows.push({closingDate:day,officialUrl:a.u.href,publicationAuthorized:false});
 }
 // The date can be in an adjacent label; record only candidate count, not jobs.
 const labels=[...text(html).matchAll(/\bCONCORSO\s*\(scad\.\s*(\d{1,2}\s+[a-z]+\s+20\d{2})\)/gi)].filter(m=>{const d=parseDate(m[1],"it");return d&&d>today;});
 return {linkedCandidates:rows.length,datedHeadings:labels.length,rows};
}
export function countTasmania(html,today){
 if(!valid(today)||!/Job Vacancies/i.test(text(html)))throw Error("tas_schema");
 const found=new Set();for(const m of html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>([\s\S]*?)(?=<h[23]\b|$)/gi)){
  const title=text(m[1]),part=text(m[2]);if(/register|expression of interest/i.test(title)||!/(?:Department of Natural Resources and Environment Tasmania)/i.test(part))continue;
  const ref=/\((\d{5,8})\)\s*$/.exec(title)?.[1],date=/Applications close:\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s*(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})/i.exec(part);
  if(!ref||!date)continue;const day=parseDate(date[2]+" "+date[1]+", "+date[3]);if(day&&day>today)found.add(ref);
 }return found.size;
}
export async function probeAlternative({target,fetcher=fetch,sleep,now=Date.now()}={}){
 const c=Object.hasOwn(configs,target)?configs[target]:null;if(!c)throw Error("unknown_alternative_target");
 const u=new URL(c.url),source={id:c.id,url:u.href},policy={sourceId:c.id,host:u.hostname,automatedCollectionEnabled:true,automationStatus:"documented_public_research",allowedPaths:[u.pathname],allowedContentTypes:[c.type]};
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 const body=new TextDecoder("utf-8",{fatal:true}).decode(r.bytes),today=new Intl.DateTimeFormat("sv-SE",{timeZone:target==="IN"||target==="JH"?"Asia/Kolkata":target==="AU"?"Australia/Hobart":"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 let data;if(target==="FR"){const x=parseTours(JSON.parse(body),today);data={received:x.received,total:x.total,complete:x.complete,candidates:x.rows.length,schema:x.schema};}else if(target==="IN"){data={candidates:parseIcmr(body,today).length};}else if(target==="IT"){const x=parseItalyGazette(body,today);data={candidates:x.linkedCandidates,datedHeadings:x.datedHeadings};}else if(target==="AU"){data={candidates:countTasmania(body,today),nonCommercialResearchOnly:true};}else{data={portalAccessible:/Current Openings/i.test(text(body)),candidates:links(body,RDD).filter(x=>/\brecruitment\b|\badvertisement\b/i.test(x.label)&&x.u.pathname.toLowerCase().endsWith(".pdf")).length};}
 return {target,sourceId:c.id,...data,sha256:createHash("sha256").update(r.bytes).digest("hex"),publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const r=await probeAlternative({target:process.argv[2]});console.log(JSON.stringify(r));if(!r.candidates&&!r.datedHeadings)process.exitCode=1;}catch(e){console.log(JSON.stringify({target:process.argv[2],state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
