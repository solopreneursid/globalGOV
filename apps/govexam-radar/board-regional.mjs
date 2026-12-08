const snapshotUrl='https://api.github.com/repos/solopreneursid/globalGOV/contents/board.json?ref=data%2Fboard-preview';
export const regionalSources={
  fr:{country:'France',name:'Ville de Tours',jurisdiction:'Centre-Val de Loire',label:'Employer’s application site',attribution:'Ville de Tours · Offres d’emploi · Licence Ouverte 2.0',credit:'https://data.tours-metropole.fr/explore/dataset/offres-emploi-tours/information/',host:'jobaffinity.fr',path:/^\/apply\/[a-z0-9]+(?:\/job)?\/?$/},
  de:{country:'Germany',name:'Karriere.NRW',jurisdiction:'North Rhine-Westphalia',label:'Official vacancy data record',attribution:'Land Nordrhein-Westfalen / Karriere.NRW · Datenlizenz Deutschland – Namensnennung 2.0 · Selected factual fields',credit:'https://www.govdata.de/dl-de/by-2-0',host:'api.karriere.nrw',path:/^\/v1\.0\/opennrw\/stellenausschreibungen\/[a-f0-9-]{36}\/$/},
  in:{country:'India',name:'Indian Council of Medical Research',jurisdiction:'Participating ICMR institutes',label:'Official advertisement (PDF)',attribution:'Indian Council of Medical Research · original recruitment notices',credit:'https://www.icmr.gov.in/employment-opportunities',host:'www.icmr.gov.in',path:/^\/icmrobject\/uploads\/Recruitment\/[a-z0-9_.-]+\.pdf$/i}
};
export async function loadRegional() {
  const response=await fetch(snapshotUrl,{headers:{Accept:'application/vnd.github.raw+json','User-Agent':'globalGOV-job-board'},redirect:'manual',signal:AbortSignal.timeout(6000),cf:{cacheTtlByStatus:{'200-299':300,'400-599':0},cacheEverything:true}});
  if(!response.ok) throw Error('regional_snapshot_unavailable');
  const body=await response.text();
  if(body.length>150000) throw Error('regional_snapshot_oversize');
  return JSON.parse(body);
}
export function selectRegional(packets,{country,region,q},now) {
  const notices=[],sources=[];
  for(const [key,s] of Object.entries(regionalSources)){
    if(country && s.country!==country) continue;
    const p=packets?.[key];
    if(!p||!Number.isSafeInteger(p.checkedAt)||p.checkedAt>now||now-p.checkedAt>=36*3600000||!Array.isArray(p.rows)||p.rows.length>100)continue;
    sources.push({...s,id:key,checkedAt:p.checkedAt});
    for(const row of p.rows) {
      if(!(Date.parse(row.closingAt)>now)||!row.title||!row.employer)continue;
      let u;
      try{u=new URL(row.sourceUrl);}catch{continue;}
      if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.hostname!==s.host||!s.path.test(u.pathname))continue;
      if(region && String(row.region).toLowerCase()!==region.toLowerCase())continue;
      if(q && ![row.title,row.employer,row.location,row.region].join(' ').toLowerCase().includes(q.toLowerCase()))continue;
      notices.push({...row,country:s.country,sourceId:key,lastSeenAt:p.checkedAt,destination:s.label});
    }
  }
  return {notices,sources};
}
