const snapshotUrl='https://api.github.com/repos/solopreneursid/globalGOV/contents/board.json?ref=data%2Fboard-preview';
export const regionalSources={
  uk:{country:'United Kingdom',name:'Department for Education',jurisdiction:'England',label:'Official vacancy',attribution:'Contains public sector information licensed under the Open Government Licence v3.0 · Department for Education',credit:'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',host:'teaching-vacancies.service.gov.uk',path:/^\/jobs\/[^/]+$/},
  ca:{country:'Canada',name:'City of Edmonton',jurisdiction:'Alberta',label:'Official vacancy',attribution:'Contains information provided by the City of Edmonton under its Open Data Terms of Use. Selected factual fields.',credit:'https://data.edmonton.ca/d/7kmt-35ac',host:'recruitment.edmonton.ca',path:/^\/job\/CITYA000C\d+EXTERNALENUS\/[A-Za-z0-9-]+$/},
  au:{country:'Australia',name:'Queensland Government SmartJobs',jurisdiction:'Queensland',label:'Official vacancy',attribution:'State of Queensland · selected job facts · CC BY 3.0 AU',credit:'https://creativecommons.org/licenses/by/3.0/au/',host:'smartjobs.qld.gov.au',path:/^\/jobs\/QLD-[A-Za-z0-9-]+$/},
  nz:{country:'New Zealand',name:'Ministry of Justice',jurisdiction:'New Zealand',label:'Official vacancy',attribution:'© Crown Copyright · NZ Ministry of Justice · selected job facts · CC BY 4.0',credit:'https://www.justice.govt.nz/about-this-site/copyright/',host:'apply.justice.govt.nz',path:/^\/jobs\/MOJ-[A-Za-z0-9-]+$/},
  us:{country:'United States',name:'NYC Open Data / DCAS',jurisdiction:'New York City',label:'Official vacancy data record',attribution:'NYC Open Data / Department of Citywide Administrative Services · selected factual fields',credit:'https://www.nyc.gov/opendata/get-started/FAQs',host:'data.cityofnewyork.us',path:/^\/resource\/kpav-sd4t\.json$/},
  fr:{country:'France',name:'Ville de Tours',jurisdiction:'Centre-Val de Loire',label:'Employer’s application site',attribution:'Ville de Tours · Offres d’emploi · Licence Ouverte 2.0',credit:'https://data.tours-metropole.fr/explore/dataset/offres-emploi-tours/information/',host:'jobaffinity.fr',path:/^\/apply\/[a-z0-9]+(?:\/job)?\/?$/},
  de:{country:'Germany',name:'Karriere.NRW',jurisdiction:'North Rhine-Westphalia',label:'Official vacancy data record',attribution:'Land Nordrhein-Westfalen / Karriere.NRW · Datenlizenz Deutschland – Namensnennung 2.0 · Selected factual fields',credit:'https://www.govdata.de/dl-de/by-2-0',host:'api.karriere.nrw',path:/^\/v1\.0\/opennrw\/stellenausschreibungen\/[a-f0-9-]{36}\/$/},
  in:{country:'India',name:'Indian Council of Medical Research',jurisdiction:'Participating ICMR institutes',label:'Official advertisement (PDF)',attribution:'Indian Council of Medical Research · original recruitment notices',credit:'https://www.icmr.gov.in/employment-opportunities',host:'www.icmr.gov.in',path:/^\/icmrobject\/uploads\/Recruitment\/[a-z0-9_.-]+\.pdf$/i}
};
async function loadOtherRegions() {
  const response=await fetch(snapshotUrl,{headers:{Accept:'application/vnd.github.raw+json','User-Agent':'globalGOV-job-board'},redirect:'manual',signal:AbortSignal.timeout(6000),cf:{cacheTtlByStatus:{'200-299':300,'400-599':0},cacheEverything:true}});
  if(!response.ok) throw Error('regional_snapshot_unavailable');
  const body=await response.text();
  if(body.length>950000) throw Error('regional_snapshot_oversize');
  return JSON.parse(body);
}
async function loadArchive(file) {
  const branch=file==='queensland'?'data%2Fqueensland-preview':'data%2Fboard-preview';
  const url=snapshotUrl.replace('board.json?ref=data%2Fboard-preview',file+'.base64?ref='+branch);
  const response=await fetch(url,{headers:{Accept:'application/vnd.github.raw+json','User-Agent':'globalGOV-job-board'},redirect:'manual',signal:AbortSignal.timeout(8000),cf:{cacheTtlByStatus:{'200-299':300,'400-599':0},cacheEverything:true}});
  if(!response.ok) throw Error('teaching_archive_unavailable');
  const encoded=await response.text();
  if(encoded.length>950000) throw Error('teaching_archive_oversize');
  const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let size=0,text='';
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(;;){
    const {value,done}=await reader.read();
    if(done) break;
    size+=value.byteLength;
    if(size>16000000){await reader.cancel();throw Error('teaching_catalogue_oversize');}
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}
export async function loadRegional(country='') {
  const [other,uk,au]=await Promise.all([
    country==='United Kingdom'?{}:loadOtherRegions().catch(()=>({})),
    !country||country==='United Kingdom'?loadArchive('teaching').catch(()=>null):null,
    !country||country==='Australia'?loadArchive('queensland').catch(()=>null):null
  ]);
  return {...other,...(uk?{uk}:{}),...(au && au.checkedAt<=Date.now() && Date.now()-au.checkedAt<36*3600000?{au}:{})};
}
export const withdrawnTitle=title=>/\b(?:vacancy|position|advertisement)\s+(?:has\s+been\s+|is\s+)?(?:withdrawn|cancelled|canceled)\b/i.test(title);
export function queenslandDestination(url) {
  if(url.origin!=='https://smartjobs.qld.gov.au'||url.username||url.password||url.hash) return false;
  if(!url.search) return regionalSources.au.path.test(url.pathname);
  return url.pathname==='/jobtools/jncustomsearch.viewFullSingle' &&
    /^\?in_organid=14904&in_jnCounter=\d{1,12}$/.test(url.search);
}
export function selectRegional(packets,{country,region,q},now) {
  const notices=[],sources=[];
  for(const [key,s] of Object.entries(regionalSources).sort(([a],[b])=>Number(a==='uk')-Number(b==='uk'))){
    if(country && s.country!==country) continue;
    const p=packets?.[key];
    if(!p||!Number.isSafeInteger(p.checkedAt)||p.checkedAt>now||now-p.checkedAt>=36*3600000||!Array.isArray(p.rows)||p.rows.length>(key==='uk'?25000:key==='us'?5000:key==='de'?300:key==='au'?6000:100))continue;
    sources.push({...s,id:key,checkedAt:p.checkedAt});
    for(const row of p.rows) {
      if(!(Date.parse(row.closingAt)>now)||!row.title||!row.employer)continue;
      if (withdrawnTitle(row.title)) continue;
      const lastSeenAt=key==='au' && row.observedAt!==undefined ? row.observedAt : p.checkedAt;
      if(!Number.isSafeInteger(lastSeenAt)||lastSeenAt>now||now-lastSeenAt>=36*3600000) continue;
      let u;
      try{u=new URL(row.sourceUrl);}catch{continue;}
      if(key==='au' ? !queenslandDestination(u) : u.protocol!=='https:'||u.username||u.password||u.port||(key==='us'?(!/^\d{1,12}$/.test(row.id)||u.search!=='?job_id='+row.id+'&posting_type=External'):u.search)||u.hash||u.hostname!==s.host||!s.path.test(u.pathname))continue;
      if(region && String(row.region).toLowerCase()!==region.toLowerCase())continue;
      if(q && ![row.title,row.employer,row.location,row.region].join(' ').toLowerCase().includes(q.toLowerCase()))continue;
      notices.push({...row,country:s.country,sourceId:key,lastSeenAt,destination:s.label});
    }
  }
  return {notices,sources};
}
