import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'solopreneursid/globalGOV';
const BRANCH = 'main';
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

export async function selectPreviousRun(runs, currentRunId, candidateConclusion) {
  if (!Array.isArray(runs)) throw new Error('Workflow history is unavailable.');
  if (typeof candidateConclusion !== 'function') throw new Error('Candidate job verification is unavailable.');
  for (const run of runs) {
    if (String(run?.id) === String(currentRunId)) continue;
    if (!Number.isSafeInteger(run?.id) || run.id < 1 || run.status !== 'completed' || run.conclusion !== 'success' ||
        run.head_branch !== BRANCH || run.head_repository?.full_name !== REPOSITORY ||
        !['schedule', 'workflow_dispatch'].includes(run.event)) {
      throw new Error('Workflow history contains an unexpected run; do not bootstrap.');
    }
    const conclusion = await candidateConclusion(run.id);
    if (conclusion === 'skipped') continue;
    if (conclusion === 'success') return run.id;
    throw new Error('Candidate job outcome is unclear; do not bootstrap.');
  }
  return null;
}

export async function findPreviousRun({ token, runId, fetcher = fetch } = {}) {
  if (typeof token !== 'string' || !token || !/^\d+$/.test(String(runId))) throw new Error('GitHub workflow identity or read token is missing.');
  async function readGitHubJSON(url) {
    const response = await fetcher(url, { headers: { accept:'application/vnd.github+json', authorization:`Bearer ${token}`, 'x-github-api-version':'2022-11-28' }, redirect:'error', signal:AbortSignal.timeout(15000) });
    if (!response.ok || !response.body) throw new Error(`Could not inspect workflow history (HTTP ${response.status}).`);
    const chunks=[]; let bytes=0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('Workflow history response exceeds its size limit.');
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new Error('Workflow history response is invalid.'); }
  }
  const endpoint = new URL(`https://api.github.com/repos/${REPOSITORY}/actions/workflows/rebuild-refresh.yml/runs`);
  endpoint.searchParams.set('branch', BRANCH);
  endpoint.searchParams.set('status', 'success');
  endpoint.searchParams.set('per_page', '30');
  const payload = await readGitHubJSON(endpoint);
  if (!Array.isArray(payload?.workflow_runs) || !Number.isSafeInteger(payload.total_count) || payload.total_count < payload.workflow_runs.length || payload.workflow_runs.length > 30) throw new Error('Workflow history is unavailable.');
  const previous = await selectPreviousRun(payload.workflow_runs, runId, async id => {
    const jobsURL = new URL(`https://api.github.com/repos/${REPOSITORY}/actions/runs/${id}/jobs`);
    jobsURL.searchParams.set('filter','latest');
    jobsURL.searchParams.set('per_page','100');
    const jobs = await readGitHubJSON(jobsURL);
    if (!Array.isArray(jobs?.jobs) || !Number.isSafeInteger(jobs.total_count) || jobs.total_count !== jobs.jobs.length || jobs.jobs.length < 1 || jobs.jobs.length > 2) throw new Error('Candidate job history is incomplete; do not bootstrap.');
    const names = jobs.jobs.map(job => job?.name);
    if (names.filter(name => name === 'candidate').length !== 1 || names.filter(name => name === 'staging-preview').length > 1 || names.some(name => !['candidate','staging-preview'].includes(name)) ||
        jobs.jobs.some(job => job.run_id !== id || job.status !== 'completed')) throw new Error('Candidate job history is invalid; do not bootstrap.');
    return jobs.jobs.find(job => job.name === 'candidate').conclusion;
  });
  if (!previous && payload.total_count > payload.workflow_runs.length) throw new Error('Workflow history exceeds the inspection limit; do not bootstrap.');
  return previous;
}

export function chooseCheckpointSource({ previous, event, seedRunId = '', seedDatabaseSha = '' } = {}) {
  const seed = typeof seedRunId === 'string' ? seedRunId.trim() : '';
  const digest = typeof seedDatabaseSha === 'string' ? seedDatabaseSha.trim() : '';
  if (previous) {
    if (seed || digest) throw new Error('A previous accepted run exists; a seed cannot replace its history.');
    return { previous, seedRunId:'', seedDatabaseSha:'' };
  }
  if (event !== 'workflow_dispatch' || !/^[1-9]\d{0,15}$/.test(seed) || !Number.isSafeInteger(Number(seed)) || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error('No previous accepted run exists. A manual run must specify a trusted seed artifact and its database SHA-256.');
  }
  return { previous:null, seedRunId:seed, seedDatabaseSha:digest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.env.GITHUB_REPOSITORY !== REPOSITORY || process.env.GITHUB_REF_NAME !== BRANCH) throw new Error('Automated candidates are restricted to the canonical repository and main branch.');
    const previous = await findPreviousRun({ token:process.env.GH_TOKEN, runId:process.env.GITHUB_RUN_ID });
    const source = chooseCheckpointSource({ previous, event:process.env.GITHUB_EVENT_NAME, seedRunId:process.env.SEED_RUN_ID, seedDatabaseSha:process.env.SEED_DATABASE_SHA });
    if (!process.env.GITHUB_OUTPUT) throw new Error('GitHub output path is missing.');
    appendFileSync(process.env.GITHUB_OUTPUT, `previous=${source.previous || ''}\nseed_run=${source.seedRunId}\nseed_sha=${source.seedDatabaseSha}\n`);
    console.log(previous ? `Using checkpoint from successful run ${previous}.` : `Using manually selected seed artifact from run ${source.seedRunId}; its database must match the trusted digest.`);
  } catch (error) {
    console.error(`Cannot select a checkpoint: ${error.message}`);
    process.exitCode = 1;
  }
}
