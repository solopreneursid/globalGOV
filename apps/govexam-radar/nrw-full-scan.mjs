// Explicit, bounded full-search rehearsal. Does not authorize publication or
// mark absent records withdrawn. Network budget separate from the 32/day
// production collection profile; invoked only in a dedicated CI research run.
import {probeNrw} from "./germany-nrw-probe.mjs";
import {toNrwPreviewRow,verifyNrwDetail} from "./nrw-preview.mjs";
import {pathToFileURL} from "node:url";
export async function scanNrwComplete({fetcher=fetch,sleep,now=Date.now(),maxPages=120,maxDetails=3}={}){
 if(!Number.isSafeInteger(maxPages)||maxPages<1||maxPages>120||!Number.isSafeInteger(maxDetails)||maxDetails<1||maxDetails>5)throw Error("nrw_full_budget");
 let requests=0,bytes=0;const transport=async (u,o)=>{
  if(++requests>2*(maxPages+maxDetails)||bytes>=16*1024*1024)throw Error("nrw_full_transport_budget");
  const r=await fetcher(u,o);const remaining=16*1024*1024-bytes;
  if(Number(r.headers.get("content-length")||0)>remaining){await r.body?.cancel();throw Error("nrw_full_byte_budget");}
  if(!r.body)return r;const reader=r.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;bytes+=value.byteLength;if(bytes>16*1024*1024){await reader.cancel();throw Error("nrw_full_byte_budget");}chunks.push(value);}}finally{reader.releaseLock();}
  return new Response([204,205,304].includes(r.status)?null:Buffer.concat(chunks,size),{status:r.status,headers:r.headers});
 };
 const result=await probeNrw({fetcher:transport,sleep,now,maxPages});
 if(!result.pagination?.complete)throw Error("nrw_full_scan_incomplete");
 const sample=result.rows.length<=maxDetails?result.rows:Array.from({length:maxDetails},(_,i)=>result.rows[Math.floor(i*(result.rows.length-1)/Math.max(1,maxDetails-1))]);
 let verified=0;for(const row of sample){toNrwPreviewRow(row,now);await verifyNrwDetail(row,{fetcher:transport,sleep});verified++;}
 if(!verified)throw Error("nrw_full_no_verified_samples");
 return {completeSearch:true,immutableSnapshot:false,publicationAuthorized:false,received:result.received,accepted:result.rows.length,rejected:result.rejected,detailSamplesVerified:verified,allDetailsVerified:verified===result.rows.length,requests,bytes,pagination:result.pagination,sha256:result.sha256};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await scanNrwComplete()));}catch(e){console.log(JSON.stringify({state:"blocked",errorCode:String(e.message).slice(0,100),publicationAuthorized:false}));process.exitCode=1;}}
