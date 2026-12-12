/**
 * The ledger math behind Groups: every split adds up to the penny, balances
 * always sum to zero, and the suggested payments actually settle everyone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  allocate, balances, computeShares, dueDates, formatCents, guessCategory, nextDate,
  normalizeEntry, occurrence, reminderText, simplifyDebts, spendingSummary, toCents,
} from '../shared/group-ledger.js';

const A = 'm_ana';
const B = 'm_ben';
const C = 'm_cy';
const D = 'm_dee';
const ALL = [A, B, C, D];

const sum = (m) => Object.values(m).reduce((s, v) => s + v, 0);

test('toCents and formatCents round-trip what people type', () => {
  assert.equal(toCents('$1,234.50'), 123450);
  assert.equal(toCents('24.5'), 2450);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.ok(Number.isNaN(toCents('abc')));
  assert.ok(Number.isNaN(toCents('')));
  assert.equal(formatCents(123450), '$1,234.50');
  assert.equal(formatCents(-5), '-$0.05');
  assert.equal(formatCents(500, { sign: true }), '+$5.00');
});

test('allocate never loses or invents a cent', () => {
  assert.deepEqual(allocate(10000, [A, B, C], [1, 1, 1]), { [A]: 3334, [B]: 3333, [C]: 3333 });
  for (const total of [1, 7, 99, 100, 10001, 123457]) {
    for (const weights of [[1, 1, 1], [2, 1, 0.5], [0.1, 0.2, 0.7], [3, 0, 1]]) {
      assert.equal(sum(allocate(total, [A, B, C], weights)), total, `${total} by ${weights}`);
    }
  }
  assert.equal(allocate(5, [A, B], [1, 0])[B], 0, 'a zero weight never gets a leftover cent');
  assert.deepEqual(allocate(-100, [A, B, C], [1, 1, 1]), { [A]: -34, [B]: -33, [C]: -33 }, 'refunds split too');
});

test('equal split covers only the people chosen', () => {
  const r = computeShares(9000, { mode: 'equal', members: [A, C, B] }, ALL);
  assert.deepEqual(r, { owed: { [A]: 3000, [B]: 3000, [C]: 3000 } });
  assert.match(computeShares(9000, { mode: 'equal', members: [] }, ALL).error, /at least one/);
  assert.match(computeShares(9000, { mode: 'equal', members: ['m_stranger'] }, ALL).error, /not in the group/);
});

test('exact amounts must add up, and the error says by how much', () => {
  assert.deepEqual(computeShares(5000, { mode: 'exact', amounts: { [A]: 2000, [B]: 3000 } }, ALL).owed, { [A]: 2000, [B]: 3000 });
  assert.match(computeShares(5000, { mode: 'exact', amounts: { [A]: 2000, [B]: 2000 } }, ALL).error, /\$10\.00 short/);
  assert.match(computeShares(5000, { mode: 'exact', amounts: { [A]: 4000, [B]: 2000 } }, ALL).error, /\$10\.00 over/);
});

test('percentages must total 100', () => {
  const r = computeShares(10001, { mode: 'percent', percents: { [A]: 50, [B]: 30, [C]: 20 } }, ALL);
  assert.equal(sum(r.owed), 10001);
  assert.match(computeShares(100, { mode: 'percent', percents: { [A]: 50, [B]: 30 } }, ALL).error, /80%/);
});

test('shares handle the family trip: two newborns at 0, kids at a half', () => {
  // The review: 14 people, two newborns, splitting a rental "evenly across
  // total humans doesn't make sense".
  const r = computeShares(280000, { mode: 'shares', shares: { [A]: 1, [B]: 1, [C]: 0.5, [D]: 0 } }, ALL);
  assert.deepEqual(r.owed, { [A]: 112000, [B]: 112000, [C]: 56000 });
  assert.equal(r.owed[D], undefined, 'a zero share owes nothing at all');
  assert.match(computeShares(100, { mode: 'shares', shares: { [A]: 0 } }, ALL).error, /at least one/);
});

test('itemized: tax and tip follow what each person had', () => {
  const spec = {
    mode: 'itemized',
    items: [
      { name: 'Steak', cents: 3000, members: [A] },
      { name: 'Salad', cents: 1000, members: [B] },
      { name: 'Fries', cents: 600, members: [A, B, C] },
    ],
  };
  // Items 4600, total 5520: 920 of tax and tip spread over 3200 / 1200 / 200.
  const r = computeShares(5520, spec, ALL);
  assert.equal(sum(r.owed), 5520);
  assert.deepEqual(r.owed, { [A]: 3840, [B]: 1440, [C]: 240 });
  assert.match(computeShares(5520, { mode: 'itemized', items: [{ name: 'X', cents: 100, members: [] }] }, ALL).error, /Choose who had "X"/);
});

test('balances sum to zero and simplifyDebts settles everyone exactly', () => {
  const entries = [
    { type: 'expense', paid: { [A]: 12000 }, owed: { [A]: 3000, [B]: 3000, [C]: 3000, [D]: 3000 } },
    { type: 'expense', paid: { [B]: 4000 }, owed: { [A]: 2000, [B]: 2000 } },
    { type: 'expense', paid: { [C]: 999 }, owed: { [C]: 333, [D]: 333, [B]: 333 } },
    { type: 'payment', paid: { [D]: 1000 }, owed: { [A]: 1000 } },
    { type: 'expense', paid: { [D]: 50000 }, owed: { [D]: 50000 }, deleted_at: '2026-01-01' },
  ];
  const bal = balances(ALL, entries);
  assert.equal(sum(bal), 0);
  assert.deepEqual(bal, { [A]: 6000, [B]: -1333, [C]: -2334, [D]: -2333 });

  const plan = simplifyDebts(bal, ALL);
  assert.ok(plan.length <= ALL.length - 1);
  const after = { ...bal };
  for (const p of plan) { after[p.from] += p.cents; after[p.to] -= p.cents; }
  assert.deepEqual(Object.values(after), [0, 0, 0, 0]);
});

test('simplifyDebts on a random ledger always clears it in at most n-1 payments', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 50; round++) {
    const entries = [];
    for (let i = 0; i < 30; i++) {
      const amount = 1 + Math.floor(rand() * 20000);
      const payer = ALL[Math.floor(rand() * 4)];
      const who = ALL.filter(() => rand() > 0.3);
      if (!who.length) continue;
      const r = computeShares(amount, { mode: 'equal', members: who }, ALL);
      entries.push({ type: 'expense', paid: { [payer]: amount }, owed: r.owed });
    }
    const bal = balances(ALL, entries);
    assert.equal(sum(bal), 0);
    const plan = simplifyDebts(bal, ALL);
    assert.ok(plan.length <= 3);
    for (const p of plan) { bal[p.from] += p.cents; bal[p.to] -= p.cents; assert.ok(p.cents > 0); }
    assert.ok(Object.values(bal).every((v) => v === 0));
  }
});

test('normalizeEntry recomputes the shares and never trusts the client maps', () => {
  const r = normalizeEntry({
    description: '  Costco   run ', amount: '120.00', paid_by: A,
    split: { mode: 'equal', members: [A, B, C] },
    owed: { [A]: 1 }, // ignored
    occurred_on: '2026-11-02',
  }, ALL);
  assert.equal(r.entry.description, 'Costco run');
  assert.equal(r.entry.category, 'groceries');
  assert.deepEqual(r.entry.paid, { [A]: 12000 });
  assert.deepEqual(r.entry.owed, { [A]: 4000, [B]: 4000, [C]: 4000 });

  assert.match(normalizeEntry({ description: 'x', amount: '0', paid_by: A, split: { mode: 'equal', members: [A] } }, ALL).error, /greater than zero/);
  assert.match(normalizeEntry({ description: 'x', amount: '10', paid_by: 'm_nobody', split: { mode: 'equal', members: [A] } }, ALL).error, /who paid/);
  assert.match(normalizeEntry({ description: '', amount: '10', paid_by: A, split: { mode: 'equal', members: [A] } }, ALL).error, /description/);

  const multi = normalizeEntry({ description: 'Cabin', amount_cents: 30000, paid_amounts: { [A]: 20000, [B]: 10000 }, split: { mode: 'equal', members: ALL } }, ALL);
  assert.deepEqual(multi.entry.paid, { [A]: 20000, [B]: 10000 });
  assert.match(normalizeEntry({ description: 'Cabin', amount_cents: 30000, paid_amounts: { [A]: 1 }, split: { mode: 'equal', members: ALL } }, ALL).error, /payers add up/);
});

test('a payment is stored in the same shape as an expense', () => {
  const r = normalizeEntry({ type: 'payment', from: B, to: A, amount: '13.33', method: 'venmo' }, ALL);
  assert.deepEqual(r.entry.paid, { [B]: 1333 });
  assert.deepEqual(r.entry.owed, { [A]: 1333 });
  assert.equal(r.entry.method, 'venmo');
  assert.match(normalizeEntry({ type: 'payment', from: A, to: A, amount: '1' }, ALL).error, /themselves/);
  const bal = balances(ALL, [r.entry]);
  assert.equal(bal[B], 1333);
  assert.equal(bal[A], -1333);
});

test('guessCategory reads ordinary descriptions', () => {
  assert.equal(guessCategory('November rent'), 'rent');
  assert.equal(guessCategory('Comcast internet'), 'utilities');
  assert.equal(guessCategory('Trader Joe\'s'), 'groceries');
  assert.equal(guessCategory('Airbnb Tahoe'), 'travel');
  assert.equal(guessCategory('Uber to airport'), 'transport');
  assert.equal(guessCategory('mystery'), 'other');
  assert.equal(guessCategory('Cabin rental'), 'travel', 'rent must not match inside rental');
  assert.equal(guessCategory('Groceries'), 'groceries');
  assert.equal(guessCategory('Gas station'), 'transport');
  assert.equal(guessCategory('Parenting book'), 'other', 'no match inside another word');
  // A rental is not rent (seen 11 Dec: "Boat rental" was filed as Rent & mortgage).
  assert.equal(guessCategory('Boat rental'), 'other');
  assert.equal(guessCategory('Bike rentals'), 'other');
  assert.equal(guessCategory('Car rental'), 'transport');
  assert.equal(guessCategory('Rental house in Tahoe'), 'travel');
  assert.equal(guessCategory('Rent for March'), 'rent');
  assert.equal(guessCategory('Rent and boat rental'), 'rent', 'real rent still wins when both are there');
});

test('spendingSummary counts spending, not repayments', () => {
  const entries = [
    { type: 'expense', amount_cents: 200000, category: 'rent', occurred_on: '2026-10-01', paid: { [A]: 200000 }, owed: { [A]: 100000, [B]: 100000 } },
    { type: 'expense', amount_cents: 8000, category: 'groceries', occurred_on: '2026-11-03', paid: { [B]: 8000 }, owed: { [A]: 4000, [B]: 4000 } },
    { type: 'payment', amount_cents: 50000, occurred_on: '2026-11-04', paid: { [B]: 50000 }, owed: { [A]: 50000 } },
  ];
  const s = spendingSummary([A, B], entries);
  assert.equal(s.spent, 208000);
  assert.equal(s.count, 2);
  assert.deepEqual(s.byCategory.map((c) => c.id), ['rent', 'groceries']);
  assert.deepEqual(s.byMonth, [{ month: '2026-10', cents: 200000 }, { month: '2026-11', cents: 8000 }]);
  assert.deepEqual(s.byMember[A], { share: 104000, paid: 200000 });
  assert.equal(spendingSummary([A, B], entries, { from: '2026-11-01' }).spent, 8000);
});

test('monthly rules keep their day and clamp short months', () => {
  assert.equal(occurrence('2026-01-31', 'month', 1), '2026-02-28');
  assert.equal(occurrence('2026-01-31', 'month', 2), '2026-03-31');
  assert.equal(occurrence('2024-02-29', 'year', 1), '2025-02-28');
  assert.equal(occurrence('2026-12-28', '2weeks', 1), '2027-01-11');
  const rule = { start_on: '2026-09-01', every: 'month' };
  assert.deepEqual(dueDates(rule, '2026-11-17'), ['2026-09-01', '2026-10-01', '2026-11-01']);
  assert.deepEqual(dueDates(rule, '2026-11-17', '2026-10-01'), ['2026-11-01']);
  assert.deepEqual(dueDates(rule, '2026-11-17', '2026-11-01'), []);
  assert.deepEqual(dueDates({ ...rule, until: '2026-10-15' }, '2026-11-17'), ['2026-09-01', '2026-10-01']);
  assert.equal(nextDate(rule, '2026-11-17'), '2026-12-01');
  assert.equal(dueDates({ start_on: '2020-01-01', every: 'week' }, '2026-11-17').length, 24, 'catch-up is capped');
});

test('a reminder names one debt and nobody else\'s', () => {
  const text = reminderText({ groupName: 'Lake trip', fromName: 'Ben', toName: 'Ana', cents: 1333, link: 'https://billtap.app/g/x' });
  assert.equal(text, 'Hi Ben, quick BillTap reminder for "Lake trip": you owe Ana $13.33. Details and pay links: https://billtap.app/g/x');
});

test('payerInput: one payer, or several that add up exactly, never a guess', async () => {
  const { payerInput, normalizeEntry: norm } = await import('../shared/group-ledger.js');
  assert.deepEqual(payerInput({ several: false, paidBy: 'm_a', totalCents: 1000 }), { input: { paid_by: 'm_a' }, left: 0 });
  const ok = payerInput({ several: true, amounts: { m_a: '20', m_b: '10.00', m_c: '' }, totalCents: 3000 });
  assert.deepEqual(ok, { input: { paid_amounts: { m_a: 2000, m_b: 1000 } }, left: 0 });
  assert.equal(payerInput({ several: true, amounts: { m_a: '20' }, totalCents: 3000 }).left, 1000);
  assert.match(payerInput({ several: true, amounts: { m_a: '20' }, totalCents: 3000 }).error, /\$10\.00 still to assign/);
  assert.match(payerInput({ several: true, amounts: { m_a: '40' }, totalCents: 3000 }).error, /\$10\.00 more than/);
  assert.match(payerInput({ several: true, amounts: { m_a: 'abc' }, totalCents: 3000 }).error, /as a number/);
  assert.match(payerInput({ several: true, amounts: {}, totalCents: 3000 }).error, /what each person paid/);
  // One name filled in is just one payer.
  assert.deepEqual(payerInput({ several: true, amounts: { m_a: '30', m_b: '0' }, totalCents: 3000 }).input, { paid_by: 'm_a' });
  // What the form produces is what the ledger accepts.
  const ids = ['m_a', 'm_b', 'm_c'];
  const r = norm({ description: 'Cabin', amount_cents: 3000, ...ok.input, split: { mode: 'equal', members: ids } }, ids);
  assert.deepEqual(r.entry.paid, { m_a: 2000, m_b: 1000 });
  // Foreign: typed in euros, converted in the same proportions, still exact.
  const f = norm({ description: 'Dinner', orig_currency: 'EUR', orig_amount_cents: 10001, fx_rate: 1.0837, paid_amounts: { m_a: 6667, m_b: 3334 }, split: { mode: 'equal', members: ids } }, ids, { currency: 'USD' });
  assert.equal(Object.values(f.entry.paid).reduce((a, b) => a + b, 0), f.entry.amount_cents);
});

test('localDate is the calendar date where the person is, not UTC', async () => {
  const { localDate } = await import('../shared/group-ledger.js');
  const d = new Date(2026, 10, 19, 23, 30); // 11:30 pm local, Nov 19
  assert.equal(localDate(d), '2026-11-19');
  assert.equal(localDate(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
});

test('whole-unit currencies: yen shares are whole yen and add up exactly', async () => {
  const { minorStep, normalizeEntry: norm, sharesIn } = await import('../shared/group-ledger.js');
  assert.equal(minorStep('USD'), 1);
  assert.equal(minorStep('JPY'), 100);
  assert.equal(minorStep('KRW'), 100);
  const ids = ['m_a', 'm_b', 'm_c'];
  const r = norm({ description: 'Ramen', amount_cents: 100000, paid_by: 'm_a', split: { mode: 'equal', members: ids } }, ids, { currency: 'JPY' });
  assert.deepEqual(Object.values(r.entry.owed).sort(), [33300, 33300, 33400].sort());
  assert.ok(Object.values(r.entry.owed).every((c) => c % 100 === 0));
  assert.equal(Object.values(r.entry.owed).reduce((a, b) => a + b, 0), 100000);
  assert.match(norm({ description: 'x', amount_cents: 100050, paid_by: 'm_a', split: { mode: 'equal', members: ids } }, ids, { currency: 'JPY' }).error, /JPY has no cents/);
  // The form preview is what gets stored.
  assert.deepEqual(sharesIn('JPY', 100000, { mode: 'equal', members: ids }, ids).owed, r.entry.owed);
  // Dollars are unchanged: cents, largest remainder.
  const usd = norm({ description: 'x', amount_cents: 1000, paid_by: 'm_a', split: { mode: 'equal', members: ids } }, ids);
  assert.deepEqual(Object.values(usd.entry.owed).sort(), [333, 333, 334].sort());
  // Paid in euros, kept in yen: converted to whole yen, shares whole yen.
  const f = norm({ description: 'Dinner', orig_currency: 'EUR', orig_amount_cents: 10001, fx_rate: 161.237, paid_by: 'm_a', split: { mode: 'equal', members: ids } }, ids, { currency: 'JPY' });
  assert.equal(f.entry.amount_cents % 100, 0);
  assert.ok(Object.values(f.entry.owed).every((c) => c % 100 === 0));
  assert.equal(Object.values(f.entry.owed).reduce((a, b) => a + b, 0), f.entry.amount_cents);
  assert.equal(Object.values(f.entry.paid).reduce((a, b) => a + b, 0), f.entry.amount_cents);
});
