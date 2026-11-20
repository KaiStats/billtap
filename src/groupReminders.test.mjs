/**
 * shared/group-reminders.js: the reminder amount is the Balances tab's amount,
 * money already on its way is never asked for twice, and a reminder never goes
 * out more than once in six days or on a guessed schedule.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { balances, normalizeEntry, simplifyDebts } from '../shared/group-ledger.js';
import {
  DEFAULT_POLICY, cleanEmail, maskEmail, owedBy, reminderDecision, sanitizePolicy,
} from '../shared/group-reminders.js';

const [ANA, BEN, CY] = ['m_ana', 'm_ben', 'm_cy'];
const members = [{ id: ANA }, { id: BEN }, { id: CY }];
const ids = members.map((m) => m.id);

function expense(amount, paidBy, split = { mode: 'equal', members: ids }) {
  const r = normalizeEntry({ description: 'x', amount, paid_by: paidBy, split }, ids);
  assert.ok(!('error' in r), r.error);
  return { ...r.entry, status: 'confirmed' };
}
function payment(from, to, cents, status = 'confirmed') {
  return { type: 'payment', paid: { [from]: cents }, owed: { [to]: cents }, amount_cents: cents, status };
}

// A Monday, 16:00 UTC — when the cron runs.
const MONDAY = new Date('2026-11-23T16:00:00Z');
const confirmed = { member_id: BEN, confirmed_at: '2026-11-01T00:00:00Z', last_sent_at: null };

test('sanitizePolicy: off unless it is a whole, sane weekly policy', () => {
  assert.equal(sanitizePolicy(null), null);
  assert.equal(sanitizePolicy({}), null);
  assert.equal(sanitizePolicy({ every: 'day', weekday: 1 }), null);
  assert.equal(sanitizePolicy({ every: 'week', weekday: 7 }), null);
  assert.equal(sanitizePolicy({ every: 'week', weekday: 1.5 }), null);
  assert.equal(sanitizePolicy({ every: 'week', weekday: 1, min_cents: -1 }), null);
  assert.equal(sanitizePolicy({ every: 'week', weekday: 1, min_cents: 100_001 }), null);
  assert.deepEqual(sanitizePolicy({ every: 'week', weekday: 3 }), { every: 'week', weekday: 3, min_cents: DEFAULT_POLICY.min_cents });
  assert.deepEqual(sanitizePolicy({ every: 'week', weekday: '0', min_cents: 0, extra: 'dropped' }), { every: 'week', weekday: 0, min_cents: 0 });
});

test('owedBy matches the Balances tab, creditor by creditor', () => {
  const entries = [expense('90', ANA), expense('30', CY)];
  const plan = simplifyDebts(balances(ids, entries), ids);
  for (const id of ids) {
    const o = owedBy(id, members, entries);
    const fromPlan = plan.filter((s) => s.from === id);
    assert.deepEqual(o.owes, fromPlan.map((s) => ({ to: s.to, cents: s.cents })));
    assert.equal(o.total, fromPlan.reduce((a, s) => a + s.cents, 0));
  }
  // Ben paid nothing: owes $40 total (30 + 10).
  assert.equal(owedBy(BEN, members, entries).total, 4000);
});

test('a reported payment is on its way: subtracted from what is due, never below zero', () => {
  const entries = [expense('90', ANA), payment(BEN, ANA, 2000, 'reported')];
  const o = owedBy(BEN, members, entries);
  assert.equal(o.total, 3000, 'the ledger is unmoved until the bookkeeper confirms');
  assert.equal(o.pending, 2000);
  assert.equal(o.due, 1000);
  const over = owedBy(BEN, members, [expense('90', ANA), payment(BEN, ANA, 9000, 'reported')]);
  assert.equal(over.due, 0);
  // A rejected payment is not on its way.
  assert.equal(owedBy(BEN, members, [expense('90', ANA), payment(BEN, ANA, 2000, 'rejected')]).pending, 0);
});

test('reminderDecision: sends only when every condition holds, and says why not otherwise', () => {
  const policy = sanitizePolicy({ every: 'week', weekday: 1, min_cents: 500 });
  const entries = [expense('90', ANA)];
  const base = { sub: confirmed, policy, members, entries, now: MONDAY };

  const ok = reminderDecision(base);
  assert.equal(ok.send, true);
  assert.equal(ok.owed.due, 3000);

  assert.equal(reminderDecision({ ...base, policy: null }).reason, 'off');
  assert.equal(reminderDecision({ ...base, now: new Date('2026-11-24T16:00:00Z') }).reason, 'not_today');
  assert.equal(reminderDecision({ ...base, sub: { ...confirmed, confirmed_at: null } }).reason, 'unconfirmed');
  assert.equal(reminderDecision({ ...base, sub: { ...confirmed, member_id: 'm_zed' } }).reason, 'not_a_member');
  assert.equal(reminderDecision({ ...base, members: [{ id: ANA }, { id: BEN, left: true }, { id: CY }] }).reason, 'not_a_member');
  assert.equal(reminderDecision({ ...base, sub: { ...confirmed, member_id: ANA } }).reason, 'below_minimum', 'Ana is owed, not owing');
  assert.equal(reminderDecision({ ...base, policy: { ...policy, min_cents: 3001 } }).reason, 'below_minimum');
  assert.equal(reminderDecision({ ...base, policy: { ...policy, min_cents: 0 }, entries: [] }).reason, 'below_minimum', 'a $0 minimum never emails someone who owes nothing');
});

test('reminderDecision: never twice inside six days, whatever the weekday says', () => {
  const policy = sanitizePolicy({ every: 'week', weekday: 1 });
  const entries = [expense('90', ANA)];
  const sentSaturday = { ...confirmed, last_sent_at: '2026-11-21T16:00:00Z' };
  assert.equal(reminderDecision({ sub: sentSaturday, policy, members, entries, now: MONDAY }).reason, 'sent_recently');
  const sentLastMonday = { ...confirmed, last_sent_at: '2026-11-16T16:00:05Z' };
  assert.equal(reminderDecision({ sub: sentLastMonday, policy, members, entries, now: MONDAY }).send, true, 'a week ago, a few seconds late, still goes');
});

test('emails: cleaned, validated, and masked for display', () => {
  assert.equal(cleanEmail('  Kai@BillTap.app '), 'kai@billtap.app');
  assert.equal(cleanEmail('not an email'), null);
  assert.equal(cleanEmail('a@b'), null);
  assert.equal(cleanEmail(`${'x'.repeat(250)}@b.co`), null);
  assert.equal(maskEmail('kai@billtap.app'), 'k•••@billtap.app');
  assert.equal(maskEmail('nope'), '');
});
