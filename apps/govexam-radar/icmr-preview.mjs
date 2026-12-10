// ICMR's official employment index + original PDF. No candidate is admitted
// from a last/interview date alone; explicit application deadline must agree.
import {createHash} from "node:crypto";
import {fetchOfficialSource} from "./source-connectors.mjs";
import {sourceRights} from "./source-rights.mjs";
import {parseIcmr} from "./alternative-recruitment-probes.mjs";
import {extractPdfText} from "./recruitment-document.mjs";
const ID="in-icmr-recruitment",HOST="www.icmr.gov.in",INDEX="https://"+HOST+"/employment-opportunities?status=Open",PDF=/^\/icmrobject\/uploads\/Recruitment\/[A-Za-z0-9_.-]+\.pdf$/i;
const months="january february march april may june july august september october november december".split(" ");
const validDay=s=>typeof s==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(Date.parse(s+"T00:00:00Z")).toISOString().slice(0,10)===s;
const today=now=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
function day(y,m,d){const x=y+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");return validDay(x)?x:null;}
const month=s=>months.findIndex(x=>x===s||x.slice(0,3)===s)+1;
export function explicitApplicationDates(text){
 if(typeof text!=="string"||text.length>2*1024*1024)throw Error("icmr_text_budget");
 const t=text.normalize("NFKC").replace(/\s+/g," ").toLowerCase(),dates=new Set();
 // Restrict to explicit deadline labels; do not treat publication or interview date as deadline.
 const labels=/(?:last date (?:for|of) (?:receipt|submission|receiving|applying)(?:\s+of)?(?:\s+(?:online\s+)?applications?)?|last date (?:for|of) (?:online )?applications?|closing date (?:for (?:online )?applications?)?|(?:online )?applications? (?:must be (?:received|submitted)|can be submitted|shall be submitted|up to|on or before)|(?:invite[s]?|invited) online applications[^.]{0,100}?\bup to)\b/gi;
 for(const match of t.matchAll(labels)){const span=t.slice(match.index+match[0].length,match.index+match[0].length+130).split(/[;\n]/)[0];if(/\b(?:within|from the date|working days|calendar days)\b/.test(span))continue;
 for(const m of span.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?\s*,?\s*(20\d{2})\b/g)){const d=day(m[3],month(m[2]),m[1]);if(d)dates.add(d);}
 for(const m of span.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(20\d{2})\b/g)){const d=day(m[3],month(m[1]),m[2]);if(d)dates.add(d);}
 for(const m of span.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/g)){const d=day(m[3],Number(m[2]),m[1]);if(d)dates.add(d);}
 }
 return [...dates].sort();
}
function normal(s){return s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g,"");}
export function verifyIcmrCandidate(row,text,now){
 const title=row?.title,employer=row?.employer,u=new URL(row?.officialUrl);
 if(typeof title!=="string"||title.length>350||!title.trim()||typeof employer!=="string"||employer.length>150||!/^ICMR(?:[-\s]|$)/i.test(employer)||/[<>\u0000-\u001f\u007f]/.test(title+employer)||/walk[ -]?in|interview|extension|extended|corrigendum|cancellation|result|shortlist|portal.*live shortly/i.test(title)||u.protocol!=="https:"||u.hostname!==HOST||u.port||u.username||u.password||u.search||u.hash||!PDF.test(u.pathname)||!validDay(row.closingDate)||row.closingDate<=today(now))throw Error("icmr_candidate_boundary");
 const dates=explicitApplicationDates(text);if(dates.length!==1||dates[0]!==row.closingDate)throw Error("icmr_deadline_unconfirmed");
 // Require a distinctive official advertisement reference in both documents.
 const refs=[...title.matchAll(/\b(?:advt?\.?|advertisement)\s*(?:no\.?\s*)?[:]?\s*([A-Za-z0-9][A-Za-z0-9._-]*(?:\s*\/\s*[A-Za-z0-9][A-Za-z0-9._-]*){1,12})/gi)].map(m=>m[1].trim().replace(/\s+(?:for|dated|dt|last date|the post)\b.*$/i,"")).filter(x=>/\d/.test(x)&&x.includes("/")&&normal(x).length>=8);
 if(!/\bicmr\b|indian council of medical research/i.test(text)||!refs.some(ref=>normal(text).includes(normal(ref))))throw Error("icmr_identity_unconfirmed");
 const cutoff=new Date(Date.parse(row.closingDate+"T00:00:00Z")-330*60000).toISOString();
 return {source_id:ID,source_ref:createHash("sha256").update(u.href).digest("hex").slice(0,32),title,employer,region:"ICMR institutes",source_page:u.href,closing_at:cutoff,closing_date:row.closingDate,last_seen_at:now,review_state:"official_feed_unreviewed",life_status:"open",stream:"Unclassified"};
}
export async function buildIcmrPreview({fetcher=fetch,sleep,now=Date.now(),extract=extractPdfText,maxDetails=2}={}){
 if(sourceRights(ID)?.commercialReuseApprovedForCurrentFields!==true||!Number.isSafeInteger(maxDetails)||maxDetails<1||maxDetails>12)throw Error("icmr_policy");
 const get=async(url,type,maxBytes)=>{const u=new URL(url),source={id:ID,url:u.href},policy={sourceId:ID,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_public_research",allowedPaths:[u.pathname],allowedContentTypes:[type]};return fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes});};
 const index=await get(INDEX,"text/html",2*1024*1024),candidates=parseIcmr(new TextDecoder("utf-8",{fatal:true}).decode(index.bytes),today(now)),rows=[],errors=[];
 const eligible=candidates.filter(r=>r.title.length<=350&&!/walk[ -]?in|interview|extension|extended|corrigendum|cancellation|result|shortlist|portal.*live shortly/i.test(r.title)&&PDF.test(new URL(r.officialUrl).pathname)&&/(?:advt|advertisement)/i.test(r.title));
 for(const row of eligible.slice(0,maxDetails)){try{const pdf=await get(row.officialUrl,"application/pdf",3*1024*1024);const verified=verifyIcmrCandidate(row,extract(Buffer.from(pdf.bytes),{ocr:false}),now);rows.push(verified);}catch(e){errors.push(String(e.message).replace(/[^a-zA-Z0-9_]/g,"_").slice(0,80));}}
 return {rows,generatedAt:now,sourceHealthy:rows.length>0,usage:{observed:candidates.length,eligible:eligible.length,detailVerified:rows.length,detailRejected:errors.length,errors,partial:true,withdrawalInference:false}};
}
