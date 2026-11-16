/**
 * The host's money summary, shared by the session host and bill detail screens.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { settlementSummary, sessionStatusLabel } from '../shared/settlement.js';

const bill = (over = {}) => ({
  total_amount: 66,
  tax: 6,
  tip: 0,
  split_mode: 'itemized',
  items: [
    { id: 'a', price: 20, claimed_by: ['p1'] },
    { id: 'b', price: 20, claimed_by: ['p2'] },
    { id: 'c', price: 20, claimed_by: [] },
  ],
  participants: [
    { participant_id: 'p1', amount_owed: 22, payment_status: 'paid', paid_amount: 22 },
    { participant_id: 'p2', amount_owed: 22, payment_status: 'pending_verification' },
  ],
  ...over,
});

test('splits the bill into collected, waiting, unpaid and unclaimed dollars', () => {
  const s = settlementSummary(bill());
  assert.equal(s.total, 66);
  assert.equal(s.collected, 22);
  assert.equal(s.waiting, 22);
  assert.equal(s.unpaid, 0);
  assert.equal(s.unclaimed, 22, 'the unclaimed $20 dish carries its share of tax');
  assert.equal(s.unclaimedItems, 1);
  assert.equal(s.remaining, 44);
  assert.deepEqual(s.counts, { people: 2, paid: 1, waiting: 1, unpaid: 0 });
  assert.equal(s.settled, false);
});

test('the four parts account for the whole bill', () => {
  const s = settlementSummary(bill({
    participants: [
      { participant_id: 'p1', amount_owed: 22, payment_status: 'paid', paid_amount: 22 },
      { participant_id: 'p2', amount_owed: 22, payment_status: 'unpaid' },
    ],
  }));
  assert.equal(s.collected + s.waiting + s.unpaid + s.unclaimed, s.total);
});

test('a frozen paid amount is what was collected, not the share as it is now', () => {
  const s = settlementSummary(bill({
    participants: [{ participant_id: 'p1', amount_owed: 30, payment_status: 'paid', paid_amount: 22 }],
  }));
  assert.equal(s.collected, 22);
});

test('everyone ticked off but money still short is not settled', () => {
  const s = settlementSummary(bill({
    participants: [
      { participant_id: 'p1', amount_owed: 22, payment_status: 'paid', paid_amount: 22 },
      { participant_id: 'p2', amount_owed: 22, payment_status: 'paid', paid_amount: 22 },
    ],
  }));
  assert.equal(s.counts.paid, s.counts.people);
  assert.equal(s.settled, false, 'the unclaimed dish is still uncovered');
  assert.equal(s.remaining, 22);
});

test('a fully paid bill is settled', () => {
  const s = settlementSummary(bill({
    items: [{ price: 30, claimed_by: ['p1'] }, { price: 30, claimed_by: ['p2'] }],
    participants: [
      { participant_id: 'p1', amount_owed: 33, payment_status: 'paid', paid_amount: 33 },
      { participant_id: 'p2', amount_owed: 33, payment_status: 'paid', paid_amount: 33 },
    ],
  }));
  assert.equal(s.settled, true);
  assert.equal(s.remaining, 0);
  assert.equal(s.unclaimed, 0);
});

test('an even split has no unclaimed dishes', () => {
  const s = settlementSummary(bill({ split_mode: 'even' }));
  assert.equal(s.unclaimed, 0);
  assert.equal(s.unclaimedItems, 0);
});

test('an empty or missing session does not throw', () => {
  const s = settlementSummary(undefined);
  assert.equal(s.total, 0);
  assert.equal(s.settled, false);
});

test('statuses read as words, not database values', () => {
  assert.equal(sessionStatusLabel('claiming'), 'In progress');
  assert.equal(sessionStatusLabel('completed'), 'Settled');
  assert.equal(sessionStatusLabel('waiting'), 'Waiting for the table');
});

test('both host screens use the shared summary', () => {
  for (const page of ['src/pages/SessionHost.jsx', 'src/pages/ReceiptDetail.jsx']) {
    const src = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
    assert.match(src, /settlementSummary\(/, `${page} computes its own money summary`);
  }
});
