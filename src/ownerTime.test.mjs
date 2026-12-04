import test from 'node:test';
import assert from 'node:assert/strict';
import { formatWhen } from './lib/ownerTime.js';

const tz = 'America/Los_Angeles';
const now = Date.parse('2026-12-03T23:30:00Z'); // Thu 3 Dec, 3:30 PM in Los Angeles
const at = (iso) => Date.parse(iso);

test('today and yesterday are named, in the reader\'s own time zone', () => {
  assert.equal(formatWhen(at('2026-12-03T20:01:00Z'), { now, tz, timeZone: tz, locale: 'en-US' }), 'Today, 12:01 PM');
  assert.equal(formatWhen(at('2026-12-02T17:15:00Z'), { now, timeZone: tz, locale: 'en-US' }), 'Yesterday, 9:15 AM');
  // 7:30 AM UTC on the 3rd is still the 2nd in Los Angeles.
  assert.equal(formatWhen(at('2026-12-03T07:30:00Z'), { now, timeZone: tz, locale: 'en-US' }), 'Yesterday, 11:30 PM');
});

test('older days get a short date, and the year only when it is another year', () => {
  assert.equal(formatWhen(at('2026-12-01T03:01:00Z'), { now, timeZone: tz, locale: 'en-US' }), 'Mon, Nov 30, 7:01 PM');
  assert.equal(formatWhen(at('2025-12-24T20:00:00Z'), { now, timeZone: tz, locale: 'en-US' }), 'Wed, Dec 24, 2025, 12:00 PM');
});

test('no time, no text', () => {
  for (const v of [null, undefined, 0, 'nonsense', NaN]) assert.equal(formatWhen(v, { now }), '');
});
