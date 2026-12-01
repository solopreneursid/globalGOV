// Bounded document extraction for source-discovered regional PDF candidates.
// Research-only: no applicant data, full documents or extracted text persisted.
import {discoverRegional} from "./regional-discovery-probe.mjs";import {fetchOfficialSource} from "./source-connectors.mjs";import {extractPdfText} from "./recruitment-document.mjs";import {extractDeadlineEvidence} from "./deadline-evidence.mjs";import {createHash} from "node:crypto";import {pathToFileURL} from "node:url";
export async function probeRegionalDocuments({target,fetcher=fetch,sleep,extract=extractPdfText}={}){
 const result=await discoverRegional({target,fetcher,sleep,includeCandidates:true}),outcomes=[];
 for(const row of result.candidateRows.slice(0,2)){
  const u=new URL(row.officialUrl),india=target==="india-meghalaya",host=india?"mpsc.meghalaya.gov.in":"www.dpsa.gov.za",prefix=india?"/advt/":"/dpsa2g/documents/vacancies/"+result.latest.year+"/";
  if(u.protocol!=="https:"||u.hostname!==host||u.port||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(prefix)||!u.pathname.toLowerCase().endsWith(".pdf"))throw Error("regional_document_boundary");
  const source={id:result.sourceId,url:u.href},policy={sourceId:source.id,host,automatedCollectionEnabled:true,automationStatus:"documented_public_research",allowedPaths:[u.pathname],allowedContentTypes:["application/pdf"]};
  try{const r=await fetchOfficialSource({source,policyOverride:policy,fetcher,sleep,maxBytes:10*1024*1024});const bytes=Buffer.from(r.bytes),text=extract(bytes,{ocr:false});outcomes.push({sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length,...extractDeadlineEvidence(text)});}catch(e){outcomes.push({state:"blocked",errorCode:String(e.message).slice(0,80)});}
 }
 return {target,discovered:result.candidateRows.length,outcomes,publicationAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const r=await probeRegionalDocuments({target:process.argv[2]});console.log(JSON.stringify(r));if(!r.outcomes.some(x=>x.sha256))process.exitCode=1;}catch(e){console.log(JSON.stringify({state:"blocked",errorCode:String(e.message).slice(0,80)}));process.exitCode=1;}}
