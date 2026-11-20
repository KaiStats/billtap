/**
 * Carrying a restaurant split into a group: exact shares, unclaimed dishes
 * stay with the host, and anyone who already paid at the table is not asked
 * twice.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntry, balances } from '../shared/group-ledger.js';
import { billToEntries } from './lib/billToGroup.js';

const members = [{ id: 'm_host', name: 'Kai' }, { id: 'm_ana', name: 'Ana' }, { id: 'm_ben', name: 'Ben' }];
const ids = members.map((m) => m.id);
const session = {
  title: 'Mariposa',
  total_amount: 100,
  participants: [
    { name: 'ana', amount_owed: 30, payment_status: 'paid', paid_amount: 30 },
    { name: 'Ben', amount_owed: 45.5, payment_status: 'unpaid' },
  ],
};

test('exact shares, the unclaimed rest on the host, and table payments recorded', () => {
  const { expense, payments } = billToEntries(session, members, 'm_host');
  assert.deepEqual(expense.split.amounts, { m_ana: 3000, m_ben: 4550, m_host: 2450 });
  assert.equal(expense.amount_cents, 10000);
  assert.deepEqual(payments.map((p) => [p.from, p.to, p.amount_cents]), [['m_ana', 'm_host', 3000]]);

  const e = normalizeEntry(expense, ids).entry;
  const p = { ...normalizeEntry(payments[0], ids).entry, status: 'confirmed' };
  // Ana paid at the table and owes nothing more; Ben still owes his share.
  assert.deepEqual(balances(ids, [e, p]), { m_host: 4550, m_ana: 0, m_ben: -4550 });
});

test('the expense remembers which split it came from, so Spending counts the meal once', () => {
  const linked = billToEntries({ ...session, id: 'sess_abc123' }, members, 'm_host');
  assert.equal(linked.expense.split_id, 'sess_abc123');
  const unlinked = billToEntries({ ...session, id: undefined }, members, 'm_host');
  assert.ok(!('split_id' in unlinked.expense));
});
