import test from "node:test";
import assert from "node:assert/strict";
import {parseFrenchDataset,probeFrance} from "./france-csp-probe.mjs";
import {productBody} from "./static-product-ui.mjs";
const fixture={id:"6322e99e12175f7eb26ff465",license:"lov2",resources:[{id:"867034a2-2fa1-41b4-bd39-c84691ea618f",title:"offres-datagouv-20261122.csv",format:"csv",filesize:145000000},{id:"867034a2-2fa1-41b4-bd39-c84691ea618e",title:"offres-datagouv-20251228.csv",format:"csv"}]};
test("metadata picks latest dated resource and never publishes jobs",()=>{const r=parseFrenchDataset(fixture);assert.equal(r.latest.dated,"2026-11-22");assert.equal(r.publicationAuthorized,false);assert.throws(()=>parseFrenchDataset({...fixture,license:"unknown"}),/license/);assert.throws(()=>parseFrenchDataset({...fixture,resources:[]}),/matching/);});
test("French metadata respects robots denial",async()=>{let calls=0;await assert.rejects(probeFrance({fetcher:async()=>{calls++;return new Response("User-agent: *\nDisallow: /",{headers:{"content-type":"text/plain"}})},sleep:async()=>{}}),/robots_disallow/);assert.equal(calls,1);});
test("coverage targets do not imply active notices and new imported countries are selectable",()=>{const html=productBody({jobs:[{country:"Testland"}],regionLinks:[],generatedAt:0,validUntil:1});assert.match(html,/value="Testland"/);assert.match(html,/Global jurisdiction expansion targets/);assert.match(html,/Jharkhand/);assert.match(html,/Research targets only/);assert.match(html,/Coverage not yet verified/);});
