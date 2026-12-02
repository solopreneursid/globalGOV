import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { COUNTRIES, TOPICS, allSources, makePlan, reviewStatus, stepsForSource } from '../web/life-data.mjs';
import { emptyState, parseState, encodeState } from '../web/life-state.mjs';
import { checkLifeSource } from '../src/life-source-monitor.mjs';

const officialHosts = new Set(['www.usa.gov','www.healthcare.gov','edd.ca.gov','www.mass.gov','www.nj.gov','www.ny.gov','floridajobs.org','ides.illinois.gov','apps.twc.texas.gov','www.canada.ca','www.alberta.ca','news.gov.bc.ca','www.ontario.ca','www.quebec.ca','ncs.gov.in','www.pib.gov.in','www.myscheme.gov.in','yuvaudyogasethu.karnataka.gov.in','www.mahaswayam.gov.in','employmentexchange.tn.gov.in','www.servicesaustralia.gov.au','www.service.nsw.gov.au','www.vic.gov.au','www.gov.uk','www.nidirect.gov.uk','www.mygov.scot','workingwales.gov.wales','www.gov.br','www.francetravail.fr','www.arbeitsagentur.de','www.12333.gov.cn','www.bpjsketenagakerjaan.go.id','www.hellowork.mhlw.go.jp','jsite.mhlw.go.jp','empleo.gob.mx','www.trabajo.cdmx.gob.mx','labour.gov.ng','jobs.gov.pk','www.gov.za']);

test('curated starting points have unique identities, official HTTPS hosts and valid regional scopes',()=>{
  assert.equal(COUNTRIES.length,15);
  assert.equal(new Set(COUNTRIES.map(country=>country.id)).size,COUNTRIES.length);
  const all=allSources(); assert.equal(new Set(all.map(source=>source.id)).size,all.length);
  for(const country of COUNTRIES) {
    assert.equal(new Set(country.regions.map(region=>region.id)).size,country.regions.length);
    for(const source of [...country.sources,...country.regions.flatMap(region=>region.sources)]) {
      const url=new URL(source.url);
      assert.equal(url.protocol,'https:'); assert.equal(url.username,''); assert.equal(url.password,'');
      assert.ok(officialHosts.has(url.hostname),`${url.hostname} must be explicitly reviewed`);
      assert.ok(Object.hasOwn(TOPICS,source.topic));
      assert.ok(['opened','index-only'].includes(source.retrieval));
      assert.equal(stepsForSource(source).length,2);
      assert.equal(reviewStatus(source.reviewedOn,new Date('2026-12-02T12:00:00Z')),'reviewed');
      for(const id of source.regions ?? []) assert.ok(country.regions.some(region=>region.id===id));
    }
  }
});

test('source register matches the links, jurisdictions and retrieval status shown in the guide',()=>{
  const content=readFileSync(new URL('../docs/LIFE-GUIDE-SOURCES.md',import.meta.url),'utf8');
  const pattern=/^\| (.*?) \| (.*?) \| \[([^\]]+)\]\((https:\/\/.*?)\) \| (.*?) \| (.*?) \| (.*?) \|$/gm;
  const rows=[...content.matchAll(pattern)];
  assert.equal(rows.length,allSources().length);
  assert.equal(new Set(rows.map(row=>row[3])).size,rows.length);
  const registry=new Map(rows.map(row=>[row[3],row.slice(1)]));
  for(const country of COUNTRIES) {
    const scoped=country.sources.map(item=>[item,item.regions ? item.regions.map(id=>country.regions.find(region=>region.id===id).name).join(', ') : 'National']);
    const regional=country.regions.flatMap(region=>region.sources.map(item=>[item,region.name]));
    for(const [item,scope] of [...scoped,...regional]) {
      assert.deepEqual(registry.get(item.id),[country.name,scope,item.id,item.url,item.agency,item.language,item.retrieval],`source register mismatch: ${item.id}`);
    }
  }
});

test('plans combine national and chosen regional sources without leaking another region',()=>{
  const nj=makePlan('us','nj');
  assert.ok(nj.national.some(source=>source.id==='us-ui'));
  assert.ok(nj.regional.some(source=>source.id==='us-nj-help'));
  assert.ok(!nj.regional.some(source=>source.id==='us-ny-ui'));
  assert.deepEqual(makePlan('us','other').regional,[]);
  assert.ok(makePlan('us','other').national.some(source=>source.id==='us-ui'));
  assert.ok(makePlan('ca','on',['work']).regional.every(source=>source.topic==='work'));
  assert.equal(makePlan('unknown','nj').country,null);
});

