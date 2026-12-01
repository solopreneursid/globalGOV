import test from 'node:test';
import assert from 'node:assert/strict';
import { dateHasPassed, dateIsUpcoming, daysUntilDate } from '../web/dates.mjs';
test('a source date is only marked as passed after that calendar day in New York',()=>{
  const justAfterMidnightUTC=new Date('2026-12-02T00:30:00Z');
  assert.equal(dateHasPassed('2026-12-01',justAfterMidnightUTC),false);
  assert.equal(dateHasPassed('2026-11-30',justAfterMidnightUTC),true);
  assert.equal(dateHasPassed('2026-12-01',new Date('2026-12-02T06:00:00Z')),true);
  assert.equal(dateHasPassed('Unknown',justAfterMidnightUTC),false);
});
test('upcoming dates use New York calendar days, including across daylight saving changes',()=>{
  const beforeMidnightInNewYork=new Date('2026-12-02T00:30:00Z');
  assert.equal(daysUntilDate('2026-12-01',beforeMidnightInNewYork),0);
  assert.equal(dateIsUpcoming('2026-12-08',beforeMidnightInNewYork),true);
  assert.equal(dateIsUpcoming('2026-12-09',beforeMidnightInNewYork),false);
  assert.equal(dateIsUpcoming('2026-11-30',beforeMidnightInNewYork),false);
  assert.equal(daysUntilDate('2026-03-09',new Date('2026-03-08T06:30:00Z')),1);
  assert.equal(daysUntilDate('2026-02-30',beforeMidnightInNewYork),null);
  assert.equal(dateIsUpcoming('',beforeMidnightInNewYork),false);
});
