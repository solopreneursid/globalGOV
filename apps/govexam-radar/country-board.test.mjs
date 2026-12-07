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
