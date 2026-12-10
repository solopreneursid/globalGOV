import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {toNrwPreviewRow, verifyNrwDetail} from './nrw-preview.mjs';
import {probeNrw} from './germany-nrw-probe.mjs';
import {sourceRights} from './source-rights.mjs';
import {buildIcmrPreview} from './icmr-preview.mjs';
import {governmentCareers,edmontonCareers} from './board-government-careers.mjs';
import {fetchNycSnapshot,NYC_SOURCE} from './nyc-feed.mjs';
import {sourceAutomationPolicy,fetchOfficialSource} from './source-connectors.mjs';

const toursResource='6883453b-855e-4d77-b6ac-e2f5add7a630';
async function toursJson(url) {
  const target=new URL(url);
  const source={id:'fr-tours',url};
  const policy={sourceId:source.id,host:target.host,automatedCollectionEnabled:true,automationStatus:'municipal_open_data',allowedPaths:[target.pathname],allowedContentTypes:['application/json']};
  const result=await fetchOfficialSource({source,policyOverride:policy,maxBytes:1500000});
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.bytes));
}
export function toursRows(data,now) {
  if(!Array.isArray(data.results)||!Number.isInteger(data.total_count)||data.total_count!==data.results.length||data.total_count>100) throw Error('incomplete_tours_dataset');
  const rows=[];
  const ids=new Set();
  for(const r of data.results) {
    if(r.status!=='open'||r.intranet!=='Non'||r.organisation_name!=='Ville de Tours'||r.country!=='FR') continue;
    const day=r.scheduled_end_date;
    if(!/^20\d\d-\d\d-\d\d$/.test(day)) continue;
    const utc=Date.parse(day+'T00:00:00Z');
    if(!Number.isFinite(utc)||new Date(utc).toISOString().slice(0,10)!==day) continue;
    // Midnight at UTC+2 is a conservative cutoff in France in both summer and winter.
    const hideAt=utc-7200000;
    if(hideAt<=now) continue;
    const link=new URL(r.apply_web_url);
    if(link.origin!=='https://jobaffinity.fr'||link.username||link.password||!/^\/apply\/[a-z0-9]+(?:\/job)?\/?$/.test(link.pathname)) throw Error('unrecognized_employer_destination');
    if(!/^\d{1,15}$/.test(String(r.id))||ids.has(String(r.id))||typeof r.title!=='string'||!r.title.trim()||r.title.length>250) throw Error('invalid_tours_record');
    ids.add(String(r.id));
    rows.push({id:String(r.id),title:r.title,employer:'Ville de Tours',region:'Centre-Val de Loire',location:r.town||'Tours',sourceUrl:link.origin+link.pathname,closingAt:new Date(hideAt).toISOString(),closingDate:day});
  }
  return rows;
}
async function tours(now) {
  const metadata=await toursJson('https://www.data.gouv.fr/api/1/datasets/offres-demploi-tours/');
  const resource=metadata.resources?.find(r=>r.id===toursResource);
  const updated=Date.parse(resource?.last_modified);
  if(metadata.organization?.name!=='Ville de Tours'||metadata.license!=='lov2'||!Number.isFinite(updated)||updated>now||now-updated>14*86400000) throw Error('tours_metadata_unconfirmed');
  const table=await toursJson('https://tabular-api.data.gouv.fr/api/resources/'+toursResource+'/data/?page_size=100');
  if(table.links?.next||table.meta?.page!==1||!Array.isArray(table.data))throw Error('incomplete_tours_dataset');
  return toursRows({total_count:table.meta.total,results:table.data.map(r=>({
    id:r.id,title:r.Titre,town:r.Commune,status:r.Status,intranet:r.intranet===false?'Non':'Unknown',country:r.Pays,
    organisation_name:r["Nom de l'organisation"],scheduled_end_date:r['Date de fin'],apply_web_url:r['url pour postuler']
  }))},now);
}
function mapped(result) {
  if (!result.rows.length) {
    const usage = result.usage;
    if (usage.observed === 0) throw Error('no_open_candidates_observed');
    if (usage.eligible === 0) throw Error('no_eligible_advertisements');
    throw Error(usage.errors?.[0] || 'no_verified_details');
  }
  if (!result.sourceHealthy || result.usage.detailVerified !== result.rows.length) throw Error('no_verified_details');
  return result.rows.map(r=>({id:r.source_ref,title:r.title,employer:r.employer,region:r.source_id==='de-nrw-public-jobs'?'North Rhine-Westphalia':r.region,location:r.region,sourceUrl:r.source_page,closingAt:r.closing_at,closingDate:r.closing_date}));
}
// Reuse detail evidence only while the vacancy is still present with the same
// fields in the fresh NRW index. Missing or changed entries drop immediately.
export async function nrwRows(candidates, previous, now, verify=verifyNrwDetail, budget=24) {
  const cached=new Map((previous?.rows ?? []).map(row=>[row.id,row]));
  const rows=[], pending=[];
  for(const candidate of candidates.slice(0,300)) {
    if(candidate.region.length>120) continue;
    const verified=toNrwPreviewRow(candidate,now);
    const row={id:verified.source_ref,title:verified.title,employer:verified.employer,
      region:'North Rhine-Westphalia',location:verified.region,sourceUrl:verified.source_page,
      closingAt:verified.closing_at,closingDate:verified.closing_date};
    const old=cached.get(row.id);
    if(old && Number.isSafeInteger(old.detailCheckedAt) && old.detailCheckedAt<=now &&
      now-old.detailCheckedAt<24*3600000 && Object.keys(row).every(k=>row[k]===old[k])) {
      rows.push({...row,detailCheckedAt:old.detailCheckedAt});
    } else {
      pending.push({row,candidate});
    }
  }
  for (const {row,candidate} of pending.slice(0,budget)) {
    try { await verify(candidate); }
    catch(error) {
      if (/^(?:nrw_detail_mismatch|source_http_(?:404|410))$/.test(error.message)) continue;
      throw error;
    }
    rows.push({...row,detailCheckedAt:now});
  }
  return rows;
}
async function germany(previous,now) {
  if(!sourceRights('de-nrw-public-jobs')?.commercialReuseApprovedForCurrentFields) throw Error('nrw_policy');
  const index=await probeNrw({now,maxPages:8});
  return nrwRows(index.rows,previous,now);
}
export async function refreshRegional(previous={},now=Date.now()) {
  const sources={
    ca:()=>edmontonCareers(now),
    au:()=>governmentCareers('au',now),
    nz:()=>governmentCareers('nz',now),
    us:async()=>{
      const policy=sourceAutomationPolicy(NYC_SOURCE);
      if (!policy?.commercialReuseApproved) throw Error('nyc_policy_unconfirmed');
      const result=await fetchNycSnapshot({policy,now});
      return result.rows.map(r=>({id:r.sourceRef,title:r.title,employer:r.employer,region:'New York City',location:'New York City',sourceUrl:r.sourcePage,closingAt:r.closingAt,closingDate:r.closingDate}));
    },
    fr:()=>tours(now),de:()=>germany(previous.de,now),in:async()=>mapped(await buildIcmrPreview({now,maxDetails:12}))};
  const packets={};
  await Promise.all(Object.entries(sources).map(async([key,collect])=>{
    try{
      const rows=await collect();
      // A complete municipal snapshot can legitimately withdraw its last vacancy.
      packets[key]={checkedAt:now,attemptedAt:now,status:'ok',rows};
    } catch(error) {
      const old=previous[key];
      packets[key]={checkedAt:old?.checkedAt??0,rows:old?.rows??[],attemptedAt:now,status:'unavailable',reason:String(error.message).replace(/[^a-zA-Z0-9_]/g,'_').slice(0,80)};
    }
  }));
  return packets;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const path=process.argv[2];
  let previous={};
  try{previous=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  const data=await refreshRegional(previous);
  const json=JSON.stringify(data)+'\n';
  if(Buffer.byteLength(json)>950000) throw Error('regional_snapshot_oversize');
  await writeFile(path,json);
  console.log(Object.fromEntries(Object.entries(data).map(([key,p])=>[key,{status:p.status,count:p.rows.length,reason:p.reason}])));
}
