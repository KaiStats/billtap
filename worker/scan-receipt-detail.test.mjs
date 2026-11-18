/**
 * The detailed receipt read Groups asks for (?detail=1): discounts and fees
 * kept out of the items, and uncertain lines flagged. The restaurant read is
 * unchanged, which worker/scan-receipt.test.mjs already holds; these hold that
 * the two modes stay separate.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalise, onRequestPost as scanReceipt, schemaFor } from './routes/scan-receipt.js';
import { validateReceiptParse } from '../shared/receipt-math.js';

const KEY_ENV = { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'test-model' };
const request = (detail) => new Request(`https://billtap.app/api/scan-receipt${detail ? '?detail=1' : ''}`, {
  method: 'POST', headers: { 'Content-Type': 'image/png' }, body: new Uint8Array([1, 2, 3]),
});

const READ = {
  title: 'Safeway',
  items: [{ name: 'Milk', price: 4.5, quantity: 1 }, { name: 'Bxxd', price: 3, quantity: 1, uncertain: true }],
  tax: 0.5, tip: 0, discount: 2, fees: 1, total: 7,
};

function stubModel() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(READ) }] } }] }), { status: 200 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('detail mode asks for discounts, fees and uncertain lines; the plain read does not', async () => {
  const stub = stubModel();
  try {
    const plain = await (await scanReceipt({ request: request(false), env: KEY_ENV })).json();
    const detailed = await (await scanReceipt({ request: request(true), env: KEY_ENV })).json();
    const [plainCall, detailCall] = stub.calls;
    assert.doesNotMatch(plainCall.contents[0].parts[0].text, /discount/);
    assert.match(detailCall.contents[0].parts[0].text, /discount/);
    assert.ok(detailCall.generationConfig.responseSchema.properties.fees);
    assert.equal(plainCall.generationConfig.responseSchema.properties.fees, undefined);

    assert.equal(plain.discount, undefined, 'a restaurant scan shape is unchanged');
    assert.equal(plain.items[1].uncertain, undefined);
    assert.equal(detailed.discount, 2);
    assert.equal(detailed.fees, 1);
    assert.equal(detailed.items[1].uncertain, true);
  } finally { stub.restore(); }
});

test('the totals check counts fees and subtracts discounts', () => {
  assert.equal(validateReceiptParse(READ).valid, true);
  assert.equal(validateReceiptParse({ ...READ, discount: 0 }).valid, false);
  const restaurant = { items: [{ name: 'A', price: 10, quantity: 1 }], tax: 1, tip: 2, total: 13 };
  assert.equal(validateReceiptParse(restaurant).valid, true, 'unchanged without the new fields');
});

test('a negative discount from the model is read as a discount', () => {
  assert.equal(normalise({ ...READ, discount: -2 }, true).discount, 2);
  assert.equal(schemaFor(false).properties.discount, undefined);
});
