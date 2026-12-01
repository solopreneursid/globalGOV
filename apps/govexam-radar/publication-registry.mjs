// Publication registry: immutable source-specific policies, separate from the
// geographical research directory. Adding a directory entry cannot admit jobs.
import {sourceRights} from "./source-rights.mjs";
const DFE="uk-dfe-teaching-vacancies",ISRO="india-isro-opportunities",NYC="us-nyc-dcas-open-jobs",NRW="de-nrw-public-jobs";
export const PUBLICATION_SOURCES=Object.freeze({
 [DFE]:Object.freeze({country:"United Kingdom",prefix:"uk",host:"teaching-vacancies.service.gov.uk",path:/^\/jobs\/[a-z0-9][a-z0-9-]{0,250}\/?$/i,query:"none"}),
 [ISRO]:Object.freeze({country:"India",prefix:"india",host:"www.isro.gov.in",path:/^\/[A-Za-z0-9_/-]+\.html$/i,query:"none"}),
 [NYC]:Object.freeze({country:"United States",prefix:"us",host:"data.cityofnewyork.us",path:/^\/resource\/kpav-sd4t\.json$/,query:"nyc_external"})
});
export const PREVIEW_ONLY_SOURCES=Object.freeze({"in-icmr-recruitment":Object.freeze({country:"India",prefix:"india",host:"www.icmr.gov.in",path:/^\/icmrobject\/uploads\/Recruitment\/[A-Za-z0-9_.-]+\.pdf$/i,query:"none"}),[NRW]:Object.freeze({country:"Germany",prefix:"de",host:"api.karriere.nrw",path:/^\/v1\.0\/opennrw\/stellenausschreibungen\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/$/,query:"none"})});
export const COUNTRY=Object.freeze(Object.fromEntries(Object.entries({...PUBLICATION_SOURCES,...PREVIEW_ONLY_SOURCES}).map(([id,s])=>[id,s.country])));
export const PREFIX=Object.freeze(Object.fromEntries(Object.entries({...PUBLICATION_SOURCES,...PREVIEW_ONLY_SOURCES}).map(([id,s])=>[id,s.prefix])));
export function officialUrl(raw,source,{preview=false}={}){
 try{const policy=Object.hasOwn(PUBLICATION_SOURCES,source)?PUBLICATION_SOURCES[source]:preview&&Object.hasOwn(PREVIEW_ONLY_SOURCES,source)?PREVIEW_ONLY_SOURCES[source]:null;if(!policy||sourceRights(source)?.commercialReuseApprovedForCurrentFields!==true)return null;
 const u=new URL(raw);if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||u.hostname!==policy.host||!policy.path.test(u.pathname))return null;
 if(policy.query==="none"&&u.search)return null;
 if(policy.query==="nyc_external"&&([...u.searchParams].length!==2||!/^\d{1,12}$/.test(u.searchParams.get("job_id")||"")||u.searchParams.get("posting_type")!=="External"))return null;
 return u.href;}catch{return null;}
}
