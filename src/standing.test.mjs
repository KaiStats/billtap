/**
 * shared/standing.js: Home, the settlement center and People all read these
 * numbers, so they must equal what the group's own Balances tab shows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { balances, normalizeEntry, simplifyDebts } from '../shared/group-ledger.js';
import { entryEffect, groupOutstanding, groupStanding, netByCurrency, recentActivity, standingLines, totalsByCurrency } from '../shared/standing.js';

const [ANA, BEN, CY] = ['m_ana', 'm_ben', 'm_cy'];
const members = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }, { id: CY, name: 'Cy' }];
const ids = members.map((m) => m.id);
const flat = { id: 'g1', name: 'Flat', currency: 'USD', members };
const trip = { id: 'g2', name: 'Lisbon', currency: 'EUR', members };

function expense(amount, paidBy, extra = {}) {
  const r = normalizeEntry({ description: 'x', amount, paid_by: paidBy, split: { mode: 'equal', members: ids } }, ids);
  assert.ok(!('error' in r), r.error);
  return { id: `e_${Math.random().toString(36).slice(2, 12)}`, ...r.entry, status: 'confirmed', ...extra };
}
const payment = (from, to, cents, status = 'confirmed') => ({ id: 'e_pay0000001', type: 'payment', description: 'Payment', paid: { [from]: cents }, owed: { [to]: cents }, amount_cents: cents, status });

test('a group standing equals the Balances tab plan, seen from me', () => {
  const entries = [expense('90', ANA), expense('30', CY)];
  const plan = simplifyDebts(balances(ids, entries), ids);
  const s = groupStanding({ group: flat, entries, me: BEN });
  assert.equal(s.unknownMe, false);
  assert.deepEqual(s.owe.map((p) => [p.to, p.cents]), plan.filter((p) => p.from === BEN).map((p) => [p.to, p.cents]));
  assert.equal(s.owed.length, 0);
  assert.equal(s.owe.reduce((n, p) => n + p.cents, 0), 4000);
  const a = groupStanding({ group: flat, entries, me: ANA });
  assert.equal(a.owed.reduce((n, p) => n + p.cents, 0), 5000);
});

test('unknown or departed "me" is never guessed', () => {
  const entries = [expense('90', ANA)];
  assert.equal(groupStanding({ group: flat, entries, me: null }).unknownMe, true);
  assert.equal(groupStanding({ group: flat, entries, me: 'm_gone' }).unknownMe, true);
  assert.deepEqual(totalsByCurrency([groupStanding({ group: flat, entries, me: null })]), {});
});

test('a reported payment moves nothing; a confirmed one does', () => {
  const base = [expense('90', ANA)];
  const reported = groupStanding({ group: flat, entries: [...base, payment(BEN, ANA, 3000, 'reported')], me: BEN });
  assert.equal(reported.owe[0].cents, 3000);
  const confirmed = groupStanding({ group: flat, entries: [...base, payment(BEN, ANA, 3000)], me: BEN });
  assert.equal(confirmed.owe.length, 0);
});

test('payments to confirm are counted only for a bookkeeper', () => {
  const entries = [expense('90', ANA), payment(BEN, ANA, 3000, 'reported')];
  assert.equal(groupStanding({ group: flat, entries, me: ANA, canEdit: true }).toConfirm, 1);
  assert.equal(groupStanding({ group: flat, entries, me: ANA, canEdit: false }).toConfirm, 0);
});

test('totals stay per currency; euros and dollars are never added', () => {
  const s1 = groupStanding({ group: flat, entries: [expense('90', ANA)], me: BEN });
  const s2 = groupStanding({ group: trip, entries: [expense('60', BEN)], me: BEN });
  assert.deepEqual(totalsByCurrency([s1, s2]), { USD: { owe: 3000, owed: 0 }, EUR: { owe: 0, owed: 4000 } });
});

test('lines are largest first and carry group and member', () => {
  const s1 = groupStanding({ group: flat, entries: [expense('90', ANA)], me: BEN });
  const s2 = groupStanding({ group: trip, entries: [expense('300', ANA)], me: BEN });
  const lines = standingLines([s1, s2]);
  assert.deepEqual(lines.map((l) => [l.dir, l.name, l.cents, l.currency, l.group.id]), [
    ['owe', 'Ana', 10000, 'EUR', 'g2'],
    ['owe', 'Ana', 3000, 'USD', 'g1'],
  ]);
  assert.equal(lines[0].member, ANA);
});

test('recent activity merges groups newest first, skips deleted, names payers', () => {
  const a = expense('12', ANA, { description: 'Coffee', created_date: '2026-11-02T10:00:00Z' });
  const b = expense('40', CY, { description: 'Gas', created_date: '2026-11-03T10:00:00Z' });
  const gone = expense('5', BEN, { description: 'Gone', created_date: '2026-11-04T10:00:00Z', deleted_at: '2026-11-04T11:00:00Z' });
  const pay = { ...payment(BEN, ANA, 500), created_date: '2026-11-01T00:00:00Z' };
  const out = recentActivity([{ group: flat, entries: [a, gone, pay] }, { group: trip, entries: [b] }], 10);
  assert.deepEqual(out.map((i) => [i.description, i.who, i.groupName, i.currency]), [
    ['Gas', 'Cy', 'Lisbon', 'EUR'], ['Coffee', 'Ana', 'Flat', 'USD'], ['Payment', 'Ben', 'Flat', 'USD'],
  ]);
  assert.equal(out[2].to, 'Ana');
  assert.equal(recentActivity([{ group: flat, entries: [a, b] }], 1).length, 1);
});

test('net position is owed minus owe, per currency, and never mixes currencies', () => {
  // Ben owes Ana in the flat (USD); Ana owes Cy in the trip (EUR).
  const flatS = groupStanding({ group: flat, entries: [expense('90', ANA)], me: ANA });
  const tripS = groupStanding({ group: trip, entries: [expense('60', CY)], me: ANA });
  const totals = totalsByCurrency([flatS, tripS]);
  const net = netByCurrency(totals);
  assert.equal(net.USD, totals.USD.owed - totals.USD.owe);
  assert.equal(net.USD, 6000);
  assert.equal(net.EUR, -2000);
  assert.deepEqual(Object.keys(net).sort(), ['EUR', 'USD']);
  assert.deepEqual(netByCurrency({}), {});
});

test('outstanding in a group is the settle-up plan added up, and zero when square', () => {
  const entries = [expense('90', ANA)]; // Ben and Cy each owe Ana 30
  assert.equal(groupOutstanding(flat, entries), 6000);
  const plan = simplifyDebts(balances(ids, entries), ids);
  assert.equal(groupOutstanding(flat, entries), plan.reduce((n, p) => n + p.cents, 0));
  assert.equal(groupOutstanding(flat, []), 0);
});

test('entryEffect says what one entry did to you, and agrees with balances()', () => {
  const ids = [ANA, BEN, CY];
  const lunch = normalizeEntry({ description: 'Lunch', amount: '90', paid_by: ANA, split: { mode: 'equal', members: ids } }, ids).entry;
  assert.deepEqual(entryEffect(lunch, ANA), { kind: 'lent', cents: 6000 });
  assert.deepEqual(entryEffect(lunch, BEN), { kind: 'borrowed', cents: 3000 });
  for (const id of ids) {
    const e = entryEffect(lunch, id);
    const signed = e.kind === 'lent' ? e.cents : e.kind === 'borrowed' ? -e.cents : 0;
    assert.equal(signed, balances(ids, [lunch])[id], `matches balances() for ${id}`);
  }
  // Paid exactly your share: nothing moves.
  const even = normalizeEntry({ description: 'Taxi', amount: '30', paid_by: CY, split: { mode: 'equal', members: [CY] } }, ids).entry;
  assert.deepEqual(entryEffect(even, CY), { kind: 'none', cents: 0 });
  assert.deepEqual(entryEffect(even, ANA), { kind: 'none', cents: 0 });

  const pay = normalizeEntry({ type: 'payment', amount: '30', from: BEN, to: ANA }, ids).entry;
  assert.deepEqual(entryEffect(pay, BEN), { kind: 'paid', cents: 3000 });
  assert.deepEqual(entryEffect(pay, ANA), { kind: 'received', cents: 3000 });
  assert.deepEqual(entryEffect(pay, CY), { kind: 'none', cents: 0 });
  // Reported, not confirmed: it is shown as waiting, never as money moved.
  assert.deepEqual(entryEffect({ ...pay, status: 'reported' }, ANA), { kind: 'pending', cents: 3000 });
  assert.deepEqual(entryEffect({ ...lunch, deleted_at: '2026-12-01' }, ANA), { kind: 'none', cents: 0 });
  assert.deepEqual(entryEffect(lunch, null), { kind: 'none', cents: 0 });
});
