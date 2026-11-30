// Owned jurisdiction and authority registry. Coverage is a directory, not an ingestion claim.
import {combinedSources} from "./regional-sources.mjs";
export const NATIONAL_AND_ADDITIONAL_SOURCES=Object.freeze([{"id":"upsc","name":"UPSC Recruitment & Examination Notices","country":"India","flag":"🇮🇳","category":"Civil services","url":"https://www.upsc.gov.in/recruitment/recruitment-advertisement","note":"Union Public Service Commission"},{"id":"ssc","name":"Staff Selection Commission","country":"India","flag":"🇮🇳","category":"Examinations","url":"https://ssc.gov.in/","note":"Central staff recruitment and examination notices"},{"id":"rrb","name":"Railway Recruitment Boards","country":"India","flag":"🇮🇳","category":"Railways","url":"https://www.rrbcdg.gov.in/","note":"Railway recruitment notices; check your regional board"},{"id":"hal","name":"Hindustan Aeronautics Careers","country":"India","flag":"🇮🇳","category":"Engineering","url":"https://hal-india.co.in/","note":"Public-sector aerospace and engineering careers"},{"id":"ncs","name":"National Career Service","country":"India","flag":"🇮🇳","category":"Employment portal","url":"https://www.ncs.gov.in/","note":"Government-run employment portal; individual employers vary"},{"id":"jpsc","name":"Jharkhand Public Service Commission","country":"India","flag":"🇮🇳","category":"State examinations","url":"https://www.jpsc.gov.in/","note":"Jharkhand state civil-service recruitment"},{"id":"ibps","name":"Institute of Banking Personnel Selection","country":"India","flag":"🇮🇳","category":"Banking","url":"https://www.ibps.in/","note":"Bank recruitment examinations and call letters"},{"id":"usajobs","name":"USAJOBS","country":"United States","flag":"🇺🇸","category":"Federal careers","url":"https://www.usajobs.gov/","note":"Official U.S. federal employment website"},{"id":"usstate","name":"U.S. Department of State Careers","country":"United States","flag":"🇺🇸","category":"Diplomacy","url":"https://careers.state.gov/","note":"Foreign service and related career information"},{"id":"ukcivil","name":"UK Civil Service Careers","country":"United Kingdom","flag":"🇬🇧","category":"Civil service","url":"https://www.civil-service-careers.gov.uk/","note":"UK government careers and Fast Stream"},{"id":"canada","name":"Government of Canada Jobs","country":"Canada","flag":"🇨🇦","category":"Federal careers","url":"https://www.canada.ca/en/services/jobs/opportunities/government.html","note":"Federal public service and related opportunities"},{"id":"aps","name":"APS Jobs Australia","country":"Australia","flag":"🇦🇺","category":"Public service","url":"https://www.apsjobs.gov.au/","note":"Australian Public Service employment"},{"id":"germany","name":"German Federal Public Service","country":"Germany","flag":"🇩🇪","category":"Public service","url":"https://www.service.bund.de/","note":"German federal administrative and technical jobs"},{"id":"singapore","name":"Singapore Careers@Gov","country":"Singapore","flag":"🇸🇬","category":"Public service","url":"https://www.careers.gov.sg/","note":"Singapore public service recruitment"},{"id":"eu","name":"EU Careers (EPSO)","country":"European Union","flag":"🇪🇺","category":"EU institutions","url":"https://eu-careers.europa.eu/en","note":"EU institution recruitment and selection"},{"id":"nz","name":"New Zealand Government Jobs","country":"New Zealand","flag":"🇳🇿","category":"Public service","url":"https://jobs.govt.nz/","note":"New Zealand public service job board"},{"id":"japan","name":"Japan National Personnel Authority","country":"Japan","flag":"🇯🇵","category":"National examinations","url":"https://www.jinji.go.jp/","note":"Japan national public-service examinations"},{"id":"meghalaya-psc","name":"Meghalaya Public Service Commission","country":"India","flag":"🇮🇳","category":"State examinations","url":"https://mpsc.meghalaya.gov.in/advertisements.html","note":"Official advertisements; automatic ingestion pending","level":"state","jurisdiction":"Meghalaya","jurisdictionCode":"IN-ML"}].map(Object.freeze));
const COUNTRIES=Object.freeze({"India":"IN","United States":"US","United Kingdom":"GB","Canada":"CA","Australia":"AU","Germany":"DE","France":"FR","Singapore":"SG","European Union":"EU","New Zealand":"NZ","Japan":"JP"});
const LEVELS=new Set(["national","state","province","territory","municipal","devolved","land","regional-network","prefecture"]);
const ALIASES=Object.freeze({"india-isro-opportunities":"isro-india-careers","india-ssb-recruitment":"ssb-india-recruitment","india-meghalaya-psc":"meghalaya-psc","us-nyc-dcas-open-jobs":"nyc-city-jobs"});
export function authorityRegistry(){
 const ids=new Set(),rows=combinedSources(NATIONAL_AND_ADDITIONAL_SOURCES).map(s=>{
  const countryCode=COUNTRIES[s.country],u=new URL(s.url),jurisdictionCode=s.jurisdictionCode||countryCode;
  if(!countryCode||!LEVELS.has(s.level)||!jurisdictionCode||!(jurisdictionCode===countryCode||jurisdictionCode.startsWith(countryCode+"-"))||u.protocol!=="https:"||u.username||u.password||u.port||ids.has(s.id))throw Error("authority_registry_invalid");
  ids.add(s.id);
  return Object.freeze({...s,countryCode,jurisdictionCode,authorityId:s.id,coverage:"official_portal_directory"});
 });
 return Object.freeze(rows);
}
export function jurisdictionCoverage(registry=authorityRegistry()){
 const groups=new Map();
 for(const row of registry){
  const key=row.jurisdictionCode,previous=groups.get(key);
  if(previous&&previous.countryCode!==row.countryCode)throw Error("jurisdiction_collision");
  if(!previous)groups.set(key,{code:key,countryCode:row.countryCode,country:row.country,name:row.jurisdiction||row.country,authorityIds:[]});
  groups.get(key).authorityIds.push(row.authorityId);
 }
 return [...groups.values()].sort((a,b)=>a.code.localeCompare(b.code));
}
// Explicit source aliases only. A similar title, employer, date or jurisdiction
// is not evidence of identical recruitment. Never collapse across issuers.
export function canonicalAuthority(sourceId){return Object.hasOwn(ALIASES,sourceId)?ALIASES[sourceId]:sourceId;}
export function groupVerifiedDuplicates(records){
 if(!Array.isArray(records)||records.length>10000)throw Error("duplicate_input_budget");
 const groups=new Map(),quarantined=[];
 for(const r of records){
  if(typeof r?.sourceId!=="string"||!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(r.sourceId)||typeof r.reference!=="string"||!r.reference||r.reference.length>300||typeof r.id!=="string"||!r.id)throw Error("invalid_duplicate_record");
  // Same authority and same verified issuing reference, including post code.
  // No fuzzy matching; records without explicit issuer evidence remain separate.
  const key=r.issuerReferenceVerified===true?JSON.stringify([canonicalAuthority(r.sourceId),r.reference]):JSON.stringify([r.sourceId,r.id]);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);
 }
 const retained=[],duplicates=[];
 for(const rows of groups.values()){
  if(rows.length===1){retained.push(rows[0]);continue;}
  if(rows.some(r=>!Number.isSafeInteger(r.observedAt)||!/^[a-f0-9]{64}$/.test(r.evidenceSha256||"")))throw Error("duplicate_evidence_missing");
  rows.sort((a,b)=>b.observedAt-a.observedAt||a.id.localeCompare(b.id));
  const newest=rows[0];
  if(rows.some(r=>r.evidenceSha256!==newest.evidenceSha256)){quarantined.push(...rows);continue;}
  retained.push(newest);duplicates.push(...rows.slice(1));
 }
 return {retained,duplicates,quarantined};
}
