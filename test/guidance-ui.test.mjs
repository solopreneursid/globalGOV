import test from 'node:test';
import assert from 'node:assert/strict';

class Node {
  constructor(tag) { this.tag=tag; this.value=''; this.textContent=''; this.children=[]; this.listeners=new Map(); this.open=false; this.hidden=false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  addEventListener(type,handler) { this.listeners.set(type,handler); }
  setAttribute() {}
  scrollIntoView() {}
}
function descendants(node) { return [node,...node.children.flatMap(descendants)]; }

test('opening a listing renders a source-based guide and a stale-check warning',async t=>{
  const nodes=new Map();
  const document={querySelector(selector){if(!nodes.has(selector)) nodes.set(selector,new Node(selector)); return nodes.get(selector);},createElement(tag){return new Node(tag);},body:new Node('body')};
  document.querySelector('#view').value='all';
  const hash='a'.repeat(64), path=`details/${'b'.repeat(64)}.json`;
  const record={id:'nyc-jobs:1',reference:'1',sourceId:'nyc-jobs',title:'Analyst',organization:'City',careerLevel:'Entry-Level',jurisdiction:'New York City, New York',country:'United States',detailPath:path,contentHash:hash,evidenceUrl:'https://data.cityofnewyork.us/resource/kpav-sd4t.json?job_id=1',applyUrl:'https://cityjobs.nyc.gov/',deadlineDate:null,deadlineRaw:''};
  const catalogue={schemaVersion:2,sources:[{id:'nyc-jobs',sourceVersion:'2020-01-01T00:00:00Z',observedAt:'2020-01-02T00:00:00Z',quarantinedCount:0}],opportunities:[record]};
  const detail={schemaVersion:1,id:record.id,contentHash:hash,requirements:'Education or experience.',residency:'',instructions:'Apply online.',maybeShortened:{},observations:[]};
  const originals={}; for(const key of ['document','localStorage','fetch','alert','confirm']) originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  t.after(()=>{for(const [key,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  const replacements={document,localStorage:{getItem:()=>null,setItem:()=>{}},fetch:async url=>new Response(JSON.stringify(url==='./catalogue.json'?catalogue:detail),{headers:{'content-type':'application/json'}}),alert:()=>{},confirm:()=>true};
  for(const [key,value] of Object.entries(replacements))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  await import('../web/app.mjs');
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(nodes.get('#source-summary').textContent,/not been checked/);
  const click = selector => nodes.get(selector).listeners.get('click')();
  const search = () => nodes.get('#search-form').listeners.get('submit')({preventDefault() {}});
  document.querySelector('#search').value='analyst';
  document.querySelector('#place').value='New York';
  search();
  click('#entry');
  assert.match(nodes.get('#result-count').textContent,/^1 opportunity/);
  click('#remote');
  assert.match(nodes.get('#result-count').textContent,/^0 opportunities/);
  click('#reset');
  click('#closing');
  assert.equal(nodes.get('#deadline').value,'upcoming');
  assert.match(nodes.get('#result-count').textContent,/^0 opportunities/);
  click('#reset');
  const listing=nodes.get('#results').children[0];
  const disclosure=descendants(listing).find(node=>node.tag==='details');
  assert.ok(disclosure); disclosure.open=true; disclosure.listeners.get('toggle')();
  await new Promise(resolve=>setImmediate(resolve));
  const text=descendants(disclosure).map(node=>node.textContent).join(' ');
  assert.match(text,/What to check before applying/);
  assert.match(text,/Residency information is not provided/);
  assert.match(text,/Education or experience/);
  assert.match(text,/Only the recruiting organization can decide/);
});
