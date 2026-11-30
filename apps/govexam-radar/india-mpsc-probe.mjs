// Research only: official Meghalaya PSC advertisements, bounded PDF text extraction.
import {fetchOfficialSource} from "./source-connectors.mjs";
import {extractPdfText} from "./recruitment-document.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const HOST="mpsc.meghalaya.gov.in",ORIGIN="https://"+HOST;
const source={id:"india-meghalaya-psc",url:ORIGIN+"/"};
const MONTHS=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
export function discoverAdvertisements(html,now=Date.now()){
 const found=new Map();
 for(const match of html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)){
  let url;try{url=new URL(match[1],ORIGIN);}catch{continue;}
  if(url.origin!==ORIGIN||url.search||url.hash||url.username||url.password)continue;
  const m=/^\/advt\/Advt(\d{1,2})([A-Za-z]{3})(20\d{2})[a-z]?\.pdf$/i.exec(url.pathname);
  if(!m)continue;
  const month=MONTHS.indexOf(m[2].toLowerCase()),day=+m[1],year=+m[3],date=Date.UTC(year,month,day);
  if(month<0||new Date(date).getUTCDate()!==day||date>now+86400000||date<now-60*86400000)continue;
  found.set(url.href,date);
 }
 return [...found].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,4).map(([url])=>url);
}
export function deadlineEvidence(raw,now=Date.now()){
 if(typeof raw!=="string"||!raw.trim())throw Error("pdf_text_missing");
 const text=raw.split("\f")[0].normalize("NFKC").replace(/[\u00ad\u200b]/g,"").replace(/[\u2010-\u2015]/g,"-").replace(/\s+/g," ");
 if(!/MEGHALAYA PUBLIC SERVICE COMMISSION/i.test(text)||! /Applications\s+are\s+invited/i.test(text))throw Error("advertisement_identity_unconfirmed");
 const refs=[...new Set([...text.matchAll(/Advt\.?\s*No\.?\s*(\d+\/20\d{2}-20\d{2})/gi)].map(m=>m[1]))];
 const matches=[...text.matchAll(/On[- ]line Applications will be received up to\s+(\d{1,2}):(\d{2})\s*hrs\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(20\d{2})/gi)];
 if(refs.length!==1||matches.length!==1)throw Error("deadline_or_reference_ambiguous");
 const [,hh,mm,d,mon,y]=matches[0],month=MONTHS.indexOf(mon.slice(0,3).toLowerCase()),day=+d,year=+y;
 const local=Date.UTC(year,month,day,+hh,+mm);
 if(month<0||+hh>23||+mm>59||new Date(local).getUTCDate()!==day)throw Error("invalid_deadline");
 const end=local-19800000;
 return {reference:refs[0],closingAt:new Date(end).toISOString(),candidateCurrent:end>now,publicationAuthorized:false};
}
// Only when ordinary text extraction is empty, allow one bounded research OCR
// of the first page. No OCR-derived record can be automatically published.
export function scanFirstPage(bytes,{run=execFileSync}={}){
 if(!Buffer.isBuffer(bytes)||bytes.length>5*1024*1024||bytes.subarray(0,5).toString()!=="%PDF-")throw Error("invalid_scan_pdf");
 const dir=mkdtempSync(join(tmpdir(),"globalgov-mpsc-scan-"));
 try{
  const path=join(dir,"notice.pdf"),image=join(dir,"page");
  writeFileSync(path,bytes,{mode:0o600,flag:"wx"});
  run("pdftoppm",["-f","1","-l","1","-scale-to","2200","-gray","-png","-singlefile",path,image],{timeout:12000,maxBuffer:65536,stdio:["ignore","pipe","pipe"]});
  const text=run("tesseract",[image+".png","stdout","-l","eng","--psm","6"],{timeout:20000,maxBuffer:128*1024,encoding:"utf8",stdio:["ignore","pipe","pipe"],env:{...process.env,OMP_THREAD_LIMIT:"1"}});
  if(typeof text!=="string"||!text.trim())throw Error("scan_text_missing");
  return text;
 }finally{rmSync(dir,{recursive:true,force:true});}
}
export async function probe({fetcher=fetch,now=Date.now(),extract=extractPdfText,sleep,scan=null}={}){
 const access={sourceId:source.id,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_research_only",allowedPaths:["/"],allowedContentTypes:["text/html"]};
 const html=await fetchOfficialSource({source,url:source.url,fetcher,policyOverride:access,maxBytes:2*1024*1024,sleep});
 const links=discoverAdvertisements(new TextDecoder("utf-8",{fatal:true}).decode(html.bytes),now),results=[];
 let scanAttempted=false;
 for(const url of links){
  try{
   const policy={...access,allowedPaths:[new URL(url).pathname],allowedContentTypes:["application/pdf"]};
   const r=await fetchOfficialSource({source,url,fetcher,policyOverride:policy,maxBytes:5*1024*1024,sleep});
   const bytes=Buffer.from(r.bytes),raw=extract(bytes,{ocr:false});
   const diagnostic={textChars:raw.trim().length,firstPageChars:raw.split("\f")[0].trim().length,headerDetected:/MEGHALAYA\s+PUBLIC\s+SERVICE\s+COMMISSION/i.test(raw),applicationDetected:/Applications\s+are\s+invited/i.test(raw),documentSha256:createHash("sha256").update(bytes).digest("hex")};
   let evidence;try{evidence=deadlineEvidence(raw,now);}catch(error){
    if(error.message==="pdf_text_missing"&&scan&&!scanAttempted){scanAttempted=true;try{const scanText=scan(bytes),candidate=deadlineEvidence(scanText,now);results.push({url,state:"scan_research_candidate",scanEvidence:candidate,diagnostic,publicationAuthorized:false});continue;}catch(scanError){diagnostic.scanError=String(scanError.message).slice(0,100);}}
    results.push({url,state:"blocked",errorCode:String(error.message).slice(0,100),diagnostic,publicationAuthorized:false});continue;
   }
   results.push({url,...evidence,diagnostic,sha256:createHash("sha256").update(bytes).digest("hex")});
  }catch(e){results.push({url,state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false});}
 }
 return {researchOnly:true,discovered:links.length,results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const r=await probe({scan:process.env.GLOBALGOV_MPSC_SCAN_RESEARCH==="true"?scanFirstPage:null});console.log(JSON.stringify(r));if(!r.results.some(x=>x.candidateCurrent))process.exitCode=1;}catch(e){console.log(JSON.stringify({researchOnly:true,state:"blocked",errorCode:String(e.message).slice(0,100)}));process.exitCode=1;}}
