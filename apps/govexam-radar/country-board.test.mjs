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
  assert.equal(read({title:'Support Officer VACANCY WITHDRAWN'}),null);
  assert.equal(read({title:'Withdrawal Services Officer'}).title,'Withdrawal Services Officer');
  for(const change of [{identifier:{value:'MOJ/999'}},{validThrough:'2026-12-16'},{validThrough:'2026-11-30'},{hiringOrganization:{name:'Unknown'}}]) assert.equal(read(change),null);
});

import {scanTeaching} from './board-teaching-collect.mjs';
test('teaching generations require every requested page and deduplicate overlapping listings',async()=>{
  const now=Date.parse('2026-12-01');
  const item=n=>({'@type':'JobPosting',title:'Teacher '+n,hiringOrganization:{name:'School'},datePosted:'2026-11-30',validThrough:'2026-12-12T09:00:00Z',url:'https://teaching-vacancies.service.gov.uk/jobs/'+n});
  const page=(n)=>({payload:{meta:{count:3,totalPages:2},links:{self:'https://teaching-vacancies.service.gov.uk/api/v1/jobs.json?page='+n},data:(n===1?[1,2]:[2]).map(item)}});
  assert.equal((await scanTeaching(async n=>page(n),now)).rows.length,2);
  await assert.rejects(scanTeaching(async n=>n===2?{error:'http_503'}:page(n),now),/503/);
});
test('country search paginates the entire teaching packet and omits expired jobs',async()=>{
  const now=Date.now();
  const rows=Array.from({length:46},(_,i)=>({...row,title:'Teacher '+i,sourceUrl:row.sourceUrl+i,closingAt:new Date(now+(i===45?-1:86400000)).toISOString()}));
  const r=await countryBoard(new Request('https://board.test/jobs?country=United+Kingdom&page=3'),{},null,
    async(db,params,scope,pub,options)=>{assert.equal(options.excludeTeaching,true);return Response.json({sources:[],notices:[],total:0})},
    async()=>({uk:{checkedAt:now,rows}}));
  const html=await r.text();
  assert.equal((html.match(/<article /g)||[]).length,5);
  assert.match(html,/Teacher 44/);
  assert.doesNotMatch(html,/Teacher 45|>Next</);
});

import {queenslandPage} from './board-queensland-collect.mjs';
test('Queensland reads both official link formats and honours the exact withdrawal and deadline',()=>{
  const card=(href,title)=>'<h3><a href="'+href+'"><span class="result-title"><strong>'+title+'</strong>, Queensland Health</span></a></h3><time class="date-closes" datetime="2027-01-04T23:59:59+10:00"> closes 04-Jan-2027</time>';
  const html='creativecommons.org/licenses/by/3.0/au Displaying search results <strong>1–3</strong> of 3 matching jobs'+
    card('/jobs/QLD-123','Nurse')+card('jncustomsearch.viewFullSingle?in_organid=14904&amp;in_jnCounter=234','Physician')+card('/jobs/QLD-456','Officer VACANCY WITHDRAWN');
  const now=Date.parse('2027-01-04T12:00:00Z');
  const {rows}=queenslandPage(html,0,now);
  assert.deepEqual(rows.map(r=>r.title),['Nurse','Physician']);
  const {notices}=selectRegional({au:{checkedAt:now,rows}}, {}, now);
  assert.equal(notices.length,2);
  assert.equal(queenslandPage(html,0,Date.parse(rows[0].closingAt)).rows.length,0);
  assert.throws(()=>queenslandPage(html,20,now),/range/);
});

import {scanQueensland} from './board-queensland-collect.mjs';
test('Queensland preserves verified pages on interruption and resumes at the missing page',async()=>{
 const now=Date.parse('2027-01-03');
 function page(offset){
   return 'creativecommons.org/licenses/by/3.0/au Displaying search results '+(offset+1)+'–'+(offset+20)+' of 60 matching jobs'+Array.from({length:20},(_,i)=>'<h3><a href="/jobs/QLD-'+(offset+i)+'"><span class="result-title"><strong>Nurse</strong>, Health</span></a></h3><time class="date-closes" datetime="2027-01-04T23:59:59+10:00">').join('');
 }
 const partial=await scanQueensland(async offset=>{if(offset===40) throw Error('fetch failed');return page(offset)},now);
 assert.equal(partial.cursor,40);
 assert.equal(partial.rows.length,40);
 const seen=[];
 const complete=await scanQueensland(async offset=>{seen.push(offset);return page(offset)},now+60000,partial);
 assert.deepEqual(seen,[0,40]);
 assert.equal(complete.rows.length,60);
 assert.equal(complete.cursor,0);
});
