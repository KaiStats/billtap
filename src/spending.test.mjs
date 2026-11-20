/** shared/spending.js: your share, never what you fronted; payments never count; currencies never mixed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntry } from '../shared/group-ledger.js';
import { monthRange, overBudget, yourSpending } from '../shared/spending.js';

const ids = ['m_me', 'm_b', 'm_c', 'm_d'];
function exp(amount, payer, { on = '2026-11-05', category = 'dining', status = 'confirmed', members = ids } = {}) {
  const r = normalizeEntry({ description: 'x', amount, paid_by: payer, category, occurred_on: on, split: { mode: 'equal', members } }, ids);
  assert.ok(!('error' in r), r.error);
  return { ...r.entry, status };
}
const flat = { id: 'g1', name: 'Flat', currency: 'USD' };
const trip = { id: 'g2', name: 'Lisbon', currency: 'EUR' };

test('your share counts, not what you paid; payments and unconfirmed never count', () => {
  const entries = [
    exp('100', 'm_me'), // you fronted $100, your share is $25
    exp('40', 'm_b', { category: 'groceries' }), // $10
    exp('60', 'm_b', { members: ['m_b', 'm_c'] }), // not yours
    { type: 'payment', paid: { m_b: 2500 }, owed: { m_me: 2500 }, amount_cents: 2500, status: 'confirmed', occurred_on: '2026-11-06' },
    { ...exp('80', 'm_b'), status: 'reported' },
    { ...exp('80', 'm_b'), deleted_at: '2026-11-07T00:00:00Z' },
  ];
  const r = yourSpending({ loaded: [{ group: flat, entries, me: 'm_me' }] });
  assert.equal(r.currencies.USD.total, 3500);
  assert.equal(r.currencies.USD.count, 2);
  assert.deepEqual(r.currencies.USD.byCategory.map((c) => [c.id, c.cents]), [['dining', 2500], ['groceries', 1000]]);
});

test('currencies stay apart; ranges are inclusive; unknown "me" is skipped and counted', () => {
  const r = yourSpending({
    loaded: [
      { group: flat, entries: [exp('40', 'm_b', { on: '2026-10-31' }), exp('40', 'm_b', { on: '2026-11-01' })], me: 'm_me' },
      { group: trip, entries: [exp('80', 'm_b', { on: '2026-11-30' })], me: 'm_me' },
      { group: { id: 'g3', name: 'X' }, entries: [exp('40', 'm_b')], me: null },
    ],
    ...monthRange('2026-11-19'),
  });
  assert.deepEqual(Object.fromEntries(Object.entries(r.currencies).map(([k, v]) => [k, v.total])), { USD: 1000, EUR: 2000 });
  assert.equal(r.skippedGroups, 1);
  assert.deepEqual(r.currencies.EUR.byGroup, [{ id: 'g2', name: 'Lisbon', cents: 2000 }]);
});

test('meal splits: a guest share counts as dining; a hosted split is named as unknown, never guessed', () => {
  const r = yourSpending({ loaded: [], splits: [
    { session_id: 's1', role: 'guest', my_share: 23.5, split_date: '2026-11-02' },
    { session_id: 's2', role: 'host', my_share: null, split_date: '2026-11-03' },
    { session_id: 's3', role: 'guest', my_share: 10, split_date: '2025-01-01' },
  ], from: '2026-11-01', to: '2026-11-30' });
  assert.equal(r.currencies.USD.total, 2350);
  assert.equal(r.currencies.USD.byCategory[0].id, 'dining');
  assert.equal(r.unknownSplits, 1);
});

test('monthRange handles month ends and years', () => {
  assert.deepEqual(monthRange('2026-11-19'), { from: '2026-11-01', to: '2026-11-30', month: '2026-11' });
  assert.deepEqual(monthRange('2026-01-15', -1), { from: '2025-12-01', to: '2025-12-31', month: '2025-12' });
  assert.deepEqual(monthRange('2028-03-01', -1).to, '2028-02-29');
});

test('overBudget lists only categories over their budget, largest overrun first', () => {
  const month = { byCategory: [{ id: 'dining', label: 'Dining out', cents: 30000 }, { id: 'groceries', label: 'Groceries', cents: 20000 }, { id: 'travel', label: 'Travel', cents: 5000 }] };
  assert.deepEqual(overBudget(month, { dining: 20000, groceries: 19000, travel: 10000 }).map((c) => [c.id, c.over]), [['dining', 10000], ['groceries', 1000]]);
  assert.deepEqual(overBudget(undefined, { dining: 1 }), []);
});
