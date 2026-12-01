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

export function sourceSignatures(record) {
  return Object.fromEntries(Object.entries(GROUPS).map(([name, keys]) => [
    name, digest(keys.map(key => record[key] ?? null)),
  ]));
}

export function changedSourceGroups(before, after) {
  const a = sourceSignatures(before);
  const b = sourceSignatures(after);
  return Object.keys(GROUPS).filter(key => a[key] !== b[key]);
}
