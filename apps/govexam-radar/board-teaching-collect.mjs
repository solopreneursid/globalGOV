import {writeFile,rename} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {boundedOfficialFetch,parseOfficialFeed,DFE_SOURCE} from './official-feed.mjs';
import {sourceRights} from './source-rights.mjs';

export async function scanTeaching(fetchPage=boundedOfficialFetch, now=Date.now()) {
  if(!sourceRights(DFE_SOURCE.id)?.commercialReuseApprovedForCurrentFields) throw Error('teaching_source_unapproved');
  const first=await fetchPage(1);
  if(first.error) throw Error(first.error);
  const {count,totalPages}=first.payload?.meta??{};
  if(!Number.isSafeInteger(count)||count<0||count>25000||!Number.isSafeInteger(totalPages)||totalPages<0||totalPages>250) throw Error('teaching_page_budget');
  const byUrl=new Map(), conflicts=new Set(), pageSignatures=new Set();
  let received=0;
  function accept(result,page) {
    const p=result.payload;
    if(result.error) throw Error(result.error);
    if(p?.links?.self!==DFE_SOURCE.api+'?page='+page || !Number.isSafeInteger(p.meta?.totalPages) || Math.abs(p.meta.totalPages-totalPages)>1) throw Error('teaching_page_identity');
    const parsed=parseOfficialFeed(p,now);
    const signature=JSON.stringify(p.data.map(job=>job?.url));
    if(pageSignatures.has(signature) || (page<totalPages && !parsed.received)) throw Error('teaching_repeated_or_empty_page');
    pageSignatures.add(signature);
    received+=parsed.received;
    for(const job of parsed.valid) {
      const u=new URL(job.sourcePage);
      if(u.username||u.password||u.port||!/^\/jobs\/[^/]+$/.test(u.pathname)||!job.publishedAt||Date.parse(job.publishedAt)>now) continue;
      const row={title:job.title,employer:job.employer,region:job.region,sourceUrl:job.sourcePage,closingAt:job.closingAt,publishedAt:job.publishedAt};
      if(conflicts.has(row.sourceUrl)) continue;
      const prior=byUrl.get(row.sourceUrl);
      if(prior && JSON.stringify(prior)!==JSON.stringify(row)) {
        conflicts.add(row.sourceUrl);
        byUrl.delete(row.sourceUrl);
      } else byUrl.set(row.sourceUrl,row);
    }
  }
  accept(first,1);
  for(let page=2; page<=totalPages; page+=3) {
    const batch=Array.from({length:Math.min(3,totalPages-page+1)},(_,i)=>fetchPage(page+i));
    for(const [i,result] of (await Promise.all(batch)).entries()) accept(result,page+i);
  }
  const rows=[...byUrl.values()];
  if(Math.abs(received-count)>100 || (count && !rows.length)) throw Error('teaching_incomplete');
  rows.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||a.sourceUrl.localeCompare(b.sourceUrl));
  return {checkedAt:now,attemptedAt:now,status:'ok',received,rows};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dest=process.argv[2];
  const packet=await scanTeaching();
  const data=gzipSync(JSON.stringify(packet)).toString('base64');
  if(data.length>950000) throw Error('teaching_archive_budget');
  await writeFile(dest+'.tmp',data);
  await rename(dest+'.tmp',dest);
  console.log({received:packet.received,publishable:packet.rows.length,bytes:data.length});
}
