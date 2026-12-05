import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, lstatSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { restoreCheckpoint } from './checkpoint.mjs';

const WORKER = 'hqventures-govexam-parity-preview';
const PREVIEW = 'rebuild-career-intelligence';
const ORIGIN = 'https://rebuild-career-intelligence-hqventures-govexam-parity-preview.solopreneursid-proy.workers.dev';
const FILES = ['index.mjs', 'preview-worker.mjs', 'preview-assets.mjs'];
const GUIDE_ASSETS = ['/life-guide.html','/life-guide.css','/life-guide.mjs','/life-data.mjs','/life-state.mjs'];
const BOARD_ASSETS = ['/country-jobs.mjs','/nyc.html'];
const ROOT_ASSETS = ['/index.html','/style.css','/app.mjs','/dates.mjs','/intelligence.mjs','/backup.mjs','/pilot.html','/pilot.css','/pilot-app.mjs','/pilot-data.mjs','/catalogue.json',...GUIDE_ASSETS,...BOARD_ASSETS];
const LEGACY_PROBE_ASSETS = ['/index.html','/app.mjs','/catalogue.json','/pilot.html','/pilot-app.mjs','/pilot-data.mjs'];
const MAX_MODULE_BYTES = 16 * 1024 * 1024;
const MAX_COMPRESSED_BYTES = 2800 * 1024;
const MAX_API_BYTES = 40 * 1024 * 1024;
const hash = data => createHash('sha256').update(data).digest('hex');
const TYPES = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8'};

function file(path, max = MAX_MODULE_BYTES) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > max) throw new Error('Preview package contains a missing, invalid or oversized file.');
  return readFileSync(path);
}

export async function validatePreviewPackage(packageDir, checkpointDir) {
  if (!packageDir || !checkpointDir) throw new Error('A preview package and verified checkpoint are required.');
  const root = resolve(packageDir);
  const bytes = Object.fromEntries(FILES.map(name => [name, file(join(root, name))]));
  if (gzipSync(Buffer.concat(FILES.map(name => bytes[name]))).length > MAX_COMPRESSED_BYTES) throw new Error('Preview package exceeds the compressed deployment budget.');
  const source = bytes['preview-assets.mjs'].toString('utf8').trimEnd(), prefix='export default ';
  if (!source.startsWith(prefix) || !source.endsWith(';')) throw new Error('Invalid preview asset module.');
  let assets;
  try { assets=JSON.parse(source.slice(prefix.length,-1)); } catch { throw new Error('Invalid preview asset module.'); }
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) throw new Error('Invalid preview asset map.');
  for (const name of ROOT_ASSETS) if (!Object.hasOwn(assets,name)) throw new Error('Preview is missing a required asset.');
  for (const [name,asset] of Object.entries(assets)) {
    if (!ROOT_ASSETS.includes(name) && !/^\/details\/[a-f0-9]{64}\.json$/.test(name)) throw new Error('Preview contains an unsupported asset.');
    const extension=name.slice(name.lastIndexOf('.'));
    if (!asset || typeof asset.body !== 'string' || asset.type!==TYPES[extension] || hash(asset.body)!==asset.hash) throw new Error('Preview asset failed its content hash or type check.');
    if (name.startsWith('/details/') && asset.hash!==name.slice(9,-5)) throw new Error('Preview detail does not match its path.');
  }
  let catalogue;
  try { catalogue=JSON.parse(assets['/catalogue.json'].body); } catch { throw new Error('Invalid preview catalogue.'); }
  if (catalogue?.schemaVersion!==2 || !Array.isArray(catalogue.sources) || catalogue.sources.length!==1 || catalogue.sources[0].id!=='nyc-jobs' ||
      !Array.isArray(catalogue.opportunities) || catalogue.opportunities.length<1 || catalogue.opportunities.length>15000 ||
      catalogue.sources[0].rowCount!==catalogue.opportunities.length) throw new Error('Invalid preview source or record count.');
  const ids=new Set(), paths=new Set();
  for (const record of catalogue.opportunities) {
    const path=`/${record?.detailPath || ''}`, asset=assets[path];
    if (typeof record?.id!=='string' || ids.has(record.id) || paths.has(path) || record.sourceId!=='nyc-jobs' || !asset) throw new Error('Invalid preview identity or detail.');
    const detail=JSON.parse(asset.body);
    if (detail.id!==record.id || detail.contentHash!==record.contentHash) throw new Error('Preview detail does not match the catalogue.');
    ids.add(record.id); paths.add(path);
  }
  if (Object.keys(assets).length!==ROOT_ASSETS.length+paths.size) throw new Error('Preview contains unreferenced detail assets.');
  const temp=mkdtempSync(join(tmpdir(),'globalgov-publisher-check-'));
  try {
    const restored=await restoreCheckpoint({stateDir:temp,checkpointDir});
    const recovered=JSON.parse(readFileSync(join(restored.site,'catalogue.json'),'utf8'));
    if (JSON.stringify({...recovered,generatedAt:null})!==JSON.stringify({...catalogue,generatedAt:null})) throw new Error('Preview does not match the restored checkpoint.');
  } finally { rmSync(temp,{recursive:true,force:true}); }
  return { catalogue, assets, modules:FILES.map(name=>({name,content_type:'application/javascript+module',content_base64:bytes[name].toString('base64')})) };
}

