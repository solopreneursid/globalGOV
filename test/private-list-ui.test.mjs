import test from 'node:test';
import assert from 'node:assert/strict';
import { createListBackup } from '../web/backup.mjs';

const LIST_KEY = 'globalgov.career-list.v1';
const hash = 'a'.repeat(64), path = `details/${'b'.repeat(64)}.json`;
const record = {id:'nyc-jobs:1',reference:'1',sourceId:'nyc-jobs',title:'Analyst',organization:'City',country:'United States',detailPath:path,contentHash:hash,evidenceUrl:'https://data.cityofnewyork.us/resource/kpav-sd4t.json?job_id=1',applyUrl:'https://cityjobs.nyc.gov/',deadlineDate:null,deadlineRaw:''};
const entry = {title:'Analyst',organization:'City',reference:'1',sourceId:'nyc-jobs',stage:'saved',assessments:{},note:'Original note',baseline:null};
const catalogue = {schemaVersion:2,sources:[{id:'nyc-jobs',sourceVersion:'2026-12-01T00:00:00Z',observedAt:'2026-12-02T00:00:00Z',quarantinedCount:0}],opportunities:[record]};
const detail = {schemaVersion:1,id:record.id,contentHash:hash,requirements:'Degree or experience.',residency:'',instructions:'Apply online.',maybeShortened:{},observations:[]};
let nextImport = 0;

async function setup(t, { raw = JSON.stringify({[record.id]:entry}), failRead = false, failWrite = false } = {}) {
  const nodes = new Map(), handlers = new Map(), values = new Map();
  if (raw !== null) values.set(LIST_KEY, raw);
  class Node {
    constructor(tag) { this.tag=tag; this.value=''; this.textContent=''; this.children=[]; this.listeners=new Map(); this.attributes={}; this.open=false; this.hidden=false; this.disabled=false; this.files=[]; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children=children; }
    addEventListener(type, handler) { this.listeners.set(type,handler); }
    setAttribute(name,value) { this.attributes[name]=value; }
    scrollIntoView() {}
  }
  const document={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,new Node(selector));return nodes.get(selector);},createElement(tag){return new Node(tag);},body:new Node('body')};
  document.querySelector('#view').value='all';
  const localStorage={
    getItem(key){if(failRead && key===LIST_KEY)throw new Error('Storage unavailable');return values.has(key)?values.get(key):null;},
    setItem(key,value){if(failWrite && key===LIST_KEY)throw new Error('Quota exceeded');values.set(key,value);},
  };
  const originals={};
  for (const name of ['document','localStorage','window','fetch','alert','confirm']) originals[name]=Object.getOwnPropertyDescriptor(globalThis,name);
  t.after(()=>{for(const [name,d] of Object.entries(originals)){if(d)Object.defineProperty(globalThis,name,d);else delete globalThis[name];}});
  const replacements={document,localStorage,window:{addEventListener:(name,handler)=>handlers.set(name,handler)},
    fetch:async url=>new Response(JSON.stringify(url==='./catalogue.json'?catalogue:detail),{headers:{'content-type':'application/json'}}),alert:()=>{},confirm:()=>true};
  for(const [name,value] of Object.entries(replacements))Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
  await import(`../web/app.mjs?private-list-test=${nextImport++}`);
  await new Promise(resolve=>setImmediate(resolve));
  return {nodes,values,handlers};
}
const descendants = node => [node,...node.children.flatMap(descendants)];
async function openNotes(nodes) {
  const listing=nodes.get('#results').children[0];
  const disclosure=descendants(listing).find(node=>node.tag==='details');
  disclosure.open=true; disclosure.listeners.get('toggle')();
  await new Promise(resolve=>setImmediate(resolve));
  return descendants(disclosure).find(node=>node.tag==='textarea');
}

test('a stale tab cannot overwrite newer notes and keeps unsaved text available', async t => {
  const {nodes,values}=await setup(t);
  const notes=await openNotes(nodes);
  notes.value='Saved here'; notes.listeners.get('input')();
  assert.equal(JSON.parse(values.get(LIST_KEY))[record.id].note,'Saved here');
  const other=JSON.stringify({[record.id]:{...entry,note:'Newer note in another tab'}});
  values.set(LIST_KEY,other);
  notes.value='Unsaved text to copy'; notes.listeners.get('input')();
  assert.equal(values.get(LIST_KEY),other);
  assert.equal(notes.value,'Unsaved text to copy');
  assert.match(nodes.get('#list-status').textContent,/changed in another tab.*Copy any unsaved text/);
  assert.ok(descendants(nodes.get('#results')).some(node=>node.attributes.role==='status' && !node.hidden && /Copy any unsaved text/.test(node.textContent)));
  assert.equal(nodes.get('#saved-count').textContent,'—');

  const backup=createListBackup({'nyc-jobs:2':{...entry,reference:'2'}});
  const input=nodes.get('#import-list'); input.files=[{size:Buffer.byteLength(backup),text:async()=>backup}];
  await input.listeners.get('change')({currentTarget:input});
  assert.equal(values.get(LIST_KEY),other);
  assert.match(nodes.get('#backup-status').textContent,/Could not restore.*changed in another tab/);
});

test('a storage event warns without erasing in-progress text', async t => {
  const {nodes,values,handlers}=await setup(t);
  const notes=await openNotes(nodes); notes.value='Draft I need to copy';
  const other=JSON.stringify({[record.id]:{...entry,note:'Changed elsewhere'}}); values.set(LIST_KEY,other);
  handlers.get('storage')({key:LIST_KEY,newValue:other});
  assert.equal(notes.value,'Draft I need to copy');
  notes.listeners.get('input')();
  assert.equal(values.get(LIST_KEY),other);
  assert.match(nodes.get('#list-status').textContent,/reload this page/);
});

test('unreadable existing lists are never replaced by an empty list', async t => {
  for (const raw of ['{bad json', '[]', JSON.stringify({[record.id]:null})]) {
    await t.test(raw, async t => {
      const {nodes,values}=await setup(t,{raw});
      const button=descendants(nodes.get('#results')).find(node=>node.tag==='button' && node.attributes['aria-label']==='Save Analyst');
      assert.equal(button.disabled,true);
      button.listeners.get('click')();
      assert.equal(values.get(LIST_KEY),raw);
      assert.match(nodes.get('#list-status').textContent,/could not be read safely/);
      assert.equal(nodes.get('#saved-count').textContent,'—');
    });
  }
});

test('storage read or write failures do not report private notes as saved', async t => {
  await t.test('read failure',async t=>{
    const {nodes,values}=await setup(t,{failRead:true});
    assert.equal(JSON.parse(values.get(LIST_KEY))[record.id].note,'Original note');
    assert.match(nodes.get('#list-status').textContent,/could not be read safely/);
  });
  await t.test('write failure',async t=>{
    const {nodes,values}=await setup(t,{failWrite:true});
    const notes=await openNotes(nodes); notes.value='Unsaved because storage is full'; notes.listeners.get('input')();
    assert.equal(JSON.parse(values.get(LIST_KEY))[record.id].note,'Original note');
    assert.equal(notes.value,'Unsaved because storage is full');
    assert.match(nodes.get('#list-status').textContent,/could not be saved/);
  });
});
