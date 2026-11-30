// Runs only on an owner-controlled computer. Never emits credentials, signed URLs,
// source SQL, or API error bodies. No D1 writes; full exports temporarily block queries.
import {createHash} from "node:crypto";
import {mkdir,lstat,open,writeFile,unlink,rename,realpath} from "node:fs/promises";
import {join,dirname,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const ACCOUNT="69234e51e08d8013980a7ff869746609",API="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT+"/d1/database/";
export const DATABASES=Object.freeze({primary:Object.freeze({name:"hqventures-govradar-community",id:"b1f499a6-283b-47e8-8cd7-ef2b5f7245bc"}),uk:Object.freeze({name:"govradar-uk-candidate-preview",id:"c5e0b548-528c-4698-a172-a527abf68e27"})});
const MAX=64*1024*1024;
function tokenOK(token){return typeof token==="string"&&token.length>=20&&token.length<=512&&/^[A-Za-z0-9_-]+$/.test(token);}
async function api({fetcher,url,token,body}){
 const response=await fetcher(url,{method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+token,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!response.ok){await response.body?.cancel();throw Error("cloudflare_api_http_"+response.status);}
 const reader=response.body?.getReader();if(!reader)throw Error("cloudflare_api_empty");let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024*1024){await reader.cancel();throw Error("cloudflare_api_budget");}chunks.push(value);}}finally{reader.releaseLock();}
 let data;try{data=JSON.parse(Buffer.concat(chunks,size));}catch{throw Error("cloudflare_api_json");}
 if(data.success!==true||!data.result)throw Error("cloudflare_api_rejected");return data.result;
}
export async function verifyDatabaseIdentity({profile,token,fetcher=fetch}={}){
 const db=Object.hasOwn(DATABASES,profile)?DATABASES[profile]:null;if(!db||!tokenOK(token))throw Error("export_configuration");
 const r=await api({fetcher,token,url:API+db.id});
 if(r.uuid!==db.id||r.name!==db.name)throw Error("export_database_identity");
 return db;
}
export function validateSignedDownload(raw){
 let url;try{url=new URL(raw);}catch{throw Error("export_download_url_invalid");}
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash||!url.hostname.endsWith(".r2.cloudflarestorage.com")||!url.search)throw Error("export_download_host_unconfirmed");
 return url;
}
export async function acquireDatabaseExport({profile,token,output,confirmed=false,fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),clock=Date.now,maxPolls=60}={}){
 if(confirmed!==true||!Number.isSafeInteger(maxPolls)||maxPolls<1||maxPolls>60)throw Error("export_quiet_window_confirmation_required");
 const db=await verifyDatabaseIdentity({profile,token,fetcher}),directory=await lstat(dirname(output));
 if(!directory.isDirectory()||directory.isSymbolicLink()||(directory.mode&0o077)!==0)throw Error("export_private_directory_required");
 // Never overwrite an existing file. The partial file is exclusive, mode 0600.
 const part=output+".partial";let file=null,created=false,completed=false;
 try{
  const existing=await lstat(output).catch(e=>{if(e.code==="ENOENT")return null;throw e;});if(existing)throw Error("export_output_exists");
  file=await open(part,"wx",0o600);created=true;
  const startedAt=new Date(clock()).toISOString();let bookmark=null,complete=null;
  for(let i=0;i<maxPolls;i++){
   const result=await api({fetcher,token,url:API+db.id+"/export",body:{output_format:"polling",dump_options:{compatibility:"sqlite3_cli_only"},...(bookmark?{current_bookmark:bookmark}:{})}});
   if(typeof result.at_bookmark!=="string"||!result.at_bookmark||result.at_bookmark.length>1024||bookmark&&result.at_bookmark!==bookmark)throw Error("export_bookmark_unconfirmed");
   bookmark=result.at_bookmark;
   if(result.status==="complete"){complete=result;break;}
   if(result.status!=="active")throw Error("export_task_failed");
   if(i+1<maxPolls)await sleep(1000);
  }
  if(!complete)throw Error("export_poll_budget");
  const url=validateSignedDownload(complete.result?.signed_url);
  // Signed URL is itself the credential: never forward API authorization.
  const response=await fetcher(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(120000),headers:{Accept:"application/octet-stream,application/sql,text/plain"}});
  if(!response.ok){await response.body?.cancel();throw Error("export_download_http_"+response.status);}
  if(Number(response.headers.get("content-length")||0)>MAX){await response.body?.cancel();throw Error("export_byte_budget");}
  const reader=response.body?.getReader();if(!reader)throw Error("export_download_empty");
  const digest=createHash("sha256");let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error("export_byte_budget");}digest.update(value);let offset=0;while(offset<value.byteLength){const w=await file.write(value,offset,value.byteLength-offset,null);if(w.bytesWritten<=0)throw Error("export_file_write");offset+=w.bytesWritten;}}}finally{reader.releaseLock();}
  if(size<16)throw Error("export_download_empty");
  await file.sync();await file.close();file=null;
  // link() rather than rename() prevents accidental overwrite at publication.
  const {link}=await import("node:fs/promises");await link(part,output);completed=true;await unlink(part);
  return {profile,databaseId:db.id,databaseName:db.name,startedAt,downloadedAt:new Date(clock()).toISOString(),bytes:size,sha256:digest.digest("hex"),format:"sqlite3_cli_only",provenance:"cloudflare_api_identity_verified"};
 }finally{if(file)await file.close().catch(()=>{});if(created&&!completed)await unlink(part).catch(()=>{});}
}
async function main(){
 const [confirmation,directory,...extra]=process.argv.slice(2);
 if(confirmation!=="--confirm-quiet-window"||!directory||extra.length||process.env.CI||process.env.GITHUB_ACTIONS)throw Error("local_export_explicit_confirmation_required");
 const token=process.env.CLOUDFLARE_D1_EXPORT_TOKEN;if(!tokenOK(token))throw Error("private_d1_export_token_required");
 const requested=resolve(directory),parent=await realpath(dirname(requested)),dir=join(parent,requested.split("/").at(-1));
 const repo=await realpath(fileURLToPath(new URL("../../",import.meta.url)));
 if(dir===repo||dir.startsWith(repo+"/"))throw Error("export_outside_repository_required");
 const p=await lstat(parent);if(!p.isDirectory()||p.isSymbolicLink()||(p.mode&0o077)!==0)throw Error("export_private_parent_required");
 // Preflight BOTH databases before initiating either blocking export.
 for(const profile of Object.keys(DATABASES))await verifyDatabaseIdentity({profile,token});
 await mkdir(dir,{mode:0o700});const entries=[];
 for(const profile of Object.keys(DATABASES)){entries.push(await acquireDatabaseExport({profile,token,output:join(dir,profile+".sql"),confirmed:true}));}
 await writeFile(join(dir,"acquisition.json"),JSON.stringify({state:"acquired",entries},null,2)+"\n",{mode:0o600,flag:"wx"});
 console.log(JSON.stringify({state:"acquired",databases:entries.length,bytes:entries.reduce((s,e)=>s+e.bytes,0)}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{const code=String(e.message);console.error(/^(?:export_|cloudflare_api_|local_export_|private_d1_)[a-z0-9_]+$/.test(code)?code:"export_failed");process.exitCode=1;});
