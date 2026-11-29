// Owner-only offline recovery. No network, no key or SQL in reports.
import {randomBytes,createHash} from "node:crypto";
import {mkdir,lstat,readFile,writeFile,realpath} from "node:fs/promises";
import {resolve,join,dirname,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {encryptD1Export,verifyD1Backup,verifySqlExport} from "./d1-export-backup.mjs";
const MAX=64*1024*1024;
async function secureFile(path,max){
 const stat=await lstat(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.size>max)throw Error("private_regular_file_required");
 return readFile(path);
}
export async function recoverPair({directory,keyPath}){
 const folder=await realpath(resolve(directory)),keyFile=resolve(keyPath);
 const stat=await lstat(folder);
 if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error("private_backup_directory_required");
 if(keyFile===folder||keyFile.startsWith(folder+sep))throw Error("keep_key_outside_backup_directory");
 const keyDir=await realpath(dirname(keyFile));
 if(keyDir===folder||keyDir.startsWith(folder+sep))throw Error("keep_key_outside_backup_directory");
 const inputs=[["primary","globalgov-primary.sql"],["uk","globalgov-uk-new.sql"]];
 // Validate both original exports before creating any keys or encrypted files.
 const originals=[];
 for(const [profile,name] of inputs){
  const sql=await secureFile(join(folder,name),MAX);
  try{originals.push(await verifySqlExport(sql,profile));}finally{sql.fill(0);}
 }
 let key;
 try{
  const raw=await secureFile(keyFile,65);
  try{if(!/^[0-9a-f]{64}\n?$/.test(raw.toString("ascii")))throw Error("invalid_recovery_key");key=Buffer.from(raw.toString("ascii").trim(),"hex");}finally{raw.fill(0);}
 }catch(e){
  if(e.code!=="ENOENT")throw e;
  key=randomBytes(32);
  const encoded=Buffer.from(key.toString("hex")+"\n","ascii");
  try{await writeFile(keyFile,encoded,{mode:0o600,flag:"wx"});}catch(e){key.fill(0);throw e;}finally{encoded.fill(0);}
 }
 try{
  const receipts=[];
  for(let i=0;i<inputs.length;i++){
   const [profile,name]=inputs[i],output=join(folder,"globalgov-"+profile+".enc");
   try{await lstat(output);}catch(e){if(e.code!=="ENOENT")throw e;await encryptD1Export(join(folder,name),output,key,profile);}
   const restored=await verifyD1Backup(output,key,profile);
   if(restored.sqlSha256!==originals[i].sqlSha256)throw Error("recovery_source_mismatch");
   receipts.push({profile,integrity:restored.integrity,requiredTables:restored.requiredTables,notices:restored.counts.official_job_notices,sqlSha256:restored.sqlSha256,encryptedSha256:restored.encryptedSha256,bytes:restored.bytes});
  }
  const proof={schema:1,verifiedAt:new Date().toISOString(),recovery:"both encrypted exports independently restored",receipts};
  const proofPath=join(folder,"globalgov-recovery-"+Date.now()+".json");
  await writeFile(proofPath,JSON.stringify(proof,null,2)+"\n",{mode:0o600,flag:"wx"});
  return proof;
 }finally{key.fill(0);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [directory,keyPath,...extra]=process.argv.slice(2);
  if(!directory||!keyPath||extra.length)throw Error("usage: node d1-recovery-pair.mjs PRIVATE_BACKUP_DIR SEPARATE_PRIVATE_KEY_FILE");
  console.log(JSON.stringify(await recoverPair({directory,keyPath})));
 }catch(e){console.error(JSON.stringify({state:"blocked",errorCode:String(e?.code||e?.message||"recovery_failed").replace(/[^a-z0-9_]/gi,"_").slice(0,100)}));process.exitCode=1;}
}
