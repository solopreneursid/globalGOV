// Validate actual hosted freshness before skipping a scheduled refresh.
// Public read-only requests; no deployment credentials are forwarded.
const HOSTS=Object.freeze({preview:"https://zero-cost-preview.globalgov-static.pages.dev",production:"https://globalgov-static.pages.dev"});
export async function checkLiveHealth({mode,latestDeployment,now=Date.now(),fetcher=fetch}={}){
 const origin=HOSTS[mode];
 if(!origin||!Number.isSafeInteger(latestDeployment)||latestDeployment<=0||latestDeployment>now+60000)return {healthy:false,reason:"deployment_time_unconfirmed"};
 async function read(path,limit){
  const r=await fetcher(origin+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(r.status!==200)throw Error("http_"+r.status);
  const reader=r.body?.getReader();if(!reader)throw Error("missing_response");
  let total=0;const chunks=[];
  try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw Error("response_budget");}chunks.push(value);}}finally{reader.releaseLock();}
  return {headers:r.headers,text:new TextDecoder("utf8",{fatal:true}).decode(Buffer.concat(chunks))};
 }
 try{
  const {text}=await read("/index/manifest.json",1024*1024),m=JSON.parse(text);
  if(!Number.isSafeInteger(m.generatedAt)||!Number.isSafeInteger(m.validUntil)||m.generatedAt>now+60000||m.generatedAt>latestDeployment+60000||m.generatedAt<latestDeployment-10*60000||m.validUntil!==m.generatedAt+6*3600000||m.validUntil<=now||!Number.isSafeInteger(m.count)||m.count<=0||m.count>10000||!Array.isArray(m.globalShards)||m.globalShards.length<1||m.globalShards.length>40||m.globalShards.reduce((n,s)=>n+(Number.isSafeInteger(s.count)&&s.count>0&&s.count<=250?s.count:NaN),0)!==m.count)throw Error("manifest_mismatch");
  const home=await read("/",1024*1024);
  const robots=home.headers.get("x-robots-tag")||"";
  if((mode==="preview"&&!/noindex/i.test(robots))||(mode==="production"&&/noindex/i.test(robots))||home.headers.get("x-content-type-options")!=="nosniff"||!/(?:^|;)\s*frame-ancestors 'none'/.test(home.headers.get("content-security-policy")||"")||!home.text.includes('id="search"'))throw Error("homepage_policy_mismatch");
  const shard=m.globalShards[0];
  if(!/^\/index\/all-\d+\.json$/.test(shard.path))throw Error("invalid_shard_path");
  const payload=JSON.parse((await read(shard.path,1024*1024)).text);
  if(payload.generatedAt!==m.generatedAt||!Array.isArray(payload.rows)||payload.rows.length!==shard.count||!payload.rows.every(r=>/^[a-f0-9]{32}$/.test(r.id)&&Number.isSafeInteger(r.until)&&r.until<=m.validUntil))throw Error("shard_mismatch");
  return {healthy:true,generatedAt:m.generatedAt,validUntil:m.validUntil,count:m.count};
 }catch(e){return {healthy:false,reason:String(e?.message||"live_probe_failed").replace(/[^a-zA-Z0-9_]/g,"_").slice(0,80)};}
}
