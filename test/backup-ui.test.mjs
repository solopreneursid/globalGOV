import test from 'node:test';
import assert from 'node:assert/strict';
import { createListBackup } from '../web/backup.mjs';

test('backup controls download and restore locally without replacing current notes',async t=>{
  const handlers = new Map(), nodes = new Map();
  let clicked = false, exported = null, requests = 0;
  class Node {
    constructor(name) { this.name=name; this.value=''; this.textContent=''; this.children=[]; this.files=[]; this.hidden=false; this.disabled=false; }
    addEventListener(type,fn) { handlers.set(this.name+':'+type,fn); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children=children; }
    setAttribute() {}
    scrollIntoView() {}
    remove() {}
    click() { clicked=true; }
  }
  const document = {
    querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector,new Node(selector)); return nodes.get(selector); },
    createElement(name) { return new Node(name); }, body:new Node('body'),
  };
  document.querySelector('#view').value='all';
  const values=new Map();
  const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,value)};
  const current={'nyc-jobs:1':{title:'Analyst',organization:'City',reference:'1',sourceId:'nyc-jobs',stage:'saved',assessments:{},note:'newer',baseline:null}};
  localStorage.setItem('globalgov.career-list.v1',JSON.stringify(current));

  const originals={};
  for (const key of ['document','localStorage','fetch','alert','confirm','setTimeout']) originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  const originalCreate=URL.createObjectURL, originalRevoke=URL.revokeObjectURL;
  t.after(()=>{
    for (const [key,descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];
    }
    URL.createObjectURL=originalCreate; URL.revokeObjectURL=originalRevoke;
  });
  const replacements={
    document,localStorage,
    fetch:async()=>{ requests++; return {ok:true,json:async()=>({schemaVersion:2,sources:[],opportunities:[]})}; },
    alert:()=>{},confirm:()=>true,setTimeout:()=>0,
  };
  for (const [key,value] of Object.entries(replacements)) Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  URL.createObjectURL=blob=>{exported=blob;return 'blob:local';};
  URL.revokeObjectURL=()=>{};
  await import('../web/app.mjs');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests,1);

  handlers.get('#export-list:click')();
  assert.equal(clicked,true);
  assert.match(await exported.text(),/newer/);
  assert.equal(requests,1);

  const incoming={'nyc-jobs:1':{...current['nyc-jobs:1'],note:'older'},'nyc-jobs:2':{...current['nyc-jobs:1'],reference:'2',note:'restored'}};
  const data=createListBackup(incoming);
  const input=document.querySelector('#import-list');
  input.files=[{size:Buffer.byteLength(data),text:async()=>data}];
  await handlers.get('#import-list:change')({currentTarget:input});
  const saved=JSON.parse(localStorage.getItem('globalgov.career-list.v1'));
  assert.equal(saved['nyc-jobs:1'].note,'newer');
  assert.equal(saved['nyc-jobs:2'].note,'restored');
  assert.match(document.querySelector('#backup-status').textContent,/Restored 1 opportunity/);
  assert.equal(input.disabled,false);
  assert.equal(requests,1);

  input.files=[{size:5,text:async()=>'{bad}'}];
  await handlers.get('#import-list:change')({currentTarget:input});
  assert.deepEqual(JSON.parse(localStorage.getItem('globalgov.career-list.v1')),saved);
  assert.match(document.querySelector('#backup-status').textContent,/Could not restore/);
});
