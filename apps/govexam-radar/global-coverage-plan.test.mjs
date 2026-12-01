import test from "node:test";import assert from "node:assert/strict";
import {COUNTRY_PLANS,JURISDICTION_TARGETS,coverageGaps} from "./global-coverage-plan.mjs";
test("owned country roadmap has unique geographic targets, explicit HTTPS evidence and no automatic permission",()=>{
 assert.equal(COUNTRY_PLANS.length,26);assert.equal(new Set(JURISDICTION_TARGETS.map(t=>t.id)).size,JURISDICTION_TARGETS.length);
 for(const c of COUNTRY_PLANS){assert.equal(new URL(c.primary).protocol,"https:");assert.equal(new URL(c.alternative).protocol,"https:");assert.equal(c.coverage,"unverified_target");}
 for(const [code,count] of Object.entries({IN:36,US:56,CA:13,AU:8,DE:16,ZA:9,BR:27,MX:32,JP:47,KR:17,AR:24,FR:18,IT:20,ES:19,AE:7,GB:4}))assert.equal(JURISDICTION_TARGETS.filter(t=>t.countryCode===code&&t.tier==="regional").length,count,code);
 assert.ok(coverageGaps().every(t=>t.state==="target"&&t.currentNotices===null));assert.equal(coverageGaps([{jurisdictionId:"US-NY",currentNotices:10}]).find(t=>t.id==="US-NY").state,"observed_partial");assert.equal(coverageGaps([{jurisdictionId:"IN",currentNotices:0}]).find(t=>t.id==="IN").state,"no_current_imported_notices");assert.throws(()=>coverageGaps([{jurisdictionId:"unknown",currentNotices:1}]));
});
