import { digest } from './domain.mjs';

// Every signature is computed from published source fields, never from user data.
const GROUPS = Object.freeze({
  deadline: ['deadlineDate', 'deadlineRaw'],
  qualifications: ['requirements'],
  residency: ['residency'],
  application: ['instructions', 'applyUrl'],
  role: ['title', 'organization', 'kind', 'category', 'careerLevel'],
  location: ['location', 'jurisdiction', 'country'],
  employment: ['employment'],
  pay: ['salaryFrom', 'salaryTo', 'salaryFrequency'],
  description: ['description'],
});
const FULL_TEXT_GROUPS = ['qualifications','residency','description','application'];

export function hasFullTextSignatures(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === FULL_TEXT_GROUPS.length && FULL_TEXT_GROUPS.every(key => /^[a-f0-9]{64}$/.test(value[key] || '')));
}

export function sourceSignatures(record) {
  return Object.fromEntries(Object.entries(GROUPS).map(([name, keys]) => [
    name, digest(keys.map(key => record[key] ?? null)),
  ]));
}

export function changedSourceGroups(before, after) {
  const a = sourceSignatures(before);
  const b = sourceSignatures(after);
  const fullA = before.fullTextSignatures, fullB = after.fullTextSignatures;
  const canCompareFull = hasFullTextSignatures(fullA) && hasFullTextSignatures(fullB);
  return Object.keys(GROUPS).filter(key => a[key] !== b[key] || canCompareFull && FULL_TEXT_GROUPS.includes(key) && fullA[key] !== fullB[key]);
}
