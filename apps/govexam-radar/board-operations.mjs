// Runs behind the private origin's /internal/* ingress rule.
import {serveOfficialNotices,servePublicIngestionStatus} from './official-feed.mjs';
import {portablePublicationContext} from './worker.js';

export async function boardOperations(db,env) {
  const policy=await portablePublicationContext(env);
  const [statusResponse,backup,incidents]=await Promise.all([
    servePublicIngestionStatus(db,policy),
    db.prepare('SELECT finished_at,archive_verified_at,restore_verified_at,document_restore_verified_at,CASE WHEN local_sha256=remote_sha256 AND remote_sha256 IS NOT NULL THEN 1 ELSE 0 END AS offsite_copy_matches FROM backup_runs WHERE state=? ORDER BY finished_at DESC LIMIT 1').bind('ok').first(),
    db.prepare('SELECT component,severity,event_code,occurred_at FROM system_health_events WHERE resolved_at IS NULL ORDER BY occurred_at DESC LIMIT 20').all()
  ]);
  if(!statusResponse.ok) throw Error('source_status_unavailable');
  const status=await statusResponse.json();
  const sources=await Promise.all(status.automation.sources.map(async source=>{
    const params=new URLSearchParams({source:source.sourceId,limit:'1'});
    const res=await serveOfficialNotices(db,params,'approved_staging',policy,{latestUkPage:true});
    if(!res.ok&&res.status!==403)throw Error('source_count_unavailable');
    const count=res.ok?(await res.json()).total:0;
    const last=status.latest.find(x=>x.sourceId===source.sourceId);
    return {authority:source.sourceId,activeListings:count,lastSuccessfulRefresh:source.lastSuccessfulScheduledAt,latestError:last?.errorCode??null,impact:count?'Vacancies available':'Official portal only'};
  }));
  return {checkedAt:new Date().toISOString(),sources,backup:backup??null,openIncidents:incidents.results};
}
