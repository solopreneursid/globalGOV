import { createHash } from 'node:crypto';

export const SOURCE = Object.freeze({
  id: 'nyc-jobs',
  name: 'NYC Jobs public dataset',
  publisher: 'New York City Department of Citywide Administrative Services',
  country: 'United States',
  dataset: 'https://data.cityofnewyork.us/City-Government/Jobs-NYC-Postings/kpav-sd4t',
  careers: 'https://cityjobs.nyc.gov/',
  rights: 'https://www.nyc.gov/content/dam/nycgov/opendata/downloads/open-data-coordinators/NYC_OpenData_TechnicalStandardsManual.pdf',
  frequency: 'weekly',
});

const fullText = v => typeof v === 'string' ? v.trim().replace(/\r\n?/g, '\n') : '';
const text = (v, max = 8000) => fullText(v).slice(0, max);
export const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// A calendar date is not an instant: never supply a time or timezone the source did not give.
export function calendarDate(value) {
  const v = text(value, 100);
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?)?$/.exec(v);
  let y, month, d;
  if (m) [, y, month, d] = m;
  else {
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
    if (m) [, month, d, y] = m;
    else {
      m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(v);
      if (!m) return null;
      const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
      [, d, month, y] = m;
      month = months.indexOf(month.toUpperCase()) + 1;
      if (!month) return null;
    }
  }
  y = Number(y); month = Number(month); d = Number(d);
  const date = new Date(Date.UTC(y, month - 1, d));
  if (y < 1900 || y > 2200 || date.getUTCFullYear() !== y || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}

export function normalizeNYC(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('The source returned a malformed record.');
  if (text(row.posting_type, 40).toLowerCase() !== 'external') throw new Error('The source returned a record that is not an external posting.');
  const reference = text(row.job_id, 80);
  const title = text(row.business_title, 300);
  const organization = text(row.agency, 300);
  if (!/^\d{1,30}$/.test(reference) || !title || !organization) throw new Error('A source record is missing a valid job reference, title or agency.');
  const postUntilRaw = text(row.post_until, 150);
  const employmentCode = text(row.full_time_part_time_indicator, 80);
  const employment = ({F:'Full-time',P:'Part-time'})[employmentCode.toUpperCase()] || employmentCode;
  const evidence = new URL('https://data.cityofnewyork.us/resource/kpav-sd4t.json');
  evidence.searchParams.set('job_id', reference);
  evidence.searchParams.set('posting_type', 'External');
  const record = {
    id: `nyc-jobs:${reference}`, sourceId: SOURCE.id, reference, title, organization,
    jurisdiction: 'New York City, New York', country: SOURCE.country,
    kind: 'position', location: text(row.work_location_1 || row.work_location, 400),
    category: text(row.job_category, 300), employment,
    careerLevel: text(row.career_level, 150),
    salaryFrom: text(row.salary_range_from, 100), salaryTo: text(row.salary_range_to, 100),
    salaryFrequency: text(row.salary_frequency, 100),
    postedDate: calendarDate(row.posting_date), deadlineDate: calendarDate(postUntilRaw), deadlineRaw: postUntilRaw,
    requirements: text(row.minimum_qual_requirements), residency: text(row.residency_requirement, 4000),
    description: text(row.job_description, 5000), instructions: text(row.to_apply, 4000),
    evidenceUrl: evidence.href, applyUrl: SOURCE.careers,
  };
  const fullTextSignatures = {
    qualifications:digest(fullText(row.minimum_qual_requirements)),
    residency:digest(fullText(row.residency_requirement)),
    description:digest(fullText(row.job_description)),
    application:digest(fullText(row.to_apply)),
  };
  return { ...record, contentHash: digest(record), fullTextSignatures };
}

export function snapshotRows(rows) {
  const unique = new Map();
  const fullTextDigests = new Map();
  const conflicted = new Set();
  for (const row of rows) {
    const item = normalizeNYC(row);
    if (conflicted.has(item.id)) continue;
    const previous = unique.get(item.id);
    const fullTextDigest = digest([row.minimum_qual_requirements ?? null, row.residency_requirement ?? null, row.job_description ?? null, row.to_apply ?? null]);
    if (previous && (previous.contentHash !== item.contentHash || fullTextDigests.get(item.id) !== fullTextDigest)) {
      unique.delete(item.id);
      fullTextDigests.delete(item.id);
      conflicted.add(item.id);
      continue;
    }
    unique.set(item.id, item);
    fullTextDigests.set(item.id, fullTextDigest);
  }
  if (!unique.size) throw new Error('No unambiguous external records in the source snapshot; the previous snapshot was retained.');
  return { rows:[...unique.values()].sort((a,b) => a.id.localeCompare(b.id)), quarantined:[...conflicted].sort() };
}
