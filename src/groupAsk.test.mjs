/**
 * "Ask your ledger" answers from the entries, exactly, and admits when a
 * question is not one it can work out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, periodOf } from '../shared/group-ask.js';

const members = [
  { id: 'm_ana', name: 'Ana' }, { id: 'm_ben', name: 'Ben' }, { id: 'm_cy', name: 'Cy' },
];
const e = (o) => ({ type: 'expense', status: 'confirmed', ...o });
const entries = [
  e({ id: '1', description: 'Airbnb', category: 'travel', amount_cents: 90000, occurred_on: '2026-10-02', paid: { m_ana: 90000 }, owed: { m_ana: 30000, m_ben: 30000, m_cy: 30000 } }),
  e({ id: '2', description: 'Sushi', category: 'dining', amount_cents: 12000, occurred_on: '2026-10-03', paid: { m_ben: 12000 }, owed: { m_ana: 4000, m_ben: 4000, m_cy: 4000 } }),
  e({ id: '3', description: 'Tacos', category: 'dining', amount_cents: 3000, occurred_on: '2026-11-05', paid: { m_cy: 3000 }, owed: { m_ana: 1000, m_ben: 1000, m_cy: 1000 } }),
  { id: '4', type: 'payment', status: 'confirmed', amount_cents: 10000, occurred_on: '2026-11-06', paid: { m_cy: 10000 }, owed: { m_ana: 10000 } },
  { id: '5', type: 'payment', status: 'reported', amount_cents: 26000, occurred_on: '2026-11-07', paid: { m_ben: 26000 }, owed: { m_ana: 26000 } },
];
const ctx = { members, entries, me: 'm_ana', today: '2026-11-17' };

test('periods resolve to real date ranges', () => {
  assert.deepEqual(periodOf(' last month ', '2026-01-10'), { from: '2025-12-01', to: '2025-12-31', label: 'last month' });
  assert.deepEqual(periodOf(' in october ', '2026-11-17'), { from: '2026-10-01', to: '2026-10-31', label: 'in October 2026' });
  assert.equal(periodOf(' in december ', '2026-11-17').from, '2025-12-01', 'the most recent December');
  assert.equal(periodOf(' last 7 days ', '2026-11-17').from, '2026-11-11');
  assert.equal(periodOf(' ever ', '2026-11-17'), null);
});

test('who owes me the most, from confirmed entries only', () => {
  // Ana: paid 90000, owes 35000, received 10000 confirmed -> +45000.
  // Ben's reported $260 is not counted.
  const r = ask('Who owes me the most?', ctx);
  assert.match(r.answer, /owes you the most/);
  const total = r.lines.reduce((s, l) => s + Number(l.value.replace(/[$,]/g, '')), 0);
  assert.equal(total, 450);
});

test('eating out, all time and by month', () => {
  assert.match(ask('How much did we spend eating out?', ctx).answer, /\$150\.00 on dining out/);
  assert.match(ask('how much did we spend on restaurants in november', ctx).answer, /\$30\.00 on dining out in November 2026/);
});

test('what the trip cost, with a per-person figure', () => {
  const r = ask('What did our vacation cost?', ctx);
  assert.match(r.answer, /cost \$1,050\.00, about \$350\.00 a person/);
  assert.match(r.basis, /3 expenses/);
});

test('who has not settled up mentions unconfirmed payments without counting them', () => {
  const r = ask("Who hasn't settled their balance?", ctx);
  assert.deepEqual(r.lines.map((l) => l.label), ['Ben', 'Cy']);
  assert.match(r.basis, /1 payment is reported but not yet confirmed/);
});

test('how much did I spend is my share, not what I fronted', () => {
  const r = ask('How much did I spend this month?', ctx);
  assert.equal(r.answer, 'Your share this month was $10.00.');
  assert.match(ask('how much did Ben pay', ctx).answer, /Ben paid \$120\.00/);
});

test('biggest expense', () => {
  assert.match(ask("what was our biggest expense", ctx).answer, /Airbnb: \$900\.00/);
});

test('questions it cannot work out get suggestions, not a guess', () => {
  const r = ask('Should we go to Hawaii next?', ctx);
  assert.equal(r.matched, false);
  assert.ok(r.lines.length >= 4);
});

test('a question about me before choosing who I am says so', () => {
  assert.match(ask('who owes me', { ...ctx, me: null }).answer, /which person you are/);
});
