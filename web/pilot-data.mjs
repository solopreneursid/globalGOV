export const STORAGE_KEY = 'globalgov-nyc-pilot-v1';
export const MAX_SESSIONS = 99;
export const MAX_IMPORT_BYTES = 128 * 1024;
const YES_NO = new Set(['yes','no','unknown']);
const DEVICES = new Set(['phone','computer','tablet','unknown']);
const SEQUENCES = new Set(['ga-ob','gb-oa','oa-gb','ob-ga']);
const RECORD_KEYS = ['id','sequence','device','globalgov','official','issue','note','consent','tasks'];
const LEGACY_RECORD_KEYS = RECORD_KEYS.filter(key => key !== 'tasks');
const OUTCOME_KEYS = ['completed','route','evidence','help','seconds'];

function hasKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
}

function validOutcome(value) {
  return hasKeys(value,OUTCOME_KEYS) && ['completed','route','evidence','help'].every(key=>YES_NO.has(value[key])) &&
    (value.seconds === null || (Number.isInteger(value.seconds) && value.seconds >= 1 && value.seconds <= 3600));
}

function validDate(value) {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === value;
}
function validTasks(value) {
  return hasKeys(value,['a','b','checkedOn','sessionOn']) && ['a','b'].every(key=>value[key]===null || typeof value[key]==='string' && /^\d{1,30}$/.test(value[key])) &&
    (!value.a || !value.b || value.a !== value.b) && validDate(value.checkedOn) && validDate(value.sessionOn);
}
export function validateRecord(record) {
  if (record && Object.hasOwn(record,'minute')) {
    const m=record.minute;
    if (!hasKeys(record,[...RECORD_KEYS,'minute']) || !hasKeys(m,['source','employer','help','requirement','seconds']) ||
        ![m.source,m.employer].every(v=>v===null || typeof v==='string' && /^\d{1,30}$/.test(v)) ||
        !YES_NO.has(m.help) || !YES_NO.has(m.requirement) ||
        !(m.seconds===null || Number.isInteger(m.seconds) && m.seconds>=1 && m.seconds<=3600)) {
      throw new Error('The entry-level task contains invalid information.');
    }
  }
  if (!(hasKeys(record,RECORD_KEYS) || hasKeys(record,[...RECORD_KEYS,'minute'])) || !/^P(0[1-9]|[1-9][0-9])$/.test(record.id || '') ||
      !SEQUENCES.has(record.sequence) || !DEVICES.has(record.device) || !validOutcome(record.globalgov) ||
      !validOutcome(record.official) || !validTasks(record.tasks) || !YES_NO.has(record.issue) || typeof record.note !== 'string' ||
      record.note.length > 400 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(record.note) || record.consent !== true) {
    throw new Error('A session contains invalid or unsupported information.');
  }
  return record;
}

export function parsePilotData(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error('The pilot file is too large or unreadable.');
  let data;
  try { data=JSON.parse(text); } catch { throw new Error('The pilot file is not valid JSON.'); }
  if (!hasKeys(data,['schemaVersion','study','sessions']) || ![1,2,3,4].includes(data.schemaVersion) || data.study !== 'nyc-pilot' ||
      !Array.isArray(data.sessions) || data.sessions.length > MAX_SESSIONS) throw new Error('This is not a supported NYC pilot file.');
  const ids=new Set();
  const sessions=data.sessions.map(record=>{
    if (data.schemaVersion===1) {
      if (!hasKeys(record,LEGACY_RECORD_KEYS)) throw new Error('A session contains invalid or unsupported information.');
      return {...record,tasks:{a:null,b:null,checkedOn:null,sessionOn:null}};
    }
    if (data.schemaVersion===2) {
      if (record && Object.hasOwn(record,'minute')) {
    const m=record.minute;
    if (!hasKeys(record,[...RECORD_KEYS,'minute']) || !hasKeys(m,['source','employer','help','requirement','seconds']) ||
        ![m.source,m.employer].every(v=>v===null || typeof v==='string' && /^\d{1,30}$/.test(v)) ||
        !YES_NO.has(m.help) || !YES_NO.has(m.requirement) ||
        !(m.seconds===null || Number.isInteger(m.seconds) && m.seconds>=1 && m.seconds<=3600)) {
      throw new Error('The entry-level task contains invalid information.');
    }
  }
  if (!(hasKeys(record,RECORD_KEYS) || hasKeys(record,[...RECORD_KEYS,'minute'])) || !hasKeys(record.tasks,['a','b','checkedOn'])) throw new Error('A session contains invalid or unsupported information.');
      return {...record,tasks:{...record.tasks,sessionOn:null}};
    }
    if (data.schemaVersion===3 && !hasKeys(record,RECORD_KEYS)) throw new Error('Invalid version 3 session.');
    return record;
  });
  for (const record of sessions) {
    validateRecord(record);
    if (ids.has(record.id)) throw new Error('The pilot file contains duplicate participant codes.');
    ids.add(record.id);
  }
  return sessions;
}

export function encodePilotData(sessions) {
  const text=JSON.stringify({schemaVersion:sessions.some(s=>s && Object.hasOwn(s,'minute')) ? 4 : 3,study:'nyc-pilot',sessions},null,2);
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
  const accurateUnassisted = result => result.completed==='yes' && result.route==='yes' && result.evidence==='yes' && result.help==='no';
  const checkedOnSessionDay = s => Boolean(s.tasks.a && s.tasks.b && s.tasks.checkedOn && s.tasks.sessionOn && s.tasks.checkedOn===s.tasks.sessionOn);
  const comparable=sessions.filter(s=>checkedOnSessionDay(s) && accurateUnassisted(s.globalgov) && accurateUnassisted(s.official) && s.globalgov.seconds!==null && s.official.seconds!==null);
  return {
    recorded:sessions.length,
    completedBoth:sessions.filter(s=>s.globalgov.completed==='yes' && s.official.completed==='yes').length,
    globalgovUnassisted:sessions.filter(s=>s.globalgov.completed==='yes' && s.official.completed==='yes' && s.globalgov.route==='yes' && s.globalgov.evidence==='yes' && s.globalgov.help==='no').length,
    decisionEligible:sessions.filter(s=>s.official.completed==='yes' && accurateUnassisted(s.globalgov) && checkedOnSessionDay(s)).length,
    concerns:sessions.filter(s=>s.issue==='yes').length,
    issuesUnchecked:sessions.filter(s=>s.issue==='unknown').length,
    taskContextMissing:sessions.filter(s=>!s.tasks.a || !s.tasks.b || !s.tasks.checkedOn || !s.tasks.sessionOn).length,
    taskDateMismatch:sessions.filter(s=>s.tasks.checkedOn && s.tasks.sessionOn && s.tasks.checkedOn!==s.tasks.sessionOn).length,
    timedPairs:comparable.length,
    globalgovFaster:comparable.filter(s=>s.globalgov.seconds<s.official.seconds).length,
    officialFaster:comparable.filter(s=>s.official.seconds<s.globalgov.seconds).length,
    tied:comparable.filter(s=>s.globalgov.seconds===s.official.seconds).length,
  };
}

export function minuteSuccess(m) {
  return Boolean(m && m.source && m.source===m.employer && m.requirement==='yes' &&
    m.help==='no' && m.seconds!==null && m.seconds<=60);
}
