// Shared, provider-independent acquisition policy and extraction primitives.
// No external inference, aggregator, credential registration or per-notice approval.
const H=3600000,D=24*H,MAX=2*1024*1024,HEX=/^[a-f0-9]{64}$/;
const clean=(s,n)=>typeof s==="string"&&s.trim()&&s.length<=n&&!/[<>\u0000-\u001f\u007f]/.test(s)?s.trim():null;
function https(s){try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash?u:null;}catch{return null;}}
export function assessSourceEvidence({source,evidence,now=Date.now()}={}){
 const u=https(source?.url),p=https(evidence?.policyUrl);
 if(!u||!p||!Number.isSafeInteger(now)||!source?.authorityId||evidence?.sourceId!==source.id||evidence?.authorityId!==source.authorityId||evidence?.host!==u.hostname||!HEX.test(evidence?.policySha256||"")||!Number.isSafeInteger(evidence?.observedAt)||evidence.observedAt>now||now-evidence.observedAt>90*D)return {state:"candidate",reason:"source_evidence_unconfirmed"};
 if(evidence.access==="restricted"||evidence.reuse==="denied")return {state:"restricted",reason:"explicit_restriction"};
 // Approval is about source terms, not a human approving every record.
 // Only documented grants applicable to these facts can satisfy admission.
 if(evidence.access!=="public_permitted"||!["open_licence","explicit_attributed_factual_reuse"].includes(evidence.reuse)||!clean(evidence.attribution,500)||!Array.isArray(evidence.allowedPaths)||!evidence.allowedPaths.includes(u.pathname))return {state:"candidate",reason:"access_or_reuse_unconfirmed"};
 if(evidence.adapterVerified!==true)return {state:"candidate",reason:"extraction_unverified"};
 return {state:"eligible",reason:"documented_public_source",sourceId:source.id,authorityId:source.authorityId,policyUrl:p.href,attribution:evidence.attribution};
}
export function classifyAcquisitionFailure(code){
 const c=String(code||"").toLowerCase();
 if(/robots|captcha|forbidden|access_denied|not_permitted|policy|restricted|http_40[13]|redirect_requires/.test(c))return {state:"restricted",delayMs:7*D,recovery:"alternative_permitted_channel"};
 if(/429|rate_limit/.test(c))return {state:"error",delayMs:6*H,recovery:"slow_down"};
 if(/schema|parse|identity|content_type|invalid_json|snapshot_incomplete|missing_text/.test(c))return {state:"error",delayMs:12*H,recovery:"retest_extractor"};
 if(/budget/.test(c))return {state:"error",delayMs:3*H,recovery:"next_budget_window"};
 return {state:"error",delayMs:3*H,recovery:"retry_with_backoff"};
}
// Choose only independently admitted channels for the same authority. A blocked
// URL never confers permission on another URL or automatically authorizes it.
export function chooseRecoveryChannels({failed,channels,history={},now=Date.now()}={}){
 if(!failed?.authorityId||!Array.isArray(channels)||channels.length>1000)throw Error("recovery_inputs_invalid");
 return channels.filter(s=>s.id!==failed.id&&s.url!==failed.url&&s.authorityId===failed.authorityId&&s.automatedCollectionEnabled===true&&s.reuseApproved===true&&s.adapterVerified===true&&(!Object.hasOwn(history,s.id)||history[s.id].state==="ok"||now-history[s.id].lastAttempt>=classifyAcquisitionFailure(history[s.id].errorCode).delayMs)).sort((a,b)=>(a.fetchBudget||0)-(b.fetchBudget||0)||(b.priority||0)-(a.priority||0)||a.id.localeCompare(b.id)).map(s=>s.id);
}
function strictInstant(s){
 if(typeof s!=="string"||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(s))return NaN;
 const date=s.slice(0,10),n=Date.parse(date+"T00:00:00Z");
 if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==date)return NaN;
 return Date.parse(s);
}
// One schema.org JobPosting normalizer for JSON feeds and HTML JSON-LD.
// Does not infer employer, eligibility or deadline from free text.
export function extractStructuredJobs({source,body,contentType,now=Date.now()}={}){
 if(!source?.id||!source.authorityId||!source.country||!Array.isArray(source.officialHosts)||!source.officialHosts.length||typeof body!=="string"||new TextEncoder().encode(body).byteLength>MAX||!Number.isSafeInteger(now))throw Error("structured_extraction_inputs_invalid");
 const documents=[];
 if(contentType==="application/json"||contentType==="application/ld+json")documents.push(JSON.parse(body));
 else if(contentType==="text/html"){
  const html=body.replace(/<!--[\s\S]*?-->/g,"");
  for(const m of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){if(documents.length>=32)throw Error("structured_document_limit");documents.push(JSON.parse(m[1]));}
 }else throw Error("structured_content_type_unsupported");
 const queue=[...documents],rows=[],ids=new Set();let visited=0,rejected=0;
 while(queue.length){
  const x=queue.shift();if(++visited>10000)throw Error("structured_node_budget");
  if(Array.isArray(x)){if(queue.length+x.length>10000)throw Error("structured_node_budget");queue.push(...x);continue;}
  if(!x||typeof x!=="object")continue;
  if(Array.isArray(x["@graph"])){queue.push(x["@graph"]);}
  if(!(x["@type"]==="JobPosting"||Array.isArray(x["@type"])&&x["@type"].includes("JobPosting")))continue;
  const title=clean(x.title,220),employer=clean(x.hiringOrganization?.name,220),id=clean(typeof x.identifier==="string"?x.identifier:x.identifier?.value,300),url=https(x.url);
  const region=clean(x.jobLocation?.address?.addressRegion||x.jobLocation?.address?.addressLocality,160);
  const closing=strictInstant(x.validThrough),issued=strictInstant(x.datePosted);
  if(!title||!employer||!id||!region||!url||!source.officialHosts.includes(url.hostname)||!Number.isFinite(closing)||!Number.isFinite(issued)||issued>now||closing<=now||closing<issued){rejected++;continue;}
  if(ids.has(id))throw Error("structured_duplicate_reference");ids.add(id);
  rows.push({sourceId:source.id,authorityId:source.authorityId,sourceRef:id,title,employer,country:source.country,region,sourcePage:url.href,closingAt:new Date(closing).toISOString(),publishedAt:new Date(issued).toISOString(),lastSeenAt:now,stream:"Unclassified"});
 }
 return {rows,rejected,format:contentType,complete:false};
}
