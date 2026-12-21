import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysBetween, dueDate, today } from '../src/clocks.ts';

test('calendar clocks count every day', () => {
  assert.equal(dueDate('2027-01-15', 45, 'calendar'), '2027-03-01');
});

test('business clocks skip weekends', () => {
  // Friday + 10 business days = the Friday two weeks later.
  assert.equal(dueDate('2027-01-08', 10, 'business'), '2027-01-22');
  // Saturday start: the first business day is Monday.
  assert.equal(dueDate('2027-01-09', 1, 'business'), '2027-01-11');
});

test('today follows the community time zone, and day counts can go negative', () => {
  const lateEvening = new Date('2027-01-16T05:30:00Z'); // 10:30 PM on Jan 15 in Denver
  assert.equal(today('America/Denver', lateEvening), '2027-01-15');
  assert.equal(today('UTC', lateEvening), '2027-01-16');
  assert.equal(daysBetween('2027-01-15', '2027-01-12'), -3);
});
