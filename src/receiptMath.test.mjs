/**
 * The receipt arithmetic that used to cost a network round trip.
 *
 * Shared between the browser and /api/fn/validateReceiptParse, so these run
 * against the one implementation both use — the point of moving it to
 * shared/receipt-math.js was that two copies would drift and the diner would
 * see one answer while the server believed another.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validateReceiptParse, parseConfidence, reconcileReceipt, suspectLine } from '../shared/receipt-math.js';

test('a receipt whose numbers agree is valid', () => {
  const out = validateReceiptParse({
    items: [{ name: 'A', price: 10 }, { name: 'B', price: 5 }], tax: 1.2, tip: 3, total: 19.2,
  });
  assert.equal(out.valid, true);
  assert.deepEqual(out.warnings, []);
  assert.equal(out.item_sum, 15);
  assert.equal(out.calculated_total, 19.2);
});

test('quantity counts toward the item sum', () => {
  const out = validateReceiptParse({ items: [{ name: 'Tea', price: 3.25, quantity: 3 }] });
  assert.equal(out.item_sum, 9.75);
});

test('cents do not drift into floating point', () => {
  const out = validateReceiptParse({ items: [{ name: 'A', price: 0.1 }, { name: 'B', price: 0.2 }] });
  assert.equal(out.item_sum, 0.3);
});

test('a total that disagrees by more than a nickel is flagged', () => {
  const out = validateReceiptParse({ items: [{ name: 'A', price: 10 }], total: 25 });
  assert.equal(out.valid, false);
  assert.match(out.warnings[0], /\$10\.00.*\$25\.00/);
});

test('a rounding-sized difference is not flagged', () => {
  assert.equal(validateReceiptParse({ items: [{ name: 'A', price: 10 }], total: 10.04 }).valid, true);
});

test('a non-array items field is an error, not a crash', () => {
  assert.equal(validateReceiptParse({ items: 'nope' }).error, 'Invalid items array');
  assert.equal(validateReceiptParse({}).error, 'Invalid items array');
});

test('warnings are capped so a garbage scan cannot flood the screen', () => {
  const items = Array.from({ length: 20 }, () => ({ name: '', price: -1 }));
  assert.equal(validateReceiptParse({ items }).warnings.length, 5);
});

// ── The confidence the review screen acts on ────────────────────────────────

test('a clean parse is high confidence, so the editor stays shut', () => {
  const result = validateReceiptParse({ items: [{ name: 'A', price: 10 }], total: 10 });
  assert.equal(parseConfidence(result).confidence, 'high');
});

test('numbers that do not reconcile are low confidence', () => {
  // Low is what opens the editor by itself, so it is reserved for a receipt
  // that genuinely does not add up — being wrong here asks someone to check
  // nineteen fields that were already right.
  const result = validateReceiptParse({ items: [{ name: 'A', price: 10 }], total: 40 });
  const confidence = parseConfidence(result);
  assert.equal(confidence.confidence, 'low');
  assert.equal(confidence.issues.sumMismatch, true);
  assert.equal(confidence.issues.calculatedTotal, '10.00');
});

test('an unreadable price is low confidence too', () => {
  const result = validateReceiptParse({ items: [{ name: 'A', price: 'abc' }] });
  assert.equal(parseConfidence(result).confidence, 'low');
});

test('a nameless item is worth a look but does not force the editor open', () => {
  const result = validateReceiptParse({ items: [{ name: '  ', price: 10 }], total: 10 });
  const confidence = parseConfidence(result);
  assert.equal(confidence.confidence, 'medium');
  assert.equal(confidence.issues.sumMismatch, undefined);
});

test('an invalid input yields no confidence rather than a false one', () => {
  assert.equal(parseConfidence(validateReceiptParse({ items: null })), null);
  assert.equal(parseConfidence(null), null);
});

// ── Live reconciliation against the printed total ──────────────────────────

test('a bill that adds up to the printed total matches', () => {
  const r = reconcileReceipt({ items: [{ price: 20 }, { price: 10, quantity: 2 }], tax: 3.2, scannedTip: 0, printedTotal: 43.2 });
  assert.equal(r.status, 'match');
  assert.equal(r.calculated, 43.2);
  assert.equal(r.difference, 0);
});

test('a misread line shows as a signed gap against the printed total', () => {
  const r = reconcileReceipt({ items: [{ price: 2 }, { price: 10 }], tax: 1, scannedTip: 0, printedTotal: 31 });
  assert.equal(r.status, 'mismatch');
  assert.equal(r.difference, -18, 'the bill is $18 short of what the receipt says');
});

test('fixing the misread line clears the mismatch', () => {
  const r = reconcileReceipt({ items: [{ price: 20 }, { price: 10 }], tax: 1, scannedTip: 0, printedTotal: 31 });
  assert.equal(r.status, 'match');
});

test('the printed tip counts, so a receipt that already includes a tip matches', () => {
  const r = reconcileReceipt({ items: [{ price: 40 }], tax: 0, scannedTip: 8, printedTotal: 48 });
  assert.equal(r.status, 'match');
});

test('a few cents of rounding is not a mismatch', () => {
  const r = reconcileReceipt({ items: [{ price: 9.99 }, { price: 9.99 }, { price: 9.99 }], tax: 0, scannedTip: 0, printedTotal: 30 });
  assert.equal(r.status, 'match');
});

test('a receipt with no printed total cannot be checked, and says so', () => {
  const r = reconcileReceipt({ items: [{ price: 12 }], tax: 1, scannedTip: 0, printedTotal: 0 });
  assert.equal(r.status, 'no_total');
  assert.equal(r.calculated, 13);
});

test('cents are exact: no floating-point residue in the gap', () => {
  const r = reconcileReceipt({ items: [{ price: 0.1 }, { price: 0.2 }], tax: 0, scannedTip: 0, printedTotal: 1 });
  assert.equal(r.difference, -0.7);
});

// ── suspectLine: point at the one line that explains the gap ────────────────

test('a line read twice is named when the bill is over by exactly that line', () => {
  const items = [{ price: 12.5 }, { price: 8 }, { price: 8.75 }];
  assert.deepEqual(suspectLine(items, 8.75), { index: 2, reason: 'extra' });
});

test('a quantity read too high is named when the bill is over by one unit', () => {
  const items = [{ price: 4.5, quantity: 2 }, { price: 11 }];
  assert.deepEqual(suspectLine(items, 4.5), { index: 0, reason: 'quantity' });
});

test('two lines that both fit, a short bill, or no gap name nothing', () => {
  assert.equal(suspectLine([{ price: 6 }, { price: 6 }], 6), null, 'ambiguous: never guess');
  assert.equal(suspectLine([{ price: 6 }], -6), null, 'a missing line cannot be pointed at');
  assert.equal(suspectLine([{ price: 6 }], 0.03), null, 'inside the rounding the check already forgives');
  assert.equal(suspectLine([{ price: 6 }], 7), null);
  assert.equal(suspectLine(null, 6), null);
});
