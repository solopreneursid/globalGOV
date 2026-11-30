import test from "node:test";import assert from "node:assert/strict";import {csvRows,scanCsv} from "./streaming-csv.mjs";
const enc=new TextEncoder();async function* chunks(s,n=1){const a=enc.encode(s);for(let i=0;i<a.length;i+=n)yield a.slice(i,i+n);}
async function all(s,opts){const out=[];for await(const r of csvRows(chunks(s),opts))out.push(r);return out;}
test("stream handles split UTF8, BOM, quoted delimiter, multiline, escaped quote and CRLF",async()=>{assert.deepEqual(await all('\ufeffid;title\r\n1;"Ingénieur; ""A""\nB"\r\n2;Fin',{delimiter:";"}),[["id","title"],["1",'Ingénieur; "A"\nB'],["2","Fin"]]);});
test("invalid or oversized records fail closed",async()=>{for(const [s,o] of [['a,"x',{}],['a,b"c',{}],['a,"x"x',{}],['abcd',{maxField:3}],['a,b',{maxColumns:1}],['a\nb',{maxRows:1}],['abc',{maxBytes:2}]])await assert.rejects(all(s,o));await assert.rejects(scanCsv(chunks("a,b\n1")),/width/);});
test("scan retains only headers and counts",async()=>assert.deepEqual(await scanCsv(chunks("id,title\n1,Role\n2,Job",2)),{columns:["id","title"],rows:2}));
