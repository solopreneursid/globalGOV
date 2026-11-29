import test from "node:test";
import assert from "node:assert/strict";
import {assessToursSchema,assessToursRecords,probeToursSource} from "./france-tours-probe.mjs";
const now=Date.parse("2026-11-29T12:00:00Z");
const names={id:"id",title:"title",deadline:"end_date",status:"status",employer:"organisation_name",url:"url",intranet:"intranet",updated:"updated_at"};
const meta={fields:Object.values(names).map(name=>({name,label:name}))};
const row={id:"example-1",title:"Agent municipal",end_date:"2026-12-20",status:"open",organisation_name:"Municipality",url:"https://example.fr/job/example-1",intranet:false,updated_at:"2026-11-27"};
test("French research source requires a complete bounded snapshot and strictly public records",()=>{
 const m=assessToursSchema(meta);assert.deepEqual(m,names);
 const result=assessToursRecords({total_count:4,results:[row,{...row,id:"2",intranet:true},{...row,id:"3",end_date:"2026-11-29"},{...row,id:"4",url:"http://example.fr"}]},m,now);
 assert.equal(result.eligibleResearchCandidates,1);assert.equal(result.publicationAuthorized,false);
 assert.deepEqual(result.linkHosts,["example.fr"]);
 assert.equal(assessToursRecords({total_count:2,results:[row,{...row,title:"Conflicting"}]},m,now).eligibleResearchCandidates,0);
 assert.throws(()=>assessToursRecords({total_count:101,results:[row]},m,now),/incomplete/);
 assert.throws(()=>assessToursSchema({fields:meta.fields.filter(x=>x.name!=="intranet")}),/required_fields/);
});
test("probe refuses unapproved dataset and robots redirect without requesting records",async()=>{
 let calls=0;
 await assert.rejects(probeToursSource("not-allowed",{fetcher:async()=>{calls++;}}),/allowlisted/);
 assert.equal(calls,0);
 await assert.rejects(probeToursSource("offres-emploi-tmvl",{fetcher:async url=>{calls++;assert.equal(new URL(url).pathname,"/robots.txt");return new Response(null,{status:302,headers:{location:"/login"}});},sleep:async()=>{}}),/robots_access_unconfirmed_302/);
 assert.equal(calls,1);
});
