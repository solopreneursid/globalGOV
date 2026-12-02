import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePilotData, STORAGE_KEY } from '../web/pilot-data.mjs';

test('pilot form saves locally, restores without overwriting and stops on a stale tab',async t=>{
  const nodes=new Map(), handlers=new Map(), values=new Map();
  let downloaded=null, clicked=false, requests=0;
  class Node {
    constructor(name) {this.name=name;this.value='';this.textContent='';this.children=[];this.files=[];this.hidden=false;this.disabled=false;this.checked=false;this.classList={toggle(){}};}
    addEventListener(type,fn){handlers.set(`${this.name}:${type}`,fn);}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    setAttribute(){}
    focus(){}
    click(){clicked=true;}
    reset(){for(const node of this.elements || []){node.value=node.defaultValue || '';node.checked=false;}}
  }
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);},createElement(name){return new Node(name);}};
  const form=document.getElementById('pilot-form');
  const names=['participant-id','sequence','device','task-a','task-b','checked-on','session-on','g-completed','g-route','g-evidence','g-help','g-seconds','o-completed','o-route','o-evidence','o-help','o-seconds','issue','note','consent','save-session','cancel-edit'];
  form.elements=names.map(name=>document.getElementById(name));
  for(const name of ['device','g-completed','g-route','g-evidence','g-help','o-completed','o-route','o-evidence','o-help','issue'])document.getElementById(name).defaultValue='unknown';
  const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,value)};
  const originals={}; for(const key of ['document','localStorage','window','fetch','confirm','setTimeout']) originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
  t.after(()=>{for(const [key,d] of Object.entries(originals)){if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key];}URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;});
  const replacements={document,localStorage,window:{addEventListener(type,fn){handlers.set(`window:${type}`,fn);}},fetch:async()=>{requests++;throw new Error('Unexpected request');},confirm:()=>true,setTimeout:()=>0};
  for(const [key,value] of Object.entries(replacements))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  URL.createObjectURL=blob=>{downloaded=blob;return 'blob:local';}; URL.revokeObjectURL=()=>{};
  await import('../web/pilot-app.mjs');

  const set=(id,value)=>{document.getElementById(id).value=value;};
  set('participant-id','P01');set('sequence','ga-ob');set('device','phone');
  set('task-a','793614');set('task-b','813376');set('checked-on','2026-12-02');set('session-on','2026-12-02');
  for(const prefix of ['g','o']){set(`${prefix}-completed`,'yes');set(`${prefix}-route`,'yes');set(`${prefix}-evidence`,'yes');set(`${prefix}-help`,'no');set(`${prefix}-seconds`,'90');}
  set('issue','no');set('note','<img src=x onerror=alert(1)>');document.getElementById('consent').checked=true;
  handlers.get('pilot-form:submit')({preventDefault(){}});
  let saved=JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(saved.sessions.length,1);assert.equal(saved.sessions[0].note,'<img src=x onerror=alert(1)>');
  assert.deepEqual(saved.sessions[0].tasks,{a:'793614',b:'813376',checkedOn:'2026-12-02',sessionOn:'2026-12-02'});
  assert.equal(document.getElementById('metric-qualified').textContent,1);
  assert.match(document.getElementById('timing-summary').textContent,/tied 1/);
  const note=document.getElementById('session-list').children[0].children[0].children[4];
  assert.equal(note.textContent,'<img src=x onerror=alert(1)>');assert.equal(note.children.length,0);

  handlers.get('export-pilot:click')();
  assert.equal(clicked,true); assert.match(await downloaded.text(),/P01/);
  const incoming={...saved.sessions[0],id:'P02',note:'Different observation'};
  const input=document.getElementById('import-pilot'),data=encodePilotData([{...saved.sessions[0],note:'Older'},incoming]);
  input.files=[{size:Buffer.byteLength(data),text:async()=>data}];
  await handlers.get('import-pilot:change')();
  saved=JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(saved.sessions.length,2);assert.equal(saved.sessions[0].note,'<img src=x onerror=alert(1)>');
  assert.match(document.getElementById('file-status').textContent,/Restored 1/);

  input.files=[{size:5,text:async()=>'{bad}'}]; await handlers.get('import-pilot:change')();
  assert.deepEqual(JSON.parse(localStorage.getItem(STORAGE_KEY)),saved);
  values.set(STORAGE_KEY,encodePilotData([incoming]));
  handlers.get('window:storage')({key:STORAGE_KEY,newValue:values.get(STORAGE_KEY)});
  assert.equal(document.getElementById('save-session').disabled,true);
  assert.equal(document.getElementById('metric-recorded').textContent,'—');
  assert.equal(requests,0);
});
