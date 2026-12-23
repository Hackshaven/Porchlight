import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOf, daysBetween, dueDate, today } from '../src/clocks.ts';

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

test('a saved moment falls on the community\'s day, not the day in UTC', () => {
  assert.equal(dayOf('America/Denver', '2027-01-06T06:25:00Z'), '2027-01-05', '11:25 in the evening');
  assert.equal(dayOf('America/Denver', '2027-01-06T07:00:00Z'), '2027-01-06', 'midnight');
  assert.equal(dayOf('America/Denver', '2027-01-06'), '2027-01-06', 'a plain date stays as it is');
});