test('UK links scoped to Great Britain never appear as Northern Ireland-wide guidance',()=>{
  assert.ok(!makePlan('gb','ni').national.some(source=>source.id==='gb-redundancy'));
  assert.ok(makePlan('gb','ni').regional.some(source=>source.id==='gb-ni-support'));
  assert.ok(makePlan('gb','wales').national.some(source=>source.id==='gb-redundancy'));
  assert.equal(makePlan('gb','').national.length,0);
});

test('saved state is strictly bounded and does not silently rewrite unknown data',()=>{
  assert.deepEqual(parseState(null),emptyState());
  const saved={version:2,country:'us',region:'nj',topics:['income'],checked:['us-nj-ui:0']};
  assert.deepEqual(parseState(encodeState(saved)),saved);
  for(const invalid of ['{','{"version":1}','{"version":2,"country":"us","region":"on","topics":[],"checked":[]}',JSON.stringify({...saved,topics:['income','income']}),JSON.stringify({...saved,notes:'secret'}),'x'.repeat(20001)]) assert.throws(()=>parseState(invalid));
  assert.doesNotThrow(()=>encodeState({...saved,region:'other'}));
});

test('source review dates show unknown or overdue rather than claiming freshness',()=>{
  assert.equal(reviewStatus('2026-12-02',new Date('2026-12-03T00:00:00Z')),'reviewed');
  assert.equal(reviewStatus('2026-12-02',new Date('2027-03-01T00:00:00Z')),'review-due');
  assert.equal(reviewStatus('2026-02-30',new Date('2026-12-03T00:00:00Z')),'unknown');
  assert.equal(reviewStatus('2027-01-01',new Date('2026-12-03T00:00:00Z')),'unknown');
});

test('source monitoring requires source-specific review and never changes its baseline',async()=>{
  let calls=0, requestOptions;
  const fetcher=async (url,options)=>{calls++;requestOptions=options;return new Response('official page',{headers:{'content-type':'text/html; charset=utf-8'}})};
  await assert.rejects(checkLifeSource({sourceId:'us-ui',fetcher}),/access and terms/); assert.equal(calls,0);
  const first=await checkLifeSource({sourceId:'us-ui',fetcher,policyApproved:true,now:()=>new Date('2026-12-02T12:00:00Z')});
  assert.equal(first.status,'baseline-needed'); assert.equal(first.sha256,createHash('sha256').update('official page').digest('hex'));
  assert.equal(requestOptions.redirect,'error'); assert.equal(requestOptions.credentials,'omit');
  const frozen=Object.freeze({...first});
  assert.equal((await checkLifeSource({sourceId:'us-ui',baseline:frozen,fetcher,policyApproved:true})).status,'unchanged');
  const changed=await checkLifeSource({sourceId:'us-ui',baseline:frozen,policyApproved:true,fetcher:async()=>new Response('new page',{headers:{'content-type':'text/html'}})});
  assert.equal(changed.status,'changed'); assert.equal(frozen.sha256,first.sha256);
  await assert.rejects(checkLifeSource({sourceId:'ca-ei',baseline:frozen,fetcher,policyApproved:true}),/baseline/);
  await assert.rejects(checkLifeSource({sourceId:'mx-work',baseline:{...first,sourceId:'mx-work',url:'https://www.gob.mx/stps/es/acciones-y-programas/servicio-nacional-de-empleo-99031'},fetcher,policyApproved:true}),/baseline/);
});

test('source monitor fails closed on errors, unsupported content and oversized pages',async()=>{
  const run=fetcher=>checkLifeSource({sourceId:'us-ui',policyApproved:true,fetcher});
  await assert.rejects(run(async()=>new Response('',{status:503})),/HTTP 503/);
  await assert.rejects(run(async()=>new Response('x',{headers:{'content-type':'application/json'}})),/content type/);
  await assert.rejects(run(async()=>new Response('x',{headers:{'content-type':'text/html','content-length':String(2*1024*1024+1)}})),/size limit/);
  await assert.rejects(run(async()=>new Response('x'.repeat(2*1024*1024+1),{headers:{'content-type':'text/html'}})),/size limit/);
  await assert.rejects(run(async()=>{throw new Error('network unavailable')}),/network unavailable/);
});
