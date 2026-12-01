import { SOURCE, snapshotRows } from './domain.mjs';

const METADATA = 'https://data.cityofnewyork.us/api/views/kpav-sd4t.json';
const ENDPOINT = 'https://data.cityofnewyork.us/resource/kpav-sd4t.json';
const PAGE_SIZE = 500;
const MAX_PAGES = 30;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

async function jsonGet(url, fetcher, budget) {
  const response = await fetcher(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Source ${new URL(url).pathname} returned HTTP ${response.status}.`);
  const type = response.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('json')) throw new Error('Source returned a non-JSON response.');
  const stated = Number(response.headers.get('content-length'));
  if (Number.isFinite(stated) && (stated > MAX_BYTES || stated + budget.bytes > MAX_TOTAL_BYTES)) throw new Error('Source response exceeds the size limit.');
  if (!response.body) throw new Error('Source response has no body.');
  const chunks = []; let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    budget.bytes += chunk.length;
    if (size > MAX_BYTES || budget.bytes > MAX_TOTAL_BYTES) { await response.body.cancel().catch(() => {}); throw new Error('Source response exceeds the size limit.'); }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Source returned invalid JSON.'); }
}

function metadataVersion(meta) {
  if (!meta || meta.id !== 'kpav-sd4t' || !Number.isInteger(meta.rowsUpdatedAt) || meta.rowsUpdatedAt < 1) throw new Error('Source identity or dataset version is unavailable.');
  const date = new Date(meta.rowsUpdatedAt * 1000);
  if (!Number.isFinite(date.valueOf()) || date.valueOf() > Date.now() + 86400000) throw new Error('Invalid source dataset version.');
  return date.toISOString();
}

export async function collectNYC({ fetcher = fetch, now = () => new Date() } = {}) {
  const startedAt = now().toISOString();
  const budget = {bytes:0};
  const before = metadataVersion(await jsonGet(METADATA, fetcher, budget));
  const rows = [];
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(ENDPOINT);
    url.searchParams.set('$where', "posting_type = 'External'");
    url.searchParams.set('$order', ':id');
    url.searchParams.set('$limit', String(PAGE_SIZE));
    url.searchParams.set('$offset', String(page * PAGE_SIZE));
    const batch = await jsonGet(url.href, fetcher, budget);
    if (!Array.isArray(batch) || batch.length > PAGE_SIZE) throw new Error('Unexpected source page shape.');
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) { complete = true; break; }
  }
  if (!complete) throw new Error('Source exceeds the configured page budget; snapshot rejected.');
  const after = metadataVersion(await jsonGet(METADATA, fetcher, budget));
  if (before !== after) throw new Error('Source dataset changed during collection; snapshot rejected.');
  return { source: SOURCE, startedAt, observedAt: now().toISOString(), sourceVersion: after, rows: snapshotRows(rows) };
}
