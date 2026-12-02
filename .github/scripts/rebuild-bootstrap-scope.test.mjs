import test from 'node:test';
import assert from 'node:assert/strict';
import { isRebuildBootstrapOnly, shouldSkipLegacyPublish } from './rebuild-bootstrap-scope.mjs';

const bootstrap = '.github/workflows/rebuild-refresh.yml';
const legacy = '.github/workflows/globalgov-static.yml';
const guard = '.github/scripts/rebuild-bootstrap-scope.mjs';
const guardTest = '.github/scripts/rebuild-bootstrap-scope.test.mjs';
const file = (filename, status = 'modified') => ({ filename, status });
const before = 'a'.repeat(40), after = 'b'.repeat(40);
const options = { eventName: 'push', repository: 'solopreneursid/globalGOV', ref: 'refs/heads/main',
  sha: after, event: { before, after }, token: 'test-token' };
const comparison = files => ({ base_commit: { sha: before }, status: 'ahead', behind_by: 0,
  total_commits: 1, commits: [{ sha: after }], files });
const response = files => new Response(JSON.stringify(comparison(files)));

test('suppresses only rebuild-only changes and the exact first-time migration', () => {
  assert.equal(isRebuildBootstrapOnly([file(bootstrap)]), true);
  assert.equal(isRebuildBootstrapOnly([file(guard), file(guardTest)]), true);
  assert.equal(isRebuildBootstrapOnly([file(bootstrap, 'added'), file(guard, 'added'), file(guardTest, 'added'), file(legacy)]), true);
  assert.equal(isRebuildBootstrapOnly([file(bootstrap), file(legacy)]), false);
  assert.equal(isRebuildBootstrapOnly([file(bootstrap), file('apps/govexam-radar/static-build.mjs')]), false);
  assert.equal(isRebuildBootstrapOnly([file(legacy)]), false);
  assert.equal(isRebuildBootstrapOnly([file(bootstrap), file(bootstrap)]), false);
  assert.equal(isRebuildBootstrapOnly([file(bootstrap, 'renamed')]), false);
  assert.equal(isRebuildBootstrapOnly([]), false);
});

test('checks the exact repository and push range before suppressing publication', async () => {
  let requested;
  const skip = await shouldSkipLegacyPublish({ ...options, fetcher: async (url, request) => {
    requested = { url, request };
    return response([file(bootstrap)]);
  }});
  assert.equal(skip, true);
  assert.match(requested.url, new RegExp(`${before}\\.\\.\\.${after}`));
  assert.equal(requested.request.redirect, 'error');
  assert.equal(await shouldSkipLegacyPublish({ ...options, fetcher: async () => response([file(bootstrap), file(legacy)]) }), false);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, repository: 'other/repo' }), /scope/);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, event: { before, after: 'c'.repeat(40) } }), /scope/);
});

test('leaves other event types unchanged and fails closed on inspection errors', async () => {
  assert.equal(await shouldSkipLegacyPublish({ eventName: 'schedule', fetcher: () => { throw new Error('unexpected request'); } }), false);
  assert.equal(await shouldSkipLegacyPublish({ ...options, event: { before: '0'.repeat(40), after }, fetcher: () => { throw new Error('unexpected request'); } }), false);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, fetcher: async () => new Response('denied', { status: 403 }) }), /HTTP 403/);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, fetcher: async () => new Response(JSON.stringify({ ...comparison([file(bootstrap)]), base_commit: { sha: 'c'.repeat(40) } })) }), /range/);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, fetcher: async () => new Response(JSON.stringify({ ...comparison([file(bootstrap)]), total_commits: 101 })) }), /range/);
  await assert.rejects(() => shouldSkipLegacyPublish({ ...options, fetcher: async () => new Response('x'.repeat(4 * 1024 * 1024 + 1)) }), /inspection limit/);
});
