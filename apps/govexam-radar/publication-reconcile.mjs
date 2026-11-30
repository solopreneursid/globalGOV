// Conservative integration boundary for admitted, issuer-verified records.
// Cross-channel duplicates only when issuer, reference and evidence agree.
import {groupVerifiedDuplicates} from "./authority-registry.mjs";
export function reconcilePublicationCandidates(candidates,{now=Date.now(),maxAgeMs=6*3600000}={}){
 if(!Array.isArray(candidates)||candidates.length>10000||!Number.isSafeInteger(now)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<60000||maxAgeMs>24*3600000)throw Error("candidate_reconciliation_inputs");
 const current=[],excluded=[];
 for(const c of candidates){
  if(!c||typeof c.id!=="string"||typeof c.sourceId!=="string"||!c.row||c.row.source_id!==c.sourceId||c.row.source_ref!==c.reference||c.row.last_seen_at!==c.observedAt)throw Error("candidate_identity_mismatch");
  if(c.admitted!==true||c.row.life_status!=="open"||!Number.isSafeInteger(c.observedAt)||c.observedAt>now||now-c.observedAt>maxAgeMs||!Number.isFinite(Date.parse(c.row.closing_at))||Date.parse(c.row.closing_at)<=now){excluded.push(c.id);continue;}
  current.push(c);
 }
 const {retained,duplicates,quarantined}=groupVerifiedDuplicates(current);
 return {rows:retained.map(c=>c.row),duplicates:duplicates.map(c=>c.id),quarantined:quarantined.map(c=>c.id),excluded};
}
