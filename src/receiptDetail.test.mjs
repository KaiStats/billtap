/**
 * Scanned receipts for Groups: duplicates are flagged (and, when a duplicate
 * explains a mismatch exactly, marked as probably read twice), discounts and
 * fees are kept off the item lines, and a line of three splits into three.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsFromScan, splitLine } from '../shared/receipt-detail.js';

const M = ['m_a', 'm_b'];

test('a coupon and a delivery fee stay off the items and the total still checks', () => {
  const r = itemsFromScan({
    items: [{ name: 'Milk', price: 4.5 }, { name: 'Eggs', price: 6 }],
    tax: 0.5, tip: 2, fees: 3.99, discount: 1.5, total: 15.49,
  }, M);
  assert.equal(r.itemsCents, 1050);
  assert.deepEqual(r.extras, { tax: 50, tip: 200, fees: 399, discount: 150 });
  assert.equal(r.mismatchCents, 0);
  assert.deepEqual(r.items[0].members, M);
});

test('two identical lines are flagged, and the one that explains a mismatch is marked read twice', () => {
  const r = itemsFromScan({
    items: [{ name: 'Burger', price: 12 }, { name: 'Fries', price: 4 }, { name: 'burger', price: 12 }],
    tax: 0, tip: 0, total: 16,
  }, M);
  assert.equal(r.mismatchCents, 1200);
  assert.ok(r.items[0].flags.includes('duplicate'));
  assert.ok(!r.items[0].flags.includes('read twice?'), 'the first copy stays unmarked');
  assert.ok(r.items[2].flags.includes('read twice?'));
});

test('two real burgers that add up are flagged as a question, not an error', () => {
  const r = itemsFromScan({ items: [{ name: 'Burger', price: 12 }, { name: 'Burger', price: 12 }], total: 24 }, M);
  assert.equal(r.mismatchCents, 0);
  assert.ok(r.items.every((i) => i.flags.includes('duplicate') && !i.flags.includes('read twice?')));
});

test('uncertain and zero-price lines are flagged for a person to check', () => {
  const r = itemsFromScan({ items: [{ name: 'B?d', price: 3, uncertain: true }, { name: 'Bag', price: 0 }], total: 3 }, M);
  assert.deepEqual(r.items.map((i) => i.flags), [['uncertain'], ['no price']]);
});

test('a line of three iced teas splits into three lines of one', () => {
  const [line] = itemsFromScan({ items: [{ name: 'Iced tea', price: 3.25, quantity: 3 }], total: 9.75 }, M).items;
  assert.equal(line.cents, 975);
  const parts = splitLine(line);
  assert.deepEqual(parts.map((p) => [p.name, p.cents]), [['Iced tea (1 of 3)', 325], ['Iced tea (2 of 3)', 325], ['Iced tea (3 of 3)', 325]]);
});
