import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, encodeState } from '../web/life-state.mjs';

let sequence=0;
async function setup(t, initial=null) {
  const nodes=new Map(), handlers=new Map(), values=new Map();
  if (initial!==null) values.set(STORAGE_KEY,initial);
  let fetches=0, writes=0;
  class Node {
    constructor(name) {this.name=name;this.value='';this.textContent='';this.children=[];this.dataset={};this.classList={toggle(){}};this.hidden=false;this.disabled=false;this.checked=false;}
    get firstChild(){return this.children[0] ?? null;}
    addEventListener(type,fn){handlers.set(`${this.name}:${type}`,fn);this[type]=fn;}
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=[...items];}
    focus(){this.focused=true;}
    setAttribute(){}
    matches(selector){return selector==='input[data-step-id]' && this.name==='input' && typeof this.dataset.stepId==='string';}
    querySelectorAll(selector){
      if (this.name==='guide-form' && selector==='input[name="topic"]') return this.topics;
      if (selector!=='input[data-step-id]') return [];
      const all=[]; const visit=node=>{if(!node || typeof node!=='object')return;if(node.matches?.(selector))all.push(node);for(const child of node.children ?? [])visit(child);}; visit(this); return all;
    }
  }
  const document={
    getElementById(id){if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);},
    createElement(name){return new Node(name);},
    createTextNode(value){const node=new Node('#text');node.textContent=value;return node;},
  };
  const form=document.getElementById('guide-form');
  form.topics=['income','essentials','work'].map(value=>{const node=new Node('input');node.name='topic';node.value=value;return node;});
  document.getElementById('region-label').append(document.createTextNode('State, province or region '));
  const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem(key,value){writes++;values.set(key,value);},removeItem(key){writes++;values.delete(key);}};
  const originals={}; for(const key of ['document','window','localStorage','fetch']) originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);
  t.after(()=>{for(const [key,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  for(const [key,value] of Object.entries({document,localStorage,window:{addEventListener(type,fn){handlers.set(`window:${type}`,fn);}},fetch:async()=>{fetches++;throw new Error('Unexpected network request');}})) Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  await import(`../web/life-guide.mjs?test=${sequence++}`);
  return {nodes,handlers,values,fetches:()=>fetches,writes:()=>writes};
}

test('guide filters locations and saves a checklist without network or overwriting a newer tab',async t=>{
  const {nodes,handlers,values,fetches}=await setup(t);
  nodes.get('country').value='us'; handlers.get('country:change')();
  nodes.get('region').value='nj'; handlers.get('region:change')();
  assert.equal(nodes.get('plan-title').textContent,'New Jersey, United States');
  const box=nodes.get('plan-results').querySelectorAll('input[data-step-id]').find(item=>item.dataset.stepId==='us-nj-ui:0');
  assert.ok(box);box.checked=true;handlers.get('plan-results:change')({target:box});
  assert.ok(JSON.parse(values.get(STORAGE_KEY)).checked.includes('us-nj-ui:0'));
  assert.match(nodes.get('progress').textContent,/1 of 10 steps checked/);
  const newTab=encodeState({version:2,country:'ca',region:'on',topics:[],checked:[]});
  values.set(STORAGE_KEY,newTab);handlers.get('window:storage')({key:STORAGE_KEY,newValue:newTab});
  nodes.get('country').value='in';handlers.get('country:change')();
  assert.equal(values.get(STORAGE_KEY),newTab);
  assert.match(nodes.get('storage-status').textContent,/another tab/);
  assert.equal(fetches(),0);
});

test('unreadable saved data remains untouched while the guide works for the current session',async t=>{
  const {nodes,handlers,values,writes}=await setup(t,'{not valid json');
  assert.match(nodes.get('storage-status').textContent,/could not be read safely/);
  nodes.get('country').value='us';handlers.get('country:change')();
  assert.equal(nodes.get('plan-title').textContent,'United States');
  assert.equal(values.get(STORAGE_KEY),'{not valid json');
  assert.equal(writes(),0);
});

test('inaccessible official pages remain visibly identified in the guide',async t=>{
  const {nodes,handlers}=await setup(t);
  const warnings=()=>{
    const found=[];
    const visit=node=>{if(!node || typeof node!=='object')return;if(node.className==='source-unverified')found.push(node.textContent);for(const child of node.children ?? [])visit(child);};
    visit(nodes.get('plan-results'));return found;
  };
  nodes.get('country').value='us';handlers.get('country:change')();
  nodes.get('region').value='fl';handlers.get('region:change')();
  assert.deepEqual(warnings(),['Page access not verified']);
  nodes.get('country').value='mx';handlers.get('country:change')();
  assert.deepEqual(warnings(),[]);
});

test('one country button shows services and a saved visit opens them directly', async t=>{
  const ui=await setup(t);
  const buttons=ui.nodes.get('country-buttons').children;
  assert.equal(buttons.length,15);
  buttons.find(button=>button.textContent==='India').click();
  assert.equal(ui.nodes.get('plan-title').textContent,'India');
  assert.equal(ui.nodes.get('selected-guide').hidden,false);
  assert.ok(ui.nodes.get('plan-results').children.length);
  assert.ok(ui.nodes.get('plan-title').focused);
});
test('returning visitors see their saved regional results immediately', async t=>{
  const ui=await setup(t,encodeState({version:2,country:'ca',region:'on',topics:[],checked:[]}));
  assert.equal(ui.nodes.get('picker').hidden,true);
  assert.equal(ui.nodes.get('plan-title').textContent,'Ontario, Canada');
  assert.equal(ui.nodes.get('plan-results').children[0].children[0].children[0].textContent,'Ontario starting points');
});
