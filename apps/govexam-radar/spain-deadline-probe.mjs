// Read official BOE document text only for known opening-call candidates.
import {extractBoeRelativeRule,computeSpanishRelative} from "./spanish-relative-deadline.mjs";
import {probeBoe} from "./spain-boe-probe.mjs";import {fetchOfficialSource} from "./source-connectors.mjs";import {extractDeadlineEvidence} from "./deadline-evidence.mjs";import {createHash} from "node:crypto";import {pathToFileURL} from "node:url";
const HOST="www.boe.es",PATH="/diario_boe/txt.php",ID="es-boe-recruitment";
export function boeText(html){if(typeof html!=="string"||html.length>2*1024*1024)throw Error("boe_text_budget");
 const body=/<div\b[^>]*\bid=["']textoxslt["'][^>]*>([\s\S]*)/i.exec(html)?.[1];if(!body)throw Error("boe_document_body_unconfirmed");
 return body.split(/<div\b[^>]*\bid=["'](?:analisis|referencias|pie)["']/i)[0].replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi,"").replace(/<\/(?:p|h[1-6]|li|div|tr)>/gi,"\n").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&aacute;/g,"á").replace(/&iacute;/g,"í").replace(/&oacute;/g,"ó");
}
export async function verifyBoeDeadline(row,{fetcher=fetch,sleep}={}){
 if(row?.classification!=="opening_call_candidate"||!/^BOE-A-20\d{2}-\d+$/.test(row.reference)||row.officialUrl!=="https://"+HOST+PATH+"?id="+row.reference)throw Error("boe_document_identity");
 const source={id:ID,url:row.officialUrl},policy={sourceId:ID,host:HOST,automatedCollectionEnabled:true,automationStatus:"documented_open_data_research",allowedPaths:[PATH],allowedContentTypes:["text/html"]};
 const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:2*1024*1024});
 const text=boeText(new TextDecoder("utf-8",{fatal:true}).decode(r.bytes));const evidence=extractDeadlineEvidence(text,{language:"es"}),rule=extractBoeRelativeRule(text);let relative=null;if(rule&&evidence.state==="relative_or_ambiguous"){try{relative=computeSpanishRelative({publicationDate:row.publishedDate,rule});}catch(e){relative={state:"unresolved",reason:e.message,publicationAuthorized:false};}}return {...evidence,relative,sha256:createHash("sha256").update(r.bytes).digest("hex"),reference:row.reference};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const r=await probeBoe({date:process.argv[2]});const outcomes=[];for(const row of r.rows.slice(0,2)){try{outcomes.push(await verifyBoeDeadline(row));}catch(e){outcomes.push({state:"blocked",errorCode:String(e.message).slice(0,80)});}}console.log(JSON.stringify({candidates:r.rows.length,outcomes,publicationAuthorized:false}));if(!outcomes.some(x=>x.sha256))process.exitCode=1;}catch(e){console.log(JSON.stringify({state:"blocked",errorCode:String(e.message).slice(0,80)}));process.exitCode=1;}}
