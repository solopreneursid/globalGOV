import { digest } from './domain.mjs';
import { sourceSignatures } from './changes.mjs';

const INDEX_FIELDS = [
  'id', 'sourceId', 'reference', 'title', 'organization', 'jurisdiction',
  'country', 'kind', 'location', 'category', 'employment', 'careerLevel',
  'salaryFrom', 'salaryTo', 'salaryFrequency', 'postedDate', 'deadlineDate',
  'deadlineRaw', 'evidenceUrl', 'applyUrl', 'contentHash', 'fullTextSignatures', 'firstSeenAt', 'lastSeenAt',
];

export function splitCatalogue(catalogue) {
  if (!catalogue || catalogue.schemaVersion !== 1 || !Array.isArray(catalogue.sources) || !Array.isArray(catalogue.opportunities)) throw new Error('Invalid source catalogue.');
  const details = new Map();
  const opportunities = catalogue.opportunities.map(record => {
    if (!record || typeof record.id !== 'string' || !/^[a-f0-9]{64}$/.test(record.contentHash)) throw new Error('Invalid opportunity identity or source hash.');
    const detail = {
      schemaVersion: 1,
      id: record.id,
      contentHash: record.contentHash,
      requirements: record.requirements || '',
      residency: record.residency || '',
      description: record.description || '',
      instructions: record.instructions || '',
      maybeShortened: {
        requirements: (record.requirements || '').length >= 8000,
        residency: (record.residency || '').length >= 4000,
        description: (record.description || '').length >= 5000,
        instructions: (record.instructions || '').length >= 4000,
      },
      observations: Array.isArray(record.observations) ? record.observations : [],
    };
    const detailPath = `details/${digest(detail)}.json`;
    details.set(detailPath, JSON.stringify(detail));
    const index = {};
    for (const key of INDEX_FIELDS) if (record[key] !== undefined) index[key] = record[key];
    return { ...index, detailPath, signatures: sourceSignatures(record) };
  });
  return { index: { schemaVersion: 2, generatedAt: catalogue.generatedAt, sources: catalogue.sources, opportunities }, details };
}
