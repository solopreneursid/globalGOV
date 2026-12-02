import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'solopreneursid/globalGOV';
const BOOTSTRAP = '.github/workflows/rebuild-refresh.yml';
const LEGACY = '.github/workflows/globalgov-static.yml';
const GUARD = '.github/scripts/rebuild-bootstrap-scope.mjs';
const TEST = '.github/scripts/rebuild-bootstrap-scope.test.mjs';
const ALLOWED = new Set([BOOTSTRAP, GUARD, TEST]);
const MAX_BYTES = 4 * 1024 * 1024;

// Only the first, exactly scoped migration may also modify the legacy workflow.
export function isRebuildBootstrapOnly(files) {
  if (!Array.isArray(files) || files.length === 0 || files.length > 4) return false;
  const byPath = new Map();
  for (const file of files) {
    if (!file || typeof file.filename !== 'string' || byPath.has(file.filename) ||
        !['added', 'modified', 'removed'].includes(file.status)) return false;
    byPath.set(file.filename, file.status);
  }
  if ([...byPath.keys()].every(path => ALLOWED.has(path))) return true;
  return byPath.size === 4 && byPath.get(BOOTSTRAP) === 'added' &&
    byPath.get(GUARD) === 'added' && byPath.get(TEST) === 'added' &&
    byPath.get(LEGACY) === 'modified';
}

export async function shouldSkipLegacyPublish({ eventName, repository, ref, sha, event, token, fetcher = fetch } = {}) {
  if (eventName !== 'push') return false;
  if (repository !== REPOSITORY || ref !== 'refs/heads/main' || !/^[a-f0-9]{40}$/.test(sha || '') ||
      !/^[a-f0-9]{40}$/.test(event?.before || '') || event?.after !== sha || !token) {
    throw new Error('Cannot verify the legacy publication scope.');
  }
  if (/^0+$/.test(event.before)) return false;
  const url = `https://api.github.com/repos/${REPOSITORY}/compare/${event.before}...${sha}?per_page=100`;
  const response = await fetcher(url, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
    redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok || !response.body) throw new Error(`Cannot inspect the pushed changes (HTTP ${response.status}).`);
  const chunks = []; let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > MAX_BYTES) throw new Error('Push comparison exceeds the inspection limit.');
    chunks.push(chunk);
  }
  let comparison;
  try { comparison = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Push comparison is invalid.'); }
  if (comparison?.base_commit?.sha !== event.before || comparison?.status !== 'ahead' || comparison?.behind_by !== 0 ||
      !Number.isSafeInteger(comparison?.total_commits) || comparison.total_commits < 1 || comparison.total_commits > 100 ||
      !Array.isArray(comparison.commits) || comparison.commits.length !== comparison.total_commits ||
      comparison.commits.at(-1)?.sha !== sha || !Array.isArray(comparison.files)) {
    throw new Error('Push comparison does not match the requested range.');
  }
  return isRebuildBootstrapOnly(comparison.files);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const eventName = process.env.GITHUB_EVENT_NAME;
    const event = eventName === 'push' ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : null;
    if (!process.env.GITHUB_OUTPUT) throw new Error('GitHub output path is missing.');
    const skip = await shouldSkipLegacyPublish({ eventName, repository: process.env.GITHUB_REPOSITORY,
      ref: process.env.GITHUB_REF, sha: process.env.GITHUB_SHA, event, token: process.env.GITHUB_TOKEN });
    appendFileSync(process.env.GITHUB_OUTPUT, `skip_legacy_publish=${skip}\n`);
    console.log(skip ? 'Only rebuild bootstrap files changed; leave the legacy preview untouched.' : 'Normal legacy publication gates apply.');
  } catch (error) {
    console.error(`Cannot safely determine publication scope: ${error.message}`);
    process.exitCode = 1;
  }
}
