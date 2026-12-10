import {fetchOfficialSource} from './source-connectors.mjs';
import {regionalSources} from './board-regional.mjs';

const lists = {
  au: '/jobtools/jncustomsearch.searchResults?in_location=&in_organid=14904',
  nz: '/jobtools/jncustomsearch.searchResults?in_jobDate=All&in_organid=18808'
};

async function fetchHtml(key, path) {
  const host = regionalSources[key].host;
  const url = new URL(path, 'https://' + host);
  const result = await fetchOfficialSource({
    source: {id:key,url:url.href}, maxBytes:1500000,
    policyOverride: {sourceId:key, host, automatedCollectionEnabled:true, automationStatus:'official_employer_index',
      allowedPaths:[url.pathname], allowedContentTypes:['text/html']}
  });
  return new TextDecoder('utf-8',{fatal:true}).decode(result.bytes);
}

async function readHtml(key,path) {
  try {
    return await fetchHtml(key,path);
  } catch(error) {
    const transient=error.message==='fetch failed' || error.name==='TimeoutError' ||
      /^(?:source_http_|robots_access_unconfirmed_)5\d\d$/.test(error.message);
    if(!transient) throw error;
    await new Promise(resolve=>setTimeout(resolve,5000));
    return fetchHtml(key,path);
  }
}

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function dayNumber(day) {
  if (!/^20\d\d-\d\d-\d\d$/.test(day)) return NaN;
  const time = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day) ? time : NaN;
}

export function governmentVacancy(key, path, html, now) {
  const source = regionalSources[key];
  if (!source.path.test(path)) return null;
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const job = JSON.parse(match[1]);
    if (job['@type'] !== 'JobPosting') continue;
    if (/\b(?:vacancy|position|advertisement)\s+(?:has\s+been\s+|is\s+)?(?:withdrawn|cancelled|canceled)\b/i.test(job.title)) return null;
    const ref = job.identifier?.value;
    const employer = job.hiringOrganization?.name;
    if (typeof ref !== 'string' || ref.replaceAll('/','-') !== path.slice(6) ||
        ![job.title,employer].every(s=>typeof s==='string' && s.trim() && s.length<=250 && !/[<>]/.test(s))) continue;
    if (key==='nz' && employer!=='NZ Ministry of Justice') continue;
    if (key==='au' && !/creativecommons.org\/licenses\/by\/3.0\/au/i.test(html)) continue;
    const start = dayNumber(job.datePosted);
    const end = dayNumber(job.validThrough);
    const offset = key==='au' ? 10 : 13;
    const cutoff = end - offset * 3600000;
    if (!(start <= now + offset*3600000 && end >= start && cutoff > now)) continue;
    // Exclude an advertisement whose own application instructions give another date.
    const dates = String(job.description).matchAll(/applications?\s+close(?:s)?(?:\s+on)?\s+(?:\w+day[, ]+)?(\d{1,2})\s+([a-z]{3,9})\s+(20\d{2})/gi);
    if ([...dates].some(([,d,m,y])=>y+'-'+String(months.indexOf(m.slice(0,3).toLowerCase())+1).padStart(2,'0')+'-'+d.padStart(2,'0')!==job.validThrough)) continue;
    const place = key==='au'
      ? /<th>Workplace Location<\/th>\s*<td>([^<>]{1,150})<\/td>/i.exec(html)?.[1]
      : /<h1[^>]*>[^<>|]+\|\s*([^<>|]{1,150})<\/h1>/i.exec(html)?.[1];
    return {id:ref,title:job.title,employer,region:key==='au'?'Queensland':place?.trim()||'',location:place?.trim()||'',sourceUrl:'https://'+source.host+path,closingAt:new Date(cutoff).toISOString(),closingDate:job.validThrough};
  }
  return null;
}

export async function governmentCareers(key, now) {
  const index=await readHtml(key,lists[key]);
  const paths = new Set();
  for (const [,path] of index.matchAll(/\bhref=["'](\/jobs\/[^"'?#]+)["']/gi)) {
    if (regionalSources[key].path.test(path)) paths.add(path);
  }
  const rows = [];
  for (const path of [...paths].slice(0,40)) {
    try {
      const row = governmentVacancy(key,path,await readHtml(key,path),now);
      if (row) rows.push(row);
    } catch (error) {
      if (!/^source_http_(?:404|410)$/.test(error.message)) throw error;
    }
  }
  if (!rows.length) throw Error('no_verified_employer_details');
  return rows;
}

async function edmontonJson(path) {
  const host='data.edmonton.ca';
  const result=await fetchOfficialSource({source:{id:'ca-edmonton',url:'https://'+host+path},
    policyOverride:{sourceId:'ca-edmonton',host,automatedCollectionEnabled:true,automationStatus:'municipal_open_data',allowedPaths:[path],allowedContentTypes:['application/json']},
    maxBytes:500000});
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.bytes));
}

export async function edmontonCareers(now) {
  const id='7kmt-35ac';
  const metadata=await edmontonJson('/api/views/'+id);
  const updated=metadata.rowsUpdatedAt*1000;
  if (metadata.id!==id || metadata.attribution!=='City of Edmonton' || !Number.isSafeInteger(updated) || updated>now || now-updated>86400000) throw Error('edmonton_snapshot_unconfirmed');
  const jobs=await edmontonJson('/resource/'+id+'.json');
  if (!Array.isArray(jobs)||jobs.length>=1000) throw Error('edmonton_snapshot_incomplete');
  const rows=[];
  for(const job of jobs.filter(r=>r.country==='Canada' && r.company==='City Of Edmonton' && r.province==='Alberta' && /^\d+$/.test(r.reqid)).sort((a,b)=>b.posted_date.localeCompare(a.posted_date)).slice(0,40)) {
    const u=new URL(job.url);
    const ref='CITYA000C'+job.reqid+'EXTERNALENUS';
    if(job.reference_number!==ref || u.origin!=='https://recruitment.edmonton.ca' || !regionalSources.ca.path.test(u.pathname) || u.pathname.split('/')[2]!==ref || typeof job.title!=='string' || !job.title.trim() || job.title.length>250) continue;
    let html;
    try {
      html=await readHtml('ca',u.pathname);
    } catch (error) {
      if (/^source_http_(?:404|410)$/.test(error.message)) continue;
      throw error;
    }
    if(!html.includes(ref)) continue;
    const dates=new Set();
    for(const [,m,d,y] of html.matchAll(/Closing Date:\s*(?:<[^>]+>\s*)*([a-z]{3})\s+(\d{1,2}),\s+(20\d{2})/gi)){
      dates.add(y+'-'+String(months.indexOf(m.toLowerCase())+1).padStart(2,'0')+'-'+d.padStart(2,'0'));
    }
    if(dates.size!==1) continue;
    const [closingDate]=dates;
    const cutoff=dayNumber(closingDate)+6*3600000;
    if(!(cutoff>now)) continue;
    rows.push({id:job.reqid,title:job.title,employer:'City of Edmonton',region:'Alberta',location:job.city,sourceUrl:u.origin+u.pathname,closingDate,closingAt:new Date(cutoff).toISOString()});
  }
  if(!rows.length) throw Error('no_verified_edmonton_details');
  return rows;
}
