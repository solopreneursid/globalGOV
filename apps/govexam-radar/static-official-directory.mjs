// Curated links only. A portal link is never an imported vacancy or permission to scrape.
export const OFFICIAL_PORTALS=Object.freeze([
 ["Australia","Queensland SmartJobs","https://smartjobs.qld.gov.au/jobtools/jncustomsearch.searchResults?in_organid=15033"],
 ["Australia","Western Australia Government Jobs","https://search.jobs.wa.gov.au/"],
 ["Canada","Ontario Public Service Careers","https://www.ontario.ca/page/careers-ontario-public-service"],
 ["Canada","Manitoba government recruitment","https://jobsearch.gov.mb.ca/"],
 ["France","Choisir le service public","https://choisirleservicepublic.gouv.fr/"],
 ["France","Tours Métropole recruitment dataset","https://data.tours-metropole.fr/explore/dataset/offres-emploi-tmvl/"],
 ["Germany","Karriere.NRW","https://karriere.nrw/"],
 ["India","ISRO opportunities","https://www.isro.gov.in/ViewAllOpportunities.html"],
 ["India","Sashastra Seema Bal recruitment","https://recruitment.ssb.gov.in/"],
 ["India","Bihar Public Service Commission","https://bpsc.bihar.gov.in/"],
 ["India","Kerala Public Service Commission","https://keralapsc.gov.in/"],
 ["New Zealand","Auckland Council careers","https://careers.aucklandcouncil.govt.nz/viewalljobs/"],
 ["United Kingdom","Teaching Vacancies","https://teaching-vacancies.service.gov.uk/jobs"],
 ["United Kingdom","Welsh Government vacancies","https://www.gov.wales/welsh-government-careers/vacancies"],
 ["United States","New York City government jobs","https://cityjobs.nyc.gov/"],
 ["United States","California CalCareers","https://calcareers.ca.gov/"]
].map(([country,name,url])=>Object.freeze({country,name,url})));
export function groupOfficialPortals(){
 const groups=new Map(),seen=new Set();
 for(const p of OFFICIAL_PORTALS){
  const u=new URL(p.url);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||seen.has(u.href))throw Error("official_portal_registry_invalid");
  seen.add(u.href);
  if(!groups.has(p.country))groups.set(p.country,[]);
  groups.get(p.country).push(p);
 }
 return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b));
}
