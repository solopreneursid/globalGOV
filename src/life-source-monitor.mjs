import { createHash } from 'node:crypto';
import { allSources } from '../web/life-data.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const DIGEST = /^[a-f0-9]{64}$/;

export function validateBaseline(value, source) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.sourceId !== source.id || value.url !== source.url || !DIGEST.test(value.sha256 || '') || !Number.isFinite(Date.parse(value.checkedAt || ''))) {
    throw new Error('The baseline does not match the requested official source.');
  }
  return value;
}

async function boundedBody(response) {
  if (!response.body) throw new Error('The official source returned no body.');
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error('The official source exceeded the size limit.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new Error('The official source returned an empty body.');
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk)), size);
}

// Runs only when an operator has reviewed the particular source's access terms.
// A changed hash is a review signal, not evidence that a legal rule has changed.
export async function checkLifeSource({ sourceId, baseline = null, policyApproved = false, fetcher = fetch, now = () => new Date() } = {}) {
  const source = allSources().find(item => item.id === sourceId);
  if (!source) throw new Error('Unknown source.');
  if (policyApproved !== true) throw new Error('Source-specific access and terms must be reviewed before checking.');
  if (baseline !== null) validateBaseline(baseline, source);
  const response = await fetcher(source.url, { method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000), headers: { accept: 'text/html, text/plain;q=0.9' } });
  if (!response.ok) throw new Error(`Official source returned HTTP ${response.status}.`);
  const type = response.headers.get('content-type') || '';
  if (!/^(text\/html|text\/plain|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(type)) throw new Error('Official source returned an unsupported content type.');
  const announcedSize = response.headers.get('content-length');
  if (announcedSize && (!/^\d+$/.test(announcedSize) || Number(announcedSize) > MAX_BYTES)) throw new Error('The official source exceeded the size limit.');
  const bytes = await boundedBody(response), checkedAt = now();
  if (!(checkedAt instanceof Date) || !Number.isFinite(checkedAt.getTime())) throw new Error('Invalid check time.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { sourceId: source.id, url: source.url, checkedAt: checkedAt.toISOString(), sha256, status: baseline ? (baseline.sha256 === sha256 ? 'unchanged' : 'changed') : 'baseline-needed' };
}
