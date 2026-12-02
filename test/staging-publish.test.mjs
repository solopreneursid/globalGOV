import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { prepareRefreshCycle } from '../src/cycle.mjs';
import { SOURCE, snapshotRows } from '../src/domain.mjs';
import { publishPreview, validatePreviewPackage } from '../src/staging-publish.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const accountId='a'.repeat(32),commitSha='b'.repeat(40);
const snapshot=()=>({source:SOURCE,startedAt:'2026-12-01T12:00:00Z',observedAt:'2026-12-01T12:01:00Z',sourceVersion:'2026-11-30T00:00:00Z',...snapshotRows([{job_id:'1',posting_type:'External',business_title:'Analyst',agency:'CITY'}])});
async function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'globalgov-publish-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cycle=await prepareRefreshCycle({outputDir:join(root,'cycle'),bootstrap:true,collect:async()=>snapshot()});
  const packageDir=join(root,'worker');
  const built=spawnSync(process.execPath,[join(import.meta.dirname,'../scripts/build-preview-worker.mjs'),cycle.site,packageDir,'--text-assets'],{encoding:'utf8'});
  assert.equal(built.status,0,built.stderr);
  const candidate=await validatePreviewPackage(packageDir,cycle.checkpoint);
  return {root,cycle,packageDir,candidate};
}
function api(result){return new Response(JSON.stringify({success:true,result}),{headers:{'content-type':'application/json'}});}
function mockCloudflare(candidate,{failProbe=false,failPilot=false,failGuide=false,legacyWithoutGuide=false,partialGuide=false,concurrent=false,failPost=false,changedBeforeUpload=false}={}) {
  const oldAssets=structuredClone(candidate.assets); oldAssets['/app.mjs'].body='old application'; oldAssets['/app.mjs'].hash=digest('old application');
  if (legacyWithoutGuide || partialGuide) {
    for (const path of ['/life-guide.html','/life-guide.css','/life-guide.mjs','/life-data.mjs','/life-state.mjs']) delete oldAssets[path];
    if (partialGuide) oldAssets['/life-guide.html']=candidate.assets['/life-guide.html'];
  }
  const oldModules=[{name:'index.mjs',content_type:'application/javascript+module',content_base64:Buffer.from('old index').toString('base64')},{name:'preview-worker.mjs',content_type:'application/javascript+module',content_base64:Buffer.from('old worker').toString('base64')},{name:'preview-assets.mjs',content_type:'application/javascript+module',content_base64:Buffer.from(`export default ${JSON.stringify(oldAssets)};\n`).toString('base64')}];
  const old={id:'old-id',main_module:'index.mjs',compatibility_date:'2026-12-01',modules:oldModules};
  let latest={...old},posts=0,postBody; const probed=[];
  const fetcher=async (url,options={})=>{
    const u=new URL(url);
    if(u.hostname==='api.cloudflare.com') {
      assert.match(u.pathname,/\/workers\/workers\/hqventures-govexam-parity-preview\/previews\/rebuild-career-intelligence\/deployments/);
      if(options.method==='GET') {
        if(u.searchParams.has('include')) { if(changedBeforeUpload) latest={id:'another-id',annotations:{'workers/tag':'another'}}; return api(old); }
        return api(latest);
      }
      if(options.method==='POST') {
        posts++; const payload=JSON.parse(options.body); assert.deepEqual(payload.env,{});
        if(posts===1) { if(failPost) throw new Error('connection lost'); postBody=payload; latest={id:'new-id',annotations:payload.annotations}; return api({id:'new-id'}); }
        assert.deepEqual(payload.modules.map(m=>[m.name,digest(m.content_base64)]),oldModules.map(m=>[m.name,digest(m.content_base64)])); latest={id:'restored-id',annotations:payload.annotations}; return api({id:'restored-id'});
      }
    }
    if(u.hostname==='rebuild-career-intelligence-hqventures-govexam-parity-preview.solopreneursid-proy.workers.dev') {
      probed.push(u.pathname);
      if(failProbe&&latest.id!=='restored-id') {if(concurrent)latest={id:'another-id',annotations:{'workers/tag':'another'}};return new Response('unavailable',{status:503});}
      if(failPilot&&u.pathname==='/pilot-data.mjs'&&latest.id!=='restored-id') return new Response('incorrect pilot code');
      if(failGuide&&u.pathname==='/life-data.mjs'&&latest.id!=='restored-id') return new Response('incorrect guide code');
      const assets=latest.id==='restored-id'?oldAssets:candidate.assets;
      return assets[u.pathname] ? new Response(assets[u.pathname].body) : new Response('',{status:404});
    }
    throw new Error(`Unexpected host: ${u.hostname}`);
  };
  return {fetcher,posts:()=>posts,postBody:()=>postBody,probed};
}

test('publication validates a restored checkpoint and verifies the isolated hosted preview',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate);
  const result=await publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}});
  assert.equal(result.deploymentId,'new-id'); assert.equal(result.rowCount,1); assert.equal(mock.posts(),1);
  assert.equal(mock.postBody().annotations['workers/commit_sha'],commitSha);
  for(const path of ['/pilot.html','/pilot-app.mjs','/pilot-data.mjs','/life-guide.html','/life-guide.css','/life-guide.mjs','/life-data.mjs','/life-state.mjs']) assert.ok(mock.probed.includes(path));
});

test('a failed guide probe restores a previous deployment that predates the guide',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{failGuide:true,legacyWithoutGuide:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/previous preview was restored/);
  assert.equal(mock.posts(),2);
});

test('an incomplete existing guide prevents an unsafe publication',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{partialGuide:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/cannot be verified for rollback/);
  assert.equal(mock.posts(),0);
});

test('incorrect hosted pilot code triggers a verified rollback',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{failPilot:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/previous preview was restored/);
  assert.equal(mock.posts(),2);
});

test('a modified package cannot reach the preview API',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate);
  const path=join(packageDir,'preview-assets.mjs'); const original=readFileSync(path,'utf8');
  const modified=original.replace('Analyst','Modified'); assert.notEqual(modified,original); writeFileSync(path,modified);
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}));
  assert.equal(mock.posts(),0);
});

test('a failed hosted verification restores and checks the previous preview',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{failProbe:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/previous preview was restored/);
  assert.equal(mock.posts(),2);
});

test('an intervening preview update observed before rollback is not overwritten',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{failProbe:true,concurrent:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/no rollback was attempted/);
  assert.equal(mock.posts(),1);
});

test('an intervening preview update observed before upload stops publication',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{changedBeforeUpload:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/preview changed during preparation/);
  assert.equal(mock.posts(),0);
});

test('a failed upload does not retry or replace the previous deployment',async t=>{
  const {cycle,packageDir,candidate}=await fixture(t), mock=mockCloudflare(candidate,{failPost:true});
  await assert.rejects(publishPreview({packageDir,checkpointDir:cycle.checkpoint,accountId,token:'test-token',commitSha,fetcher:mock.fetcher,wait:async()=>{}}),/previous deployment was observed as current/);
  assert.equal(mock.posts(),1);
});
