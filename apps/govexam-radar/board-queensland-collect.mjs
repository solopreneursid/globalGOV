import {gzipSync,gunzipSync} from 'node:zlib';
import {readFile,rename,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {fetchOfficialSource} from './source-connectors.mjs';
import {queenslandDestination, withdrawnTitle} from './board-regional.mjs';

const host='smartjobs.qld.gov.au';
const endpoint='/jobtools/jncustomsearch.searchResults';
function plain(value) {
  return value.replace(/&(?:amp|quot|apos|nbsp|#39|#160);/gi,entity=>({
    '&amp;':'&','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' ','&#160;':' '
  })[entity.toLowerCase()]).replace(/\s+/g,' ').trim();
}

export function queenslandPage(html,offset,now) {
  if(!html.includes('creativecommons.org/licenses/by/3.0/au')) throw Error('queensland_source_identity');
  const heading=html.match(/Displaying search results([\s\S]{0,300}?)matching jobs/i);
  const range=heading?.[1].replace(/<[^>]*>/g,'').match(/(\d+)\s*(?:–|-|&ndash;|&#8211;)\s*(\d+)\s+of\s+([\d,]+)/i);
  if(!range) throw Error('queensland_range_missing');
  const [start,end,total]=[Number(range[1]),Number(range[2]),Number(range[3].replaceAll(',',''))];
  if(start!==offset+1 || end!==Math.min(offset+20,total) || total>6000) throw Error('queensland_range_changed');
  const rows=[],seen=[];
  const cards=[...html.matchAll(/<h3\b[^>]*>\s*<a\s+href=["']([^"']+)["'][^>]*>\s*<span class=["']result-title["']>([\s\S]*?)<\/span>\s*<\/a>/gi)];
  if(cards.length!==end-start+1) throw Error('queensland_card_count');
  for(let i=0;i<cards.length;i++){
    const [,href,label]=cards[i];
    const link=new URL(plain(href),'https://'+host+endpoint);
    if(!queenslandDestination(link)) continue;
    const sourceUrl=link.href;
    seen.push(sourceUrl);
    const fields=label.match(/^\s*<strong>([\s\S]+?)<\/strong>\s*,\s*([^<>]+?)\s*$/i);
    if(!fields) continue;
    const title=plain(fields[1]),employer=plain(fields[2]);
    if(!title || /[<>]/.test(title) || title.length>350 || employer.length>250 || withdrawnTitle(title)) continue;
    const body=html.slice(cards[i].index+cards[i][0].length,cards[i+1]?.index??html.length);
    const time=/<time\s+class=["']date-closes["']\s+datetime=["'](20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\+10:00)["']/i.exec(body)?.[1];
    if(!time || !(Date.parse(time)>now)) continue;
    const location=plain(/<strong class=["']locality["']>([^<>]+)<\/strong>/i.exec(body)?.[1]??'');
    rows.push({id:link.searchParams.get('in_jnCounter')??link.pathname.slice(6),title,employer,region:'Queensland',location,sourceUrl,closingDate:time.slice(0,10),closingAt:new Date(time).toISOString()});
  }
  return {rows,seen,total,end};
}

async function readPage(offset) {
  const url=new URL(endpoint,'https://'+host);
  url.search=new URLSearchParams({in_location:'',in_organid:'14904',...(offset?{in_pg:String(offset),in_nav:'next_set'}:{})});
  const source={id:'au-queensland',url:url.href};
  const result=await fetchOfficialSource({source,policyOverride:{sourceId:source.id,host,automatedCollectionEnabled:true,automationStatus:'official_employer_index',allowedPaths:[endpoint],allowedContentTypes:['text/html']},maxBytes:1500000});
  return new TextDecoder('utf-8',{fatal:true}).decode(result.bytes);
}
async function readReliablePage(offset) {
  for(let attempt=0;;attempt++){
    try {return await readPage(offset);}
    catch(error) {
      if(attempt===2 || !/fetch failed|timeout|source_http_5\d\d|robots_access_unconfirmed_5\d\d/i.test(error.message)) throw error;
      await new Promise(resolve=>setTimeout(resolve,(attempt+1)*5000));
    }
  }
}
export async function scanQueensland(read=readReliablePage,now=Date.now(),previous=null) {
  const ttl=12*3600000;
  const byUrl=new Map((previous?.rows??[]).filter(row=>now-row.observedAt<ttl && Date.parse(row.closingAt)>now).map(row=>[row.sourceUrl,row]));
  const resume=Number.isSafeInteger(previous?.cursor) && previous.cursor>0 && previous.cursor%20===0 &&
    previous.cycleStart<=now && now-previous.cycleStart<ttl;
  const cycleStart=resume?previous.cycleStart:now;
  let offset=0, next=resume?previous.cursor:20, total, pagesRead=0;
  for(;;){
    let page;
    try {page=queenslandPage(await read(offset),offset,now);}
    catch(error){
      if(!pagesRead) throw error;
      console.warn('Queensland scan interrupted at offset',offset,error.message);
      break;
    }
    total=page.total;
    for(const url of page.seen) byUrl.delete(url);
    for(const row of page.rows) byUrl.set(row.sourceUrl,{...row,observedAt:now});
    pagesRead++;
    if(offset%100===0) console.log('Queensland source offset',offset,'of',total);
    if(next>=total){
      // Every window was visited in this cycle. Discard previous-cycle rows.
      for(const [url,row] of byUrl) if(row.observedAt<cycleStart) byUrl.delete(url);
      offset=0;
      break;
    }
    offset=next;
    next+=20;
    // Publish usable progress promptly, continuing from this offset next time.
    if(!previous && pagesRead>=12) break;
  }
  return {status:offset?'partial':'ok',checkedAt:now,cycleStart,cursor:offset,received:total,rows:[...byUrl.values()]};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const file=process.argv[2];
  let previous;
  try {const encoded=await readFile(file,'utf8');previous=JSON.parse(gunzipSync(Buffer.from(encoded,'base64'),{maxOutputLength:16000000}).toString('utf8'));}
  catch(error){if(error.code!=='ENOENT') throw error;}
  const packet=await scanQueensland(readReliablePage,Date.now(),previous);
  const archive=gzipSync(JSON.stringify(packet)).toString('base64');
  if(archive.length>950000) throw Error('queensland_archive_budget');
  await writeFile(file+'.tmp',archive);
  await rename(file+'.tmp',file);
  console.log({received:packet.received,published:packet.rows.length});
}
