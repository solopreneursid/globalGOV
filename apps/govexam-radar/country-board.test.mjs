import test from 'node:test';
import assert from 'node:assert/strict';
import {countryBoard} from './country-board.mjs';
import preview from './country-board-preview.mjs';

const source = {id:'uk-dfe-teaching-vacancies',country:'United Kingdom',commercialReuseApprovedForCurrentFields:true};
const row = {sourceId:source.id,title:'Teacher & lead',employer:'School',region:'London',country:source.country,closingAt:new Date(Date.now()+86400000).toISOString(),lastSeenAt:Date.now(),sourceUrl:'https://teaching-vacancies.service.gov.uk/jobs/teacher'};

test('filtered initial HTML contains approved current official notices and preserves pagination', async()=>{
  const request = new Request('https://board.test/jobs?country=United+Kingdom&region=London&q=teacher');
  const res = await countryBoard(request,{},null,async(db,params,scope,pub,options)=>{
    assert.equal(scope,'approved_staging');
    assert.equal(options.latestUkPage,true);
    assert.equal(params.get('region'),'London');
    return Response.json({sources:[source],notices:[row,{...row,title:'Bad host',sourceUrl:'https://bad.invalid/jobs/x'},{...row,title:'Past',closingAt:'2001-01-01'}],total:31});
  });
  const html = await res.text();
  assert.match(html,/Teacher &amp; lead/);
  assert.match(html,/United\+Kingdom&amp;region=London&amp;q=teacher&amp;page=2/);
  assert.doesNotMatch(html,/Bad host|>Past</);
});
test('outage retains a scoped official directory and an error status',async()=>{
  const res = await countryBoard(new Request('https://board.test/?country=Canada'),null,null);
  assert.equal(res.status,503);
  const html=await res.text();
  assert.match(html,/Government of Canada Jobs/);
  assert.doesNotMatch(html,/USAJOBS federal/);
});
test('preview rejects writes and unrelated paths',async()=>{
  assert.equal((await preview.fetch(new Request('https://board.test/',{method:'POST'}),{})).status,405);
  assert.equal((await preview.fetch(new Request('https://board.test/api'),{})).status,404);
});

import {toursRows} from './board-regional-collect.mjs';
import {selectRegional} from './board-regional.mjs';
test('municipal feed requires a complete snapshot and excludes internal posts',()=>{
  const now=Date.parse('2026-12-01');
  const record={id:10,title:'Agent municipal',status:'open',intranet:'Non',organisation_name:'Ville de Tours',country:'FR',scheduled_end_date:'2026-12-15',apply_web_url:'https://jobaffinity.fr/apply/abcd/job?src=city'};
  assert.throws(()=>toursRows({total_count:2,results:[record]},now),/incomplete/);
  const rows=toursRows({total_count:2,results:[record,{...record,intranet:'Oui',id:20}]},now);
  assert.equal(rows.length,1);
  const packet={fr:{checkedAt:now,rows}};
  assert.equal(selectRegional(packet,{country:'France',region:'Centre-Val de Loire',q:'agent'},now).notices.length,1);
  assert.equal(selectRegional(packet,{},now+36*3600000).notices.length,0);
  assert.equal(selectRegional({fr:{checkedAt:now,rows:[{...rows[0],sourceUrl:'https://unrelated.invalid'}]}},{},now).notices.length,0);
});

test('Tours accepts both official application paths and removes campaign parameters', () => {
  const now = Date.parse('2026-12-01');
  for (const path of ['/apply/abcd', '/apply/abcd/job/']) {
    const record = {id: 1, title: 'Agent', status: 'open', intranet: 'Non',
      organisation_name: 'Ville de Tours', country: 'FR', scheduled_end_date: '2026-12-15',
      apply_web_url: 'https://jobaffinity.fr' + path + '?src=city'};
    const rows = toursRows({total_count: 1, results: [record]}, now);
    const {notices} = selectRegional({fr: {checkedAt: now, rows}}, {}, now);
    assert.equal(notices[0].sourceUrl, 'https://jobaffinity.fr' + path);
  }
});

import {governmentVacancy} from './board-government-careers.mjs';
test('ministry detail requires a matching reference, employer and consistent future deadline',()=>{
  const now=Date.parse('2026-12-01');
  const job={'@type':'JobPosting',identifier:{value:'MOJ/12345'},hiringOrganization:{name:'NZ Ministry of Justice'},
    title:'Court officer',description:'Applications close on 17 December 2026',datePosted:'2026-11-28',validThrough:'2026-12-17'};
  const read=(changes={})=>governmentVacancy('nz','/jobs/MOJ-12345','<script type="application/ld+json">'+JSON.stringify({...job,...changes})+'</script>',now);
  assert.equal(read().closingDate,'2026-12-17');
  for(const change of [{identifier:{value:'MOJ/999'}},{validThrough:'2026-12-16'},{validThrough:'2026-11-30'},{hiringOrganization:{name:'Unknown'}}]) assert.equal(read(change),null);
});