async function body(response, limit) {
  if (!response.body) throw new Error('Remote response had no body.');
  const chunks=[]; let length=0;
  for await (const chunk of response.body) { length+=chunk.length; if(length>limit) throw new Error('Remote response exceeds the size limit.'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
function validModules(modules) {
  return Array.isArray(modules) && modules.length===FILES.length && FILES.every(name=>modules.some(m=>m.name===name && typeof m.content_base64==='string' && m.content_type==='application/javascript+module'));
}

function probePaths(assets, catalogue) {
  const guideCount = GUIDE_ASSETS.filter(path => Object.hasOwn(assets, path)).length;
  if (guideCount !== 0 && guideCount !== GUIDE_ASSETS.length) throw new Error('Existing guide assets are incomplete.');
  return [...LEGACY_PROBE_ASSETS, ...BOARD_ASSETS.filter(path => Object.hasOwn(assets,path)), ...(guideCount ? GUIDE_ASSETS : []), `/${catalogue.opportunities[0].detailPath}`];
}

export async function publishPreview({ packageDir, checkpointDir, accountId, token, commitSha, fetcher=fetch, wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)) } = {}) {
  if (!/^[a-f0-9]{32}$/.test(accountId || '') || typeof token!=='string' || !token || !/^[a-f0-9]{40}$/.test(commitSha || '')) throw new Error('Staging account, scoped token and full source commit are required.');
  const candidate=await validatePreviewPackage(packageDir,checkpointDir);
  const endpoint=`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/workers/${WORKER}/previews/${PREVIEW}/deployments`;
  async function api(method,path,payload) {
    const response=await fetcher(`${endpoint}${path}`,{method,headers:{authorization:`Bearer ${token}`,accept:'application/json',...(payload?{'content-type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{}),redirect:'error',signal:AbortSignal.timeout(60000)});
    if (!response.ok) throw new Error(`Cloudflare preview API returned HTTP ${response.status}.`);
    let parsed; try { parsed=JSON.parse((await body(response,MAX_API_BYTES)).toString('utf8')); } catch { throw new Error('Cloudflare preview API returned an invalid response.'); }
    if (!parsed.success || !parsed.result) throw new Error('Cloudflare preview API did not confirm the operation.');
    return parsed.result;
  }
  async function probe(assets,catalogue) {
    for (const path of probePaths(assets,catalogue)) {
      const response=await fetcher(`${ORIGIN}${path}`,{method:'GET',headers:{'cache-control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(30000)});
      if (!response.ok || hash(await body(response,MAX_MODULE_BYTES))!==assets[path]?.hash) throw new Error(`Hosted preview verification failed for ${path}.`);
    }
  }
  async function probeWithRetry(assets,catalogue) {
    for(let attempt=0;;attempt++) {
      try { await probe(assets,catalogue); return; }
      catch(error) { if(attempt===2) throw error; await wait(1000 * 2 ** attempt); }
    }
  }
  const old=await api('GET','/latest?include=modules');
  if (!old.id || old.main_module!=='index.mjs' || !validModules(old.modules) || !/^\d{4}-\d{2}-\d{2}$/.test(old.compatibility_date || '')) throw new Error('Existing preview cannot be recovered safely.');
  let oldAssets,oldCatalogue;
  try {
    const source=Buffer.from(old.modules.find(m=>m.name==='preview-assets.mjs').content_base64,'base64').toString('utf8').trimEnd(),prefix='export default ';
    if(!source.startsWith(prefix)||!source.endsWith(';')) throw new Error('Invalid asset module');
    oldAssets=JSON.parse(source.slice(prefix.length,-1));
    oldCatalogue=JSON.parse(oldAssets['/catalogue.json'].body);
    if(!Array.isArray(oldCatalogue.opportunities)||!oldCatalogue.opportunities.length) throw new Error('Empty catalogue');
    for(const path of probePaths(oldAssets,oldCatalogue)) {
      if(typeof oldAssets[path]?.body!=='string'||hash(oldAssets[path].body)!==oldAssets[path].hash) throw new Error('Invalid rollback asset');
    }
  } catch { throw new Error('Existing preview assets cannot be verified for rollback.'); }
  const tag=`globalgov-${randomUUID()}`;
  const config={main_module:'index.mjs',compatibility_date:old.compatibility_date,env:{},modules:candidate.modules,
    annotations:{'workers/commit_sha':commitSha,'workers/tag':tag,'workers/message':'Validated globalGOV staging refresh'}};
  const beforeUpload=await api('GET','/latest');
  if (beforeUpload.id!==old.id) throw new Error('The staging preview changed during preparation; publication was stopped.');
  let attempted=false;
  try {
    attempted=true;
    const deployed=await api('POST','',config);
    if (!deployed.id) throw new Error('Preview deployment identity is unavailable.');
    await probeWithRetry(candidate.assets,candidate.catalogue);
    return {deploymentId:deployed.id,previousDeploymentId:old.id,sourceVersion:candidate.catalogue.sources[0].sourceVersion,observedAt:candidate.catalogue.sources[0].observedAt,rowCount:candidate.catalogue.opportunities.length,previewUrl:ORIGIN};
  } catch (error) {
    if (!attempted) throw error;
    try {
      const latest=await api('GET','/latest');
      if (latest.id===old.id) throw new Error(`Deployment failed; the previous deployment was observed as current, but publication was not confirmed. ${error.message}`);
      if (latest.annotations?.['workers/tag']!==tag) throw new Error(`Deployment outcome is uncertain or another update intervened; no rollback was attempted. ${error.message}`);
      const restored=await api('POST','',{main_module:'index.mjs',compatibility_date:old.compatibility_date,env:{},modules:old.modules.map(({name,content_type,content_base64})=>({name,content_type,content_base64})),
        annotations:{'workers/message':'Restore previous globalGOV staging preview after failed verification'}});
      const checked=await api('GET','/latest');
      if(!restored.id || checked.id!==restored.id) throw new Error('Rollback deployment was not confirmed.');
      await probeWithRetry(oldAssets,oldCatalogue);
      throw new Error(`Deployment failed verification; the previous preview was restored. ${error.message}`);
    } catch (rollbackError) {
      if (/previous deployment was observed as current|previous preview was restored|no rollback was attempted/.test(rollbackError.message)) throw rollbackError;
      throw new Error(`Deployment failed and automatic rollback could not be confirmed. ${error.message}`);
    }
  }
}
