import { findCountry, findRegion, allSources, stepsForSource, TOPICS } from './life-data.mjs';
export const STORAGE_KEY = 'globalgov.life-guide.v2';
export const emptyState = () => ({ version: 2, country: '', region: '', topics: [], checked: [] });

export function validateState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 2) throw new Error('Unsupported saved guide.');
  const allowedKeys = ['version', 'country', 'region', 'topics', 'checked'];
  if (Object.keys(value).some(key => !allowedKeys.includes(key))) throw new Error('Unexpected saved guide fields.');
  if (typeof value.country !== 'string' || typeof value.region !== 'string' || !Array.isArray(value.topics) || !Array.isArray(value.checked)) throw new Error('Invalid saved guide.');
  const country = value.country ? findCountry(value.country) : null;
  if ((value.country && !country) || (!country && value.region) || (value.region && value.region !== 'other' && !findRegion(country, value.region))) throw new Error('Unknown saved location.');
  const allowedTopics = new Set(Object.keys(TOPICS));
  const allowedSteps = new Set(allSources().flatMap(item => stepsForSource(item).map((_, index) => `${item.id}:${index}`)));
  if (value.topics.length > allowedTopics.size || value.checked.length > allowedSteps.size || new Set(value.topics).size !== value.topics.length || new Set(value.checked).size !== value.checked.length || value.topics.some(item => !allowedTopics.has(item)) || value.checked.some(item => !allowedSteps.has(item))) throw new Error('Unknown or duplicate saved selection.');
  return { version: 2, country: value.country, region: value.region, topics: [...value.topics], checked: [...value.checked] };
}
export function parseState(raw) {
  if (raw === null) return emptyState();
  if (typeof raw !== 'string' || raw.length > 20000) throw new Error('Saved guide is invalid or too large.');
  try { return validateState(JSON.parse(raw)); } catch { throw new Error('Saved guide could not be read safely.'); }
}
export function encodeState(value) { return JSON.stringify(validateState(value)); }
