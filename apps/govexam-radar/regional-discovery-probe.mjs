// Research-only candidate discovery from official publication pages.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const sources={
 "india-meghalaya":{id:"india-meghalaya-advertisement-research",url:"https://mpsc.meghalaya.gov.in/advertisements.html",policyUrl:"https://mpsc.meghalaya.gov.in/terms.html"},
 "south-africa":{id:"za-dpsa-circular-research",url:"https://www.dpsa.gov.za/newsroom/psvc/",policyUrl:"https://www.dpsa.gov.za/terms-of-use/"}
};
function anchors(html,base){
 if(typeof html!=="string"||Buffer.byteLength(html)>2*1024*1024)throw Error("discovery_html_budget");
 const cleaned=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,"");
 const out=[];for(const m of cleaned.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)){
  if(out.length>=3000)throw Error("discovery_link_budget");let u;try{u=new URL((m[1]??m[2]).replaceAll("&amp;","&"),base);}catch{continue;}
  if(u.origin!==new URL(base).origin||u.username||u.password||u.port||u.search||u.hash)continue;
  out.push({url:u.href,path:u.pathname,label:m[3].replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim()});
 }return out;
}
export function parseMeghalaya(html){
 const base=sources["india-meghalaya"].url,rows=[],seen=new Set();
 for(const a of anchors(html,base)){
  if(!/^\/advt\/[A-Za-z0-9_%().-]+\.pdf$/i.test(a.path)||!/applications\s+are\s+invited/i.test(a.label)||/\b(?:corrigendum|addendum|cancellation|result|extension)\b/i.test(a.label.slice(0,100))||seen.has(a.url))continue;
  seen.add(a.url);rows.push({officialUrl:a.url,jurisdictionId:"IN-ML",kind:"opening_advertisement_candidate",publicationAuthorized:false});
 }return rows;
}
export function parseDpsa(html){
 const base=sources["south-africa"].url,rows=[],seen=new Set();
 for(const a of anchors(html,base)){
  const m=/^\/newsroom\/psvc\/circular-(\d{1,2})-of-(20\d{2})\/$/.exec(a.path);
  if(!m||Number(m[1])<1||Number(m[1])>53||seen.has(a.url))continue;seen.add(a.url);rows.push({officialUrl:a.url,number:Number(m[1]),year:Number(m[2]),kind:"circular_candidate",publicationAuthorized:false});
 }return rows.sort((a,b)=>b.year-a.year||b.number-a.number);
}
export function parseDpsaDocuments(html,circular){
 const base=new URL(circular.officialUrl);
 if(base.origin!=="https://www.dpsa.gov.za"||!/^\/newsroom\/psvc\/circular-\d{1,2}-of-20\d{2}\/$/.test(base.pathname))throw Error("dpsa_circular_invalid");
 const prefix="/dpsa2g/documents/vacancies/"+circular.year+"/";
 const rows=[],seen=new Set();
 for(const a of anchors(html,base.href)){
  if(!a.path.startsWith(prefix)||!a.path.toLowerCase().endsWith(".pdf")||seen.has(a.url))continue;
  seen.add(a.url);rows.push({officialUrl:a.url,kind:"circular_document_candidate",publicationAuthorized:false});
 }return rows;
}
async function getHtml(source,url,fetcher,sleep){
 const u=new URL(url),policy={sourceId:source.id,host:u.hostname,automatedCollectionEnabled:true,automationStatus:"documented_public_research",allowedPaths:[u.pathname],allowedContentTypes:["text/html"]};
 const r=await fetchOfficialSource({source,url:u.href,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 return {html:new TextDecoder("utf-8",{fatal:true}).decode(r.bytes),sha256:createHash("sha256").update(r.bytes).digest("hex")};
}
export async function discoverRegional({target,fetcher=fetch,sleep,includeCandidates=false}={}){
 const source=Object.hasOwn(sources,target)?sources[target]:null;if(!source)throw Error("unknown_regional_target");
 const r=await getHtml(source,source.url,fetcher,sleep);
 const rows=target==="india-meghalaya"?parseMeghalaya(r.html):parseDpsa(r.html);
 if(!rows.length)throw Error("regional_no_candidates");
 let documents=0,latest=null,documentRows=[];
 if(target==="south-africa"){latest=rows[0];const d=await getHtml(source,latest.officialUrl,fetcher,sleep);documentRows=parseDpsaDocuments(d.html,latest);documents=documentRows.length;if(!documents)throw Error("dpsa_no_documents");}
 return {sourceId:source.id,policyUrl:source.policyUrl,candidates:rows.length,documents,latest,sha256:r.sha256,publicationAuthorized:false,...(includeCandidates?{candidateRows:target==="south-africa"?documentRows:rows}: {})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await discoverRegional({target:process.argv[2]})));}catch(e){console.log(JSON.stringify({target:process.argv[2],state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
