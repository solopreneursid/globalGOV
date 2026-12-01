// Backups stay on the device. Reject malformed or future formats before changing storage.
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const HEX = /^[a-f0-9]{64}$/;
const ID = /^nyc-jobs:(\d{1,30})$/;
const FIELDS = ['deadline','qualifications','residency','application','role','location','employment','pay','description'];
const FULL = ['qualifications','residency','description','application'];
const STATES = new Set(['saved','applied','assessment','finished']);
const CHECKS = new Set(['unanswered','yes','no','unsure']);
const ASSESSMENTS = new Set(['unknown','appears_yes','appears_no','interpretation']);

function invalid(message) { throw new Error(message); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid('The backup contains an unsupported field or value.');
}
function text(value, max, fallback = '') {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > max) invalid('The backup contains an invalid or oversized value.');
  return value;
}
function signatures(value, fields) {
  keys(value,fields);
  if (Object.keys(value).length !== fields.length || fields.some(key => !HEX.test(value[key] || ''))) invalid('The backup contains invalid change-tracking information.');
  return Object.fromEntries(fields.map(key => [key,value[key]]));
}
function safeBaseline(value) {
  if (value === null || value === undefined) return null;
  keys(value,['sourceId','sourceVersion','contentHash','signatures','fullTextSignatures','deadlineDate','deadlineRaw','evidenceUrl','applyUrl']);
  if (value.sourceId !== 'nyc-jobs' || typeof value.sourceVersion !== 'string' || value.sourceVersion.length > 100 || !Number.isFinite(Date.parse(value.sourceVersion)) || !HEX.test(value.contentHash || '')) invalid('The backup contains invalid change-tracking information.');
  const deadlineDate = value.deadlineDate == null ? null : text(value.deadlineDate,10);
  if (deadlineDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) invalid('The backup contains an invalid source date.');
  return {
    sourceId:'nyc-jobs', sourceVersion:value.sourceVersion, contentHash:value.contentHash,
    signatures:signatures(value.signatures,FIELDS),
    fullTextSignatures:value.fullTextSignatures == null ? null : signatures(value.fullTextSignatures,FULL),
    deadlineDate, deadlineRaw:text(value.deadlineRaw,150),
    evidenceUrl:text(value.evidenceUrl,1000), applyUrl:text(value.applyUrl,1000),
  };
}
function safeEntry(id, value) {
  const match = typeof id === 'string' && ID.exec(id);
  if (!match) invalid('The backup contains an unsupported opportunity identifier.');
  keys(value,['title','organization','reference','sourceId','stage','check','assessments','note','baseline']);
  const reference = text(value.reference,30,match[1]);
  const sourceId = text(value.sourceId,30,'nyc-jobs');
  if (reference !== match[1] || sourceId !== 'nyc-jobs') invalid('The backup contains an inconsistent opportunity reference.');
  const stage = text(value.stage,30,'saved');
  if (!STATES.has(stage)) invalid('The backup contains an unsupported application stage.');
  const assessments = value.assessments === undefined ? {} : value.assessments;
  keys(assessments,['qualifications','residency']);
  for (const choice of Object.values(assessments)) if (!ASSESSMENTS.has(choice)) invalid('The backup contains an unsupported self-assessment.');
  const result = {
    title:text(value.title,300), organization:text(value.organization,300), reference, sourceId,
    stage, assessments:{...assessments}, note:text(value.note,2000), baseline:safeBaseline(value.baseline),
  };
  if (value.check !== undefined) {
    if (!CHECKS.has(value.check)) invalid('The backup contains an unsupported older self-assessment.');
    result.check = value.check;
  }
  return result;
}
function safeList(value) {
  if (!object(value)) invalid('The backup does not contain a valid saved list.');
  const entries = Object.entries(value);
  if (entries.length > MAX_ENTRIES) invalid('The backup contains too many saved opportunities.');
  return Object.fromEntries(entries.map(([id,entry]) => [id,safeEntry(id,entry)]));
}
function size(textValue) {
  return new TextEncoder().encode(textValue).byteLength;
}

export function createListBackup(saved, now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.valueOf())) invalid('The backup date is invalid.');
  const body = JSON.stringify({format:'globalgov-career-list',version:1,exportedAt:now.toISOString(),entries:safeList(saved)},null,2);
  if (size(body + '\n') > MAX_BACKUP_BYTES) invalid('Your list is too large for a single backup file.');
  return body + '\n';
}

export function mergeListBackup(existing, body) {
  if (typeof body !== 'string' || size(body) > MAX_BACKUP_BYTES) invalid('Choose a backup file smaller than 5 MiB.');
  let backup;
  try { backup = JSON.parse(body); } catch { invalid('This file is not a valid globalGOV backup.'); }
  keys(backup,['format','version','exportedAt','entries']);
  if (backup.format !== 'globalgov-career-list' || backup.version !== 1 || typeof backup.exportedAt !== 'string' || !Number.isFinite(Date.parse(backup.exportedAt))) invalid('This backup format is not supported.');
  const incoming = safeList(backup.entries);
  // Preserve current entries exactly; they may include newer notes and assessments.
  if (!object(existing)) invalid('The current list cannot be read.');
  const merged = {...existing};
  let added = 0, skipped = 0;
  for (const [id,entry] of Object.entries(incoming)) {
    if (Object.hasOwn(merged,id)) { skipped++; continue; }
    Object.defineProperty(merged,id,{value:entry,enumerable:true,writable:true,configurable:true});
    added++;
  }
  return {saved:merged,added,skipped};
}
