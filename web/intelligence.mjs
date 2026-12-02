import { daysUntilDate } from './dates.mjs';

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
export function sourceFreshnessWarnings(source, now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.valueOf())) return ['Source freshness cannot be checked.'];
  const warnings=[];
  const checked = typeof source?.observedAt === 'string' ? Date.parse(source.observedAt) : NaN;
  const updated = typeof source?.sourceVersion === 'string' ? Date.parse(source.sourceVersion) : NaN;
  if (!Number.isFinite(checked) || checked > now.valueOf() + 300000) warnings.push('Source check date is unavailable or in the future.');
  else if (now.valueOf() - checked > 2 * 86400000) warnings.push('The source has not been checked for over two days.');
  if (!Number.isFinite(updated) || updated > now.valueOf() + 86400000) warnings.push('Source update date is unavailable or in the future.');
  else if (now.valueOf() - updated > 14 * 86400000) warnings.push('The source dataset is over two weeks old.');
  return warnings;
}

// These prompts point to source evidence. They never turn free text into an eligibility ruling.
export function requirementsGuide(record, detail, now = new Date()) {
  const available = value => typeof value === 'string' && value.trim().length > 0;
  const shortened = detail?.maybeShortened && typeof detail.maybeShortened === 'object' ? detail.maybeShortened : {};
  const days = record?.sourceId === 'nyc-jobs' ? daysUntilDate(record.deadlineDate, now) : null;
  let dateMessage;
  if (days !== null && days < 0) dateMessage = 'The date shown by the dataset has passed. Check the official source for the current status.';
  else if (days === 0) dateMessage = 'The source date is today in New York. Check the official source for any closing time.';
  else if (days !== null) dateMessage = 'A source date is shown above. Check the official source for the deadline and any closing time.';
  else if (available(record?.deadlineDate) && record?.sourceId !== 'nyc-jobs') dateMessage = 'A date appears above. Check its meaning and any closing time with the official source.';
  else if (available(record?.deadlineRaw)) dateMessage = 'The source date could not be interpreted here. Check the official notice.';
  else dateMessage = 'No fixed date is shown in this dataset. Check the official notice.';
  const qualifications = available(detail?.requirements);
  const residency = available(detail?.residency);
  const instructions = available(detail?.instructions);
  return [
    { title:'Date and current status', message:dateMessage },
    { title:'Minimum qualifications', message:qualifications
      ? `Read the minimum qualifications below and check whether the notice describes different ways to qualify.${shortened.requirements ? ' The excerpt may be shortened; read the complete official notice.' : ''}`
      : 'Minimum qualifications are not provided in this dataset. Check the official notice.' },
    { title:'Residency and other conditions', message:residency
      ? `Read the residency information below and check the notice for other conditions.${shortened.residency ? ' The excerpt may be shortened; read the complete official notice.' : ''}`
      : 'Residency information is not provided in this dataset. Check the official notice for residency and other conditions.' },
    { title:'How to apply', message:instructions
      ? `Read the source instructions below and confirm the application steps on the official careers site.${shortened.instructions ? ' The excerpt may be shortened; read the complete official notice.' : ''}`
      : 'Application instructions are not provided in this dataset. Search the official careers site using the reference number.' },
  ];
}
