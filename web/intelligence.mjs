const CHANGE_LABELS = Object.freeze({
  deadline: 'Date', qualifications: 'Qualifications', residency: 'Residency',
  application: 'Application guidance', role: 'Role or organization', location: 'Location',
  employment: 'Working pattern', pay: 'Pay', description: 'Role description',
});
const allowedEmployment = new Set(['','Full-time','Part-time']);
const FULL_TEXT_GROUPS = ['qualifications','residency','description','application'];

function validFullTextSignatures(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === FULL_TEXT_GROUPS.length && FULL_TEXT_GROUPS.every(key => /^[a-f0-9]{64}$/.test(value[key] || '')));
}

function cleanText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0,limit) : '';
}
function fold(value) {
  return cleanText(value,500).normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ');
}
export function normalizePreferences(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) input = {};
  const employment = cleanText(input.employment,30);
  return {
    interests: cleanText(input.interests,200),
    location: cleanText(input.location,100),
    employment: allowedEmployment.has(employment) ? employment : '',
  };
}
export function hasPreferences(input) {
  const p = normalizePreferences(input);
  return Boolean(p.interests || p.location || p.employment);
}
export function rankOpportunity(record, input) {
  const p = normalizePreferences(input);
  const terms = [...new Set(p.interests.split(',').map(fold).filter(Boolean))].slice(0,8);
  const fields = [['title',4,'Role'],['category',2,'Category'],['organization',1,'Organization']];
  let score = 0;
  const matched = new Set();
  for (const term of terms) {
    for (const [key, weight, label] of fields) if (fold(record?.[key]).includes(term)) { score += weight; matched.add(label); }
  }
  if (p.location && [record?.location,record?.jurisdiction,record?.country].some(value => fold(value).includes(fold(p.location)))) { score += 3; matched.add('Location'); }
  if (p.employment && record?.employment === p.employment) { score += 2; matched.add('Working pattern'); }
  return { score, matched:[...matched] };
}
export function makeBaseline(record, source) {
  if (!record || !source || source.id !== record.sourceId || !Number.isFinite(Date.parse(source.sourceVersion)) || !/^[a-f0-9]{64}$/.test(record.contentHash || '')) return null;
  const signatures = record.signatures;
  if (!signatures || typeof signatures !== 'object' || Object.keys(CHANGE_LABELS).some(key => !/^[a-f0-9]{64}$/.test(signatures[key] || ''))) return null;
  return { sourceId:record.sourceId, sourceVersion:source.sourceVersion, contentHash:record.contentHash,
    signatures:{...signatures}, fullTextSignatures:validFullTextSignatures(record.fullTextSignatures) ? Object.fromEntries(FULL_TEXT_GROUPS.map(key => [key,record.fullTextSignatures[key]])) : null,
    deadlineDate:record.deadlineDate || null, deadlineRaw:record.deadlineRaw || '',
    evidenceUrl:record.evidenceUrl || '', applyUrl:record.applyUrl || '' };
}
export function compareWithBaseline(saved, record, source) {
  const previous = saved?.baseline;
  if (!previous) return {state:'untracked',fields:[]};
  if (!previous.signatures || typeof previous.signatures !== 'object' || Object.keys(CHANGE_LABELS).some(key => !/^[a-f0-9]{64}$/.test(previous.signatures[key] || '')) || !/^[a-f0-9]{64}$/.test(previous.contentHash || '')) return {state:'untracked',fields:[]};
  const current = makeBaseline(record,source);
  if (!current || current.sourceId !== previous.sourceId || !Number.isFinite(Date.parse(previous.sourceVersion))) return {state:'unavailable',fields:[]};
  const earlier = Date.parse(current.sourceVersion) < Date.parse(previous.sourceVersion);
  if (earlier) return {state:'older',fields:[]};
  const fields = Object.keys(CHANGE_LABELS).filter(key => previous.signatures?.[key] !== current.signatures[key]);
  const previousFull = validFullTextSignatures(previous.fullTextSignatures);
  const currentFull = validFullTextSignatures(current.fullTextSignatures);
  if (previousFull && currentFull) for (const key of FULL_TEXT_GROUPS) {
    if (previous.fullTextSignatures[key] !== current.fullTextSignatures[key] && !fields.includes(key)) fields.push(key);
  }
  if (Date.parse(current.sourceVersion) === Date.parse(previous.sourceVersion)) {
    if (current.contentHash !== previous.contentHash || fields.length) return {state:'uncertain',fields:[],historyIncomplete:!previousFull || !currentFull};
    return {state:!currentFull ? 'partial' : !previousFull ? 'upgrade' : 'unchanged',fields:[]};
  }
  if (fields.length || previous.contentHash !== current.contentHash) return {state:'changed',fields:fields.map(key=>CHANGE_LABELS[key]),historyIncomplete:!previousFull || !currentFull};
  return {state:!currentFull ? 'partial' : !previousFull ? 'upgrade' : 'unchanged',fields:[]};
}
export function compareUnavailable(saved, source, id) {
  const baseline=saved?.baseline;
  if (!baseline || !source || source.id !== baseline.sourceId || !Number.isFinite(Date.parse(source.sourceVersion)) || !Number.isFinite(Date.parse(baseline.sourceVersion))) return 'unavailable';
  if (Date.parse(source.sourceVersion) < Date.parse(baseline.sourceVersion)) return 'older';
  if (!Array.isArray(source.quarantinedIds) || typeof id !== 'string') return 'unavailable';
  return source.quarantinedIds.includes(id) ? 'conflicted' : 'not_listed';
}
export function assessmentValue(saved, field) {
  const value = saved?.assessments?.[field];
  if (['unknown','appears_yes','appears_no','interpretation'].includes(value)) return value;
  if (field === 'qualifications') return ({yes:'appears_yes',no:'appears_no',unsure:'interpretation'})[saved?.check] || 'unknown';
  return 'unknown';
}
