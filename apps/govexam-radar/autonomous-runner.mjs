// Node entry point; runtime core is portable to standard Web APIs.
import {pathToFileURL} from "node:url";
import {runAutonomousSlot} from "./autonomous-runtime-core.mjs";
import {getScheduledSourcePolicy} from "./source-policy.mjs";
export * from "./autonomous-runtime-core.mjs";
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.env.GLOBALGOV_AUTONOMOUS_RUNNER!=="true")throw Error("autonomous_runner_not_enabled");
  const {createPostgresPoolFromEnv,createPostgresD1Database}=await import("./postgres-d1.mjs");
  const pool=await createPostgresPoolFromEnv(),db=createPostgresD1Database(pool);
  try{const result=await runAutonomousSlot({db,resolvePolicy:async(source,now)=>{const p=await getScheduledSourcePolicy(pool,source,now);return p?.commercialReuseApproved===true;}});console.log(JSON.stringify(result));if(result.state==="error")process.exitCode=1;}finally{await db.close();}
 }catch(e){console.error(JSON.stringify({state:"blocked",errorCode:String(e?.message||e).replace(/[^a-zA-Z0-9_]/g,"_").slice(0,100)}));process.exitCode=1;}
}
