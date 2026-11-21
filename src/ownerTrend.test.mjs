import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyAverage, trendSummary, whenMs } from './lib/ownerTrend.js';

// Wednesday Nov 18 2026, noon local. Its week starts Monday Nov 16.
const NOW = new Date(2026, 10, 18, 12);
const at = (y, m, d, h = 12) => new Date(y, m, d, h).toISOString();

test('one point per week, oldest first, a quiet week null rather than zero', () => {
  const points = weeklyAverage([
    { stars: 5, created_at: at(2026, 10, 17) },
    { stars: 3, created_at: at(2026, 10, 16, 1) },
    { stars: 2, created_at: at(2026, 10, 9) },
  ], 3, NOW);
  assert.equal(points.length, 3);
  assert.deepEqual(points.map((p) => p.value), [null, 2, 4]);
  assert.deepEqual(points.map((p) => p.count), [0, 1, 2]);
});

test('a rating on Sunday night belongs to the week before Monday', () => {
  const points = weeklyAverage([{ stars: 1, created_at: at(2026, 10, 15, 23) }], 2, NOW);
  assert.deepEqual(points.map((p) => p.count), [1, 0]);
});

test('created_date is read when created_at is missing; junk is time zero', () => {
  assert.equal(whenMs({ created_date: '2026-11-17T10:00:00Z' }), Date.parse('2026-11-17T10:00:00Z'));
  assert.equal(whenMs({ created_at: 'not a date' }), 0);
});

test('the summary says the finding in words', () => {
  assert.equal(trendSummary([{ label: 'a', value: null, count: 0 }]), 'No ratings in the last eight weeks yet.');
  assert.match(trendSummary([{ label: 'Nov 9', value: 3, count: 2 }, { label: 'Nov 16', value: 4.2, count: 5 }]),
    /^This week averages 4\.2 stars from 5 ratings\. That is up 1\.2 on the week of Nov 9\.$/);
  assert.match(trendSummary([{ label: 'Nov 9', value: 4, count: 2 }, { label: 'Nov 16', value: null, count: 0 }]),
    /No ratings yet this week.*averaged 4\.0 stars\. A trend shows once/);
});
