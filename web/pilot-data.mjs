export const STORAGE_KEY = 'globalgov-nyc-pilot-v1';
export const MAX_SESSIONS = 99;
export const MAX_IMPORT_BYTES = 128 * 1024;
const YES_NO = new Set(['yes','no','unknown']);
const DEVICES = new Set(['phone','computer','tablet','unknown']);
const SEQUENCES = new Set(['ga-ob','gb-oa','oa-gb','ob-ga']);
const RECORD_KEYS = ['id','sequence','device','globalgov','official','issue','note','consent'];
const OUTCOME_KEYS = ['completed','route','evidence','help','seconds'];

function hasKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
}

function validOutcome(value) {
  return hasKeys(value,OUTCOME_KEYS) && ['completed','route','evidence','help'].every(key=>YES_NO.has(value[key])) &&
    (value.seconds === null || (Number.isInteger(value.seconds) && value.seconds >= 1 && value.seconds <= 3600));
}

export function validateRecord(record) {
  if (!hasKeys(record,RECORD_KEYS) || !/^P(0[1-9]|[1-9][0-9])$/.test(record.id || '') ||
      !SEQUENCES.has(record.sequence) || !DEVICES.has(record.device) || !validOutcome(record.globalgov) ||
      !validOutcome(record.official) || !YES_NO.has(record.issue) || typeof record.note !== 'string' ||
      record.note.length > 400 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(record.note) || record.consent !== true) {
    throw new Error('A session contains invalid or unsupported information.');
  }
  return record;
}

export function parsePilotData(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error('The pilot file is too large or unreadable.');
  let data;
  try { data=JSON.parse(text); } catch { throw new Error('The pilot file is not valid JSON.'); }
  if (!hasKeys(data,['schemaVersion','study','sessions']) || data.schemaVersion !== 1 || data.study !== 'nyc-pilot' ||
      !Array.isArray(data.sessions) || data.sessions.length > MAX_SESSIONS) throw new Error('This is not a supported NYC pilot file.');
  const ids=new Set();
  for (const record of data.sessions) {
    validateRecord(record);
    if (ids.has(record.id)) throw new Error('The pilot file contains duplicate participant codes.');
    ids.add(record.id);
  }
  return data.sessions;
}

export function encodePilotData(sessions) {
  const text=JSON.stringify({schemaVersion:1,study:'nyc-pilot',sessions},null,2);
  parsePilotData(text);
  return `${text}\n`;
}

export function mergePilotData(current, incoming) {
  parsePilotData(encodePilotData(current));
  parsePilotData(encodePilotData(incoming));
  const ids=new Set(current.map(record=>record.id));
  const additions=incoming.filter(record=>!ids.has(record.id));
  if (current.length + additions.length > MAX_SESSIONS) throw new Error('The combined pilot has too many sessions.');
  return { sessions:[...current,...additions], added:additions.length, skipped:incoming.length-additions.length };
}

export function summarizePilot(sessions) {
  parsePilotData(encodePilotData(sessions));
  return {
    recorded:sessions.length,
    completedBoth:sessions.filter(s=>s.globalgov.completed==='yes' && s.official.completed==='yes').length,
    globalgovUnassisted:sessions.filter(s=>s.globalgov.completed==='yes' && s.official.completed==='yes' && s.globalgov.route==='yes' && s.globalgov.evidence==='yes' && s.globalgov.help==='no').length,
    concerns:sessions.filter(s=>s.issue==='yes').length,
    issuesUnchecked:sessions.filter(s=>s.issue==='unknown').length,
  };
}
