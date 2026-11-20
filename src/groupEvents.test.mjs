/** shared/group-events.js: edits are described exactly, comments are cleaned, actors are never invented. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanActor, cleanComment, describeEvent, entryDiff, MAX_COMMENT } from '../shared/group-events.js';

const nameOf = (id) => ({ m_a: 'Ana', m_b: 'Ben' })[id] || 'Someone';
const before = { description: 'Tacos', amount_cents: 4500, paid: { m_a: 4500 }, owed: { m_a: 2250, m_b: 2250 }, split: { mode: 'equal' }, category: 'dining', occurred_on: '2026-11-02', note: null, status: 'confirmed' };

test('entryDiff reports only what changed, before and after', () => {
  assert.deepEqual(entryDiff(before, { ...before, status: 'x', updated_date: 'y' }), {});
  const after = { ...before, amount_cents: 5000, owed: { m_a: 2500, m_b: 2500 } };
  assert.deepEqual(entryDiff(before, after), { amount_cents: [4500, 5000], owed: [before.owed, after.owed] });
  assert.deepEqual(entryDiff(before, { ...before, split: { mode: 'shares' } }).split_mode, ['equal', 'shares']);
});

test('describeEvent says it in words, with money in the group currency', () => {
  const after = { ...before, amount_cents: 5000, paid: { m_b: 5000 }, description: 'Tacos al pastor' };
  const line = describeEvent({ kind: 'edited', diff: entryDiff(before, after) }, { nameOf, currency: 'USD', actorName: 'Ana' });
  assert.equal(line, 'Ana renamed it from “Tacos”, changed the amount from $45.00 to $50.00, changed who paid from Ana to Ben');
  assert.equal(describeEvent({ kind: 'edited', diff: entryDiff(before, { ...before, owed: { m_a: 4500 } }) }, { nameOf }), 'Someone changed who shares it');
  assert.equal(describeEvent({ kind: 'edited', diff: entryDiff(before, { ...before, owed: { m_a: 3000, m_b: 1500 } }) }, { nameOf }), 'Someone changed the shares');
  // A new amount with the same payer and the same people is just a new amount.
  const bigger = { ...before, amount_cents: 6000, paid: { m_a: 6000 }, owed: { m_a: 3000, m_b: 3000 } };
  assert.equal(describeEvent({ kind: 'edited', diff: entryDiff(before, bigger) }, { nameOf, actorName: 'Ana' }), 'Ana changed the amount from $45.00 to $60.00');
  const twoPayers = { ...before, paid: { m_a: 2000, m_b: 2500 } };
  assert.equal(describeEvent({ kind: 'edited', diff: entryDiff({ ...before, paid: { m_a: 2500, m_b: 2000 } }, twoPayers) }, { nameOf }), 'Someone changed how much each person paid');
  assert.equal(describeEvent({ kind: 'created' }, { nameOf, actorName: null }), 'Someone added it');
  assert.equal(describeEvent({ kind: 'payment_confirmed' }, { nameOf }), 'Marked as arrived');
  assert.equal(describeEvent({ kind: 'edited', diff: { amount_cents: [1000, 2000] } }, { nameOf, currency: 'EUR' }), 'Someone changed the amount from €10.00 to €20.00');
});

test('comments: trimmed, capped, control characters removed, empty refused', () => {
  assert.equal(cleanComment('  hi  '), 'hi');
  assert.equal(cleanComment('a\u0000b\u0007c'), 'abc');
  assert.equal(cleanComment('line1\r\nline2\n\n\n\nline3'), 'line1\nline2\n\nline3');
  assert.equal(cleanComment('x'.repeat(900)).length, MAX_COMMENT);
  assert.equal(cleanComment('   '), null);
  assert.equal(cleanComment(null), null);
  assert.equal(cleanComment('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>', 'stored as text; React escapes it on screen');
});

test('an actor is only a member of this group', () => {
  assert.equal(cleanActor('m_a', ['m_a', 'm_b']), 'm_a');
  assert.equal(cleanActor('m_z', ['m_a']), null);
  assert.equal(cleanActor({ id: 'm_a' }, ['m_a']), null);
});
