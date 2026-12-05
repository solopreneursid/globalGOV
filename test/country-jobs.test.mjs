import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleListings } from '../web/country-jobs.mjs';

test('the initial country board lists individual official notices, ordered by deadline', () => {
  const jobs = visibleListings('', Date.parse('2026-12-06T08:00:00Z'));
  assert.equal(new Set(jobs.map(job => job.country)).size, 7);
  assert.equal(new Set(jobs.map(job => job.url)).size, jobs.length);
  for (const job of jobs) assert.equal(new URL(job.url).protocol, 'https:');
  assert.equal(jobs[0].country, 'United Kingdom');
});
test('a country filter excludes other countries and hides jobs at their local cutoff', () => {
  const at = Date.parse('2026-12-31T12:00:00Z');
  assert.equal(visibleListings('India', at - 1).length, 1);
  assert.deepEqual(visibleListings('India', at), []);
  assert.deepEqual(visibleListings('', Date.parse('2027-01-02')), []);
});
