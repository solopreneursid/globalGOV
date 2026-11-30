import test from "node:test";
import assert from "node:assert/strict";
import {discoverAdvertisements,deadlineEvidence,probe} from "./india-mpsc-probe.mjs";
const now=Date.parse("2026-11-30T00:00:00Z"),text="MEGHALAYA PUBLIC SERVICE COMMISSION Advt No. 02/2026-2027 Applications are invited. On-line Applications will be received up to 17:00 hrs on the 26th December, 2026";
test("only recent exact-host advertisement PDFs are discovered",()=>{assert.deepEqual(discoverAdvertisements('<a href="/advt/Advt26Nov2026.pdf">ad</a><a href="https://evil.test/advt/Advt26Nov2026.pdf">bad</a><a href="/advt/Advt12Nov2025.pdf">old</a><a href="/notify/Advt26Nov2026.pdf">event</a>',now),["https://mpsc.meghalaya.gov.in/advt/Advt26Nov2026.pdf"]);});
test("specific deadline and identity are required; IST converted exactly",()=>{assert.equal(deadlineEvidence(text,now).closingAt,"2026-12-26T11:30:00.000Z");assert.equal(deadlineEvidence(text,now).publicationAuthorized,false);assert.throws(()=>deadlineEvidence(text+" "+text,now),/ambiguous/);assert.throws(()=>deadlineEvidence(text.replace("26th December","32nd December"),now),/invalid_deadline/);});
test("robots restriction prevents fetching homepage or PDFs",async()=>{let n=0;await assert.rejects(probe({now,fetcher:async()=>{n++;return new Response(null,{status:302})},sleep:async()=>{}}),/robots_access_unconfirmed_302/);assert.equal(n,1);});

test("first-page identity excludes historic references and recognizes Unicode PDF typography",()=>{const first=text.replace("On-line","On–line");assert.equal(deadlineEvidence(first+"\fAdvt No. 04/2024-2025",now).closingAt,"2026-12-26T11:30:00.000Z");assert.throws(()=>deadlineEvidence("  \f  ",now),/pdf_text_missing/);});

test("scan helper runs one rasterization and one OCR process, and returns research text",async()=>{const {scanFirstPage}=await import("./india-mpsc-probe.mjs");const calls=[];const value=scanFirstPage(Buffer.from("%PDF-1.4\nfixture"),{run:(cmd,args,options)=>{calls.push(cmd);assert.ok(options.timeout<=20000);return cmd==="tesseract"?text:"";}});assert.deepEqual(calls,["pdftoppm","tesseract"]);assert.equal(value,text);});
