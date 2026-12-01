// Public browser rendering only, no stealth, credentials, form submission,
// cross-origin navigation, service workers, hidden API probing, or bypass.
import {parseRobotsRules} from "./source-connectors.mjs";
import {countItalyLinks,countAustraliaLinks} from "./additional-country-probes.mjs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const TARGETS=Object.freeze({IT:"https://www.inpa.gov.it/bandi-e-avvisi/",AU:"https://www.apsjobs.gov.au/s/job-search"});
const AGENT="globalGOV",MAX_ROBOTS=500*1024,MAX_BYTES=12*1024*1024,MAX_REQUESTS=24;
async function bounded(r,max){if(Number(r.headers.get("content-length")||0)>max){await r.body?.cancel();throw Error("browser_byte_budget");}const reader=r.body?.getReader();if(!reader)return Buffer.alloc(0);let size=0;const parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error("browser_byte_budget");}parts.push(value);}}finally{reader.releaseLock();}return Buffer.concat(parts,size);}
export function browserRequestAllowed({target,url,method,kind,robots}={}){
 try{const u=new URL(url),s=new URL(target);if(u.origin!==s.origin||u.protocol!=="https:"||u.username||u.password||u.port||u.hash||method!=="GET"||!["document","script","stylesheet","xhr","fetch"].includes(kind))return false;
 if(kind==="document"&&u.href!==s.href)return false;
 return parseRobotsRules(robots,AGENT,u.pathname+u.search).allowed===true;}catch{return false;}
}
export async function renderOfficialPage({target,fetcher=fetch,chromium=null,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const url=Object.hasOwn(TARGETS,target)?TARGETS[target]:null;if(!url)throw Error("browser_target_unknown");const u=new URL(url);
 const robotsResponse=await fetcher(new URL("/robots.txt",u.origin),{redirect:"manual",signal:AbortSignal.timeout(12000),headers:{"User-Agent":AGENT,Accept:"text/plain"}});
 let robots="";if(robotsResponse.status===404)await robotsResponse.body?.cancel();else{if(robotsResponse.status!==200||!/^text\/plain\b/i.test(robotsResponse.headers.get("content-type")||"")){await robotsResponse.body?.cancel();throw Error("browser_robots_unconfirmed");}robots=new TextDecoder("utf-8",{fatal:true}).decode(await bounded(robotsResponse,MAX_ROBOTS));}
 if(!browserRequestAllowed({target:url,url,method:"GET",kind:"document",robots}))throw Error("browser_robots_disallow");
 const driver=chromium??(await import("playwright")).chromium,browser=await driver.launch({headless:true});let context,requests=0,bytes=0,denied=0,postDenied=0,last=Date.now(),queue=Promise.resolve(),fatal=null;
 try{context=await browser.newContext({userAgent:AGENT,serviceWorkers:"block",acceptDownloads:false,permissions:[]});
  await context.route("**/*",async route=>{
   const request=route.request(),method=request.method(),kind=request.resourceType(),raw=request.url();
   if(!browserRequestAllowed({target:url,url:raw,method,kind,robots})){denied++;if(method!=="GET")postDenied++;await route.abort();return;}
   // Serialize all outbound requests and use explicit byte and count bounds.
   const prev=queue;let release;queue=new Promise(r=>release=r);await prev;
   try{
    if(fatal||requests>=MAX_REQUESTS||bytes>=MAX_BYTES){fatal="browser_resource_budget";await route.abort();return;}
    const dest=new URL(raw),decision=parseRobotsRules(robots,AGENT,dest.pathname+dest.search);const wait=Math.max(5000,decision.delayMs||0)-(Date.now()-last);if(wait>0)await sleep(wait);last=Date.now();requests++;
    const response=await fetcher(dest,{method:"GET",redirect:"manual",signal:AbortSignal.timeout(12000),headers:{"User-Agent":AGENT,Accept:request.headers()["accept"]||"*/*"}});
    if(response.status!==200){await response.body?.cancel();if(kind==="document"||response.status===403||response.status===429)fatal="browser_http_"+response.status;await route.abort();return;}
    const body=await bounded(response,Math.min(4*1024*1024,MAX_BYTES-bytes));bytes+=body.length;
    const headers={};for(const k of ["content-type","content-security-policy","x-content-type-options"])if(response.headers.has(k))headers[k]=response.headers.get(k);
    await route.fulfill({status:200,headers,body});
   }catch(e){fatal=String(e.message).slice(0,80);await route.abort().catch(()=>{});}finally{release();}
  });
  const page=await context.newPage();await page.goto(url,{waitUntil:"domcontentloaded",timeout:150000});await page.waitForTimeout(5000);
  if(fatal)throw Error(fatal);if(page.url()!==url)throw Error("browser_navigation_changed");
  const html=await page.content();if(Buffer.byteLength(html)>2*1024*1024)throw Error("browser_dom_budget");
  const candidates=target==="IT"?countItalyLinks(html):countAustraliaLinks(html);
  return {target,candidates,requests,bytes,denied,postDenied,sha256:createHash("sha256").update(html).digest("hex"),publicationAuthorized:false};
 }finally{if(context)await context.close().catch(()=>{});await browser.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const r=await renderOfficialPage({target:process.argv[2]});console.log(JSON.stringify(r));if(!r.candidates)process.exitCode=1;}catch(e){console.log(JSON.stringify({target:process.argv[2],state:"blocked",errorCode:String(e.message).slice(0,120),publicationAuthorized:false}));process.exitCode=1;}}
