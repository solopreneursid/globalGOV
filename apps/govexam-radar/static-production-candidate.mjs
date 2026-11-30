// Pure release-candidate validation. Does not deploy or authorize publication.
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
export const PRODUCTION_ORIGIN="https://globalgov-static.pages.dev";
export async function verifyProductionCandidate(root){
 const manifest=JSON.parse(await readFile(join(root,"manifest.json"),"utf8"));
 assert.equal(manifest.indexable,true);assert.ok(manifest.jobs>0&&manifest.jobs<=10000);
 assert.ok(manifest.sources.every(s=>["uk-dfe-teaching-vacancies","india-isro-opportunities","us-nyc-dcas-open-jobs"].includes(s)));
 assert.ok(manifest.validUntil>Date.now(),"candidate expired");
 const base=join(root,"public"),assets=new Map();
 async function walk(dir,prefix=""){
  for(const entry of await readdir(dir,{withFileTypes:true})){
   const name=prefix+entry.name;
   assert.match(name,/^[a-zA-Z0-9_./-]+$/);assert.ok(!name.split("/").includes(".."));
   if(entry.isDirectory())await walk(join(dir,entry.name),name+"/");
   else {assert.ok(entry.isFile(),"non-regular asset");assets.set(name,await readFile(join(dir,entry.name)));}
  }
 }
 await walk(base);const hash=b=>createHash("sha256").update(b).digest("hex");
 const digest=hash([...assets].sort(([a],[b])=>a.localeCompare(b)).map(([name,bytes])=>name+":"+hash(bytes)).join("\n"));
 assert.equal(digest,manifest.digest);assert.equal(assets.size,manifest.files);
 assert.equal([...assets.values()].reduce((n,b)=>n+b.length,0),manifest.bytes);
 const str=name=>{assert.ok(assets.has(name),name);return assets.get(name).toString("utf8");};
 assert.match(str("index.html"),/content="index,follow"/);
 assert.ok(str("index.html").includes('rel="canonical" href="'+PRODUCTION_ORIGIN+'/"'));
 assert.equal(str("robots.txt"),"User-agent: *\nAllow: /\nSitemap: "+PRODUCTION_ORIGIN+"/sitemap.xml\n");
 assert.deepEqual([...str("sitemap.xml").matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1]),[PRODUCTION_ORIGIN+"/"]);
 assert.match(str("_headers"),/\/job\/\*\n  X-Robots-Tag: noindex, nofollow/);
 let jobs=0;
 for(const [name,bytes] of assets){
  assert.ok(!/(?:^|\/)(?:_worker\.js|functions|\.env|node_modules)(?:\/|$)/.test(name),"non-static or sensitive asset");
  if(name.startsWith("job/")&&name.endsWith("/index.html"))jobs++;
  if(name.endsWith(".html")&&name!=="index.html")assert.match(bytes.toString("utf8"),/content="noindex,nofollow"/,name);
 }
 assert.equal(jobs,manifest.jobs);
 return {releaseCandidate:true,publicationAuthorized:false,origin:PRODUCTION_ORIGIN,indexingScope:"homepage-only",jobs,digest,files:assets.size,bytes:manifest.bytes};
}
