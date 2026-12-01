import test from 'node:test';
import assert from 'node:assert/strict';
import { dateHasPassed } from '../web/dates.mjs';
test('a source date is only marked as passed after that calendar day in New York',()=>{
  const justAfterMidnightUTC=new Date('2026-12-02T00:30:00Z');
  assert.equal(dateHasPassed('2026-12-01',justAfterMidnightUTC),false);
  assert.equal(dateHasPassed('2026-11-30',justAfterMidnightUTC),true);
  assert.equal(dateHasPassed('2026-12-01',new Date('2026-12-02T06:00:00Z')),true);
  assert.equal(dateHasPassed('Unknown',justAfterMidnightUTC),false);
});
