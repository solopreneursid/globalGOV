import test from "node:test";import assert from "node:assert/strict";import {explicitApplicationDates,verifyIcmrCandidate} from "./icmr-preview.mjs";
const now=Date.parse("2026-11-30T12:00:00Z"),row={title:"Advertisement (Advt. No. ICMR/ABC/01/2026) for Scientist",employer:"ICMR-ABC",closingDate:"2026-12-15",officialUrl:"https://www.icmr.gov.in/icmrobject/uploads/Recruitment/test.pdf"},doc="Indian Council of Medical Research (ICMR). Advertisement ICMR/ABC/01/2026. Last date for submission of applications: 15th December 2026.";
test("official reference and explicit application deadline must agree; local cutoff does not change date",()=>{assert.deepEqual(explicitApplicationDates(doc),["2026-12-15"]);const r=verifyIcmrCandidate(row,doc,now);assert.equal(r.closing_date,"2026-12-15");assert.equal(r.closing_at,"2026-12-14T18:30:00.000Z");assert.throws(()=>verifyIcmrCandidate(row,doc.replace("15th","16th"),now),/deadline/);assert.throws(()=>verifyIcmrCandidate(row,doc.replaceAll("ABC","XYZ"),now),/identity/);assert.throws(()=>verifyIcmrCandidate({...row,title:"Walk-in "+row.title},doc,now),/boundary/);assert.deepEqual(explicitApplicationDates("Interview date: 15 December 2026."),[]);});

test('long official titles can carry an Adv. reference and a corroborated deadline', () => {
  const title = 'Advertisement (Adv. No. ICMR/ABC/01/2026) ' + 'for the scientific research programme '.repeat(6);
  assert.ok(title.length > 220);
  assert.equal(verifyIcmrCandidate({...row,title},doc,now).closing_date,row.closingDate);
  assert.throws(()=>verifyIcmrCandidate({...row,title},doc.replaceAll('ABC','XYZ'),now),/identity/);
});
