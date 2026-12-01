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

/**
 * The evening-dinner date bug. Entries went up with no date and the Worker
 * used UTC "today", so a dinner added at 6:30pm Pacific on 30 Nov was filed
 * on 1 Dec — and fell out of November on /spending. The date is now set on
 * the phone, from when the split happened.
 *
 * Run in a child process pinned to Pacific time, because the bug only exists
 * when local and UTC calendars disagree; in a UTC process (CI) the old code
 * would have passed this too.
 */
import { execFileSync } from 'node:child_process';

test('a bill added to a group is dated by the diner\'s calendar, not UTC', () => {
  const script = `
    import { billToEntries } from './src/lib/billToGroup.js';
    import { normalizeEntry } from './shared/group-ledger.js';
    const members = [{ id: 'm_host', name: 'Kai' }, { id: 'm_ana', name: 'Ana' }];
    const session = {
      id: 'sess_evening', title: 'Dinner', total_amount: 60,
      created_date: '2026-12-01T02:30:00.000Z', // 6:30pm Mon 30 Nov in Las Vegas
      participants: [
        { name: 'Kai', amount_owed: 30 },
        { name: 'Ana', amount_owed: 30, payment_status: 'paid', paid_amount: 30 },
      ],
    };
    const { expense, payments } = billToEntries(session, members, 'm_host', new Date('2026-12-01T16:00:00.000Z'));
    const stored = normalizeEntry(expense, members.map((m) => m.id), { currency: 'USD' });
    console.log(JSON.stringify({ expense: expense.occurred_on, payment: payments[0]?.occurred_on, stored: stored.entry?.occurred_on }));
  `;
  const run = (tz) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, TZ: tz }, encoding: 'utf8',
  }).trim());

  // Las Vegas: the meal was on the 30th, the next morning notwithstanding.
  assert.deepEqual(run('America/Los_Angeles'), { expense: '2026-11-30', payment: '2026-11-30', stored: '2026-11-30' });
  // The same split read on a phone in Tokyo is the 1st, there. Local, not fixed.
  assert.deepEqual(run('Asia/Tokyo'), { expense: '2026-12-01', payment: '2026-12-01', stored: '2026-12-01' });
});

test('a split with no timestamp is dated today, locally', () => {
  const { expense } = billToEntries({ total_amount: 10, participants: [{ name: 'Kai', amount_owed: 10 }] }, members, 'm_host', new Date(2026, 10, 30, 19, 0));
  assert.equal(expense.occurred_on, '2026-11-30');
});
