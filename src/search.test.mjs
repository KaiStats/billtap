/** shared/search.js: exact, word-by-word, amounts by value, deleted never found. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountQuery, matchesQuery, searchGroups } from '../shared/search.js';

const members = [{ id: 'm_ana', name: 'Ana' }, { id: 'm_ben', name: 'Benjamín' }];
const flat = { id: 'g1', name: 'Flat 4B', members };
const trip = { id: 'g2', name: 'Lisbon', members };
const rent = { id: 'e_1', type: 'expense', description: 'October rent', category: 'rent', amount_cents: 180000, paid: { m_ana: 180000 }, owed: { m_ana: 90000, m_ben: 90000 }, occurred_on: '2026-10-01' };
const tacos = { id: 'e_2', type: 'expense', description: 'Tacos', note: 'birthday', category: 'dining', amount_cents: 4500, paid: { m_ben: 4500 }, owed: { m_ana: 2250, m_ben: 2250 }, occurred_on: '2026-11-02' };
const pay = { id: 'e_3', type: 'payment', description: 'Payment', amount_cents: 90000, paid: { m_ben: 90000 }, owed: { m_ana: 90000 }, occurred_on: '2026-10-05' };
const gone = { ...tacos, id: 'e_4', description: 'Deleted tacos', deleted_at: '2026-11-03T00:00:00Z' };
const dinner = { id: 'e_5', type: 'expense', description: 'Dinner', amount_cents: 10838, orig_amount_cents: 10000, orig_currency: 'EUR', paid: { m_ana: 10838 }, owed: { m_ana: 5419, m_ben: 5419 }, occurred_on: '2026-09-10' };

test('amounts parse by value', () => {
  assert.equal(amountQuery('45'), 4500);
  assert.equal(amountQuery('$45'), 4500);
  assert.equal(amountQuery('45.5'), 4550);
  assert.equal(amountQuery('1,800.00'), 180000);
  assert.equal(amountQuery('rent'), null);
  assert.equal(amountQuery('45.555'), null);
});

test('every word must match; case and accents do not matter', () => {
  assert.ok(matchesQuery(tacos, flat, 'TACOS'));
  assert.ok(matchesQuery(tacos, flat, 'tacos benjamin'));
  assert.ok(matchesQuery(tacos, flat, 'birthday'));
  assert.ok(matchesQuery(rent, flat, 'rent & mortgage'.split(' ')[0]));
  assert.ok(matchesQuery(rent, flat, '2026-10'));
  assert.ok(!matchesQuery(tacos, flat, 'tacos rent'));
  assert.ok(matchesQuery(tacos, flat, ''));
});

test('an amount finds the expense by value, including what was paid abroad', () => {
  assert.ok(matchesQuery(tacos, flat, '$45'));
  assert.ok(matchesQuery(tacos, flat, '45.00'));
  assert.ok(!matchesQuery(tacos, flat, '46'));
  assert.ok(matchesQuery(dinner, trip, '100'), 'the euro amount typed on the receipt');
  assert.ok(matchesQuery(dinner, trip, '108.38'), 'the converted amount');
});

test('across groups: newest first, group names searchable, deleted never found', () => {
  const loaded = [{ group: flat, entries: [rent, tacos, pay, gone] }, { group: trip, entries: [dinner] }];
  assert.deepEqual(searchGroups(loaded, 'ana').map((r) => r.entry.id), ['e_2', 'e_3', 'e_1', 'e_5']);
  assert.deepEqual(searchGroups(loaded, 'lisbon').map((r) => r.entry.id), ['e_5']);
  assert.deepEqual(searchGroups(loaded, 'payment').map((r) => r.entry.id), ['e_3']);
  assert.deepEqual(searchGroups(loaded, 'deleted'), []);
  assert.deepEqual(searchGroups(loaded, '   '), []);
  assert.equal(searchGroups(loaded, 'ana', 2).length, 2);
});
