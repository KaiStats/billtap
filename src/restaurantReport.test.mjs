/**
 * The restaurant report: last 30 days against the 30 before (plan step 4.2).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildRestaurantReport, safeTimeZone } from '../shared/restaurant-report.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 16, 20, 0); // 16 Nov 2026, 12:00 in Los Angeles
const at = (daysAgo, hourUtc = 3) => NOW - daysAgo * DAY + (hourUtc - 20) * 60 * 60 * 1000;

function rating(daysAgo, stars, extra = {}) {
  return { stars, created_at: at(daysAgo, extra.hourUtc ?? 3), ...extra };
}

test('compares the last 30 days with the 30 before', () => {
  const r = buildRestaurantReport([
    rating(2, 5), rating(3, 2, { issue: 'slow_service' }), rating(4, 4),
    rating(40, 1, { issue: 'slow_service' }), rating(45, 5),
    rating(90, 1), // too old for either window
  ], { now: NOW, timeZone: 'America/Los_Angeles' });
  assert.equal(r.volume.ratings, 3);
  assert.equal(r.volume.previousRatings, 2);
  assert.equal(r.volume.low, 1);
  assert.equal(r.volume.previousLow, 1);
  assert.equal(r.volume.average, 3.67);
  assert.equal(r.volume.averageChange, 0.7, '3.67 now against 3.0 before');
  assert.equal(r.hasPrevious, true);
});

test('a complaint raised twice now and also before is recurring', () => {
  const r = buildRestaurantReport([
    rating(1, 1, { issue: 'slow_service' }), rating(2, 2, { issue: 'slow_service' }),
    rating(3, 2, { issue: 'cleanliness' }),
    rating(35, 1, { issue: 'slow_service' }),
  ], { now: NOW });
  const slow = r.complaints.find((c) => c.id === 'slow_service');
  assert.deepEqual(
    { count: slow.count, previous: slow.previous, change: slow.change, recurring: slow.recurring },
    { count: 2, previous: 1, change: 1, recurring: true },
  );
  assert.equal(r.complaints.find((c) => c.id === 'cleanliness').recurring, false, 'once is not a pattern');
  assert.equal(r.complaints[0].id, 'slow_service', 'most frequent first');
});

test('a complaint that has gone away still shows, at zero, so the owner sees it fixed', () => {
  const r = buildRestaurantReport([rating(1, 5), rating(40, 1, { issue: 'order_wrong' })], { now: NOW });
  const gone = r.complaints.find((c) => c.id === 'order_wrong');
  assert.equal(gone.count, 0);
  assert.equal(gone.previous, 1);
  assert.equal(gone.change, -1);
});

test('low ratings are counted against all ratings in the same shift', () => {
  // 03:00 UTC is 19:00 the previous evening in Los Angeles: dinner.
  const r = buildRestaurantReport([
    rating(1, 1, { hourUtc: 3 }), rating(2, 5, { hourUtc: 3 }), rating(3, 5, { hourUtc: 3 }), rating(4, 5, { hourUtc: 3 }),
    rating(5, 2, { hourUtc: 20 }), // 12:00 in Los Angeles: lunch
  ], { now: NOW, timeZone: 'America/Los_Angeles' });
  const dinner = r.shifts.find((s) => s.period === 'dinner');
  const lunch = r.shifts.find((s) => s.period === 'lunch');
  assert.deepEqual([dinner.ratings, dinner.low, dinner.lowRate], [4, 1, 0.25]);
  assert.deepEqual([lunch.ratings, lunch.low, lunch.lowRate], [1, 1, 1]);
});

test('response time and outcomes, now and before', () => {
  const claimed = (daysAgo, minutes, status) => {
    const created = at(daysAgo);
    return { stars: 1, created_at: created, recovery_claimed_at: created + minutes * 60000, recovery_status: status };
  };
  const r = buildRestaurantReport([
    claimed(1, 4, 'recovered'), claimed(2, 6, 'recovered'), claimed(3, 30, 'not_recovered'),
    rating(4, 2), // never picked up
    claimed(40, 20, 'not_recovered'), claimed(41, 30, 'recovered'),
  ], { now: NOW });
  assert.equal(r.response.pickupMinutes, 6);
  assert.equal(r.response.previousPickupMinutes, 25);
  assert.equal(r.response.pickupChange, -19, 'faster is negative');
  assert.equal(r.response.pickedUpRate, 0.75);
  assert.equal(r.response.within10Rate, 0.5);
  assert.equal(r.response.untouched, 1);
  assert.equal(r.outcomes.recovered, 2);
  assert.equal(r.outcomes.recoveryRate, 2 / 3);
  assert.equal(r.outcomes.previousRecoveryRate, 0.5);
});

test('the report never carries a guest row', () => {
  const r = buildRestaurantReport([
    rating(1, 1, { guest_email: 'guest@example.com', comment: 'Cold soup', issue: 'food_quality' }),
  ], { now: NOW });
  const text = JSON.stringify(r);
  assert.ok(!text.includes('guest@example.com'));
  assert.ok(!text.includes('Cold soup'));
});

test('an empty restaurant gets an empty report, not an error', () => {
  const r = buildRestaurantReport([], { now: NOW });
  assert.equal(r.volume.ratings, 0);
  assert.equal(r.volume.average, null);
  assert.equal(r.volume.averageChange, null);
  assert.deepEqual(r.complaints, []);
  assert.deepEqual(r.shifts, []);
  assert.equal(r.hasPrevious, false);
});

test('a time zone from the browser is checked, not trusted', () => {
  assert.equal(safeTimeZone('Europe/London'), 'Europe/London');
  assert.equal(safeTimeZone('Not/AZone'), 'America/Los_Angeles');
  assert.equal(safeTimeZone(42), 'America/Los_Angeles');
  assert.equal(buildRestaurantReport([], { now: NOW, timeZone: 'nonsense' }).window.timeZone, 'America/Los_Angeles');
});
