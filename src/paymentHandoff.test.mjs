/**
 * Remembering a trip to Venmo or Cash App, so the split can ask how it went.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { rememberHandoff, readHandoff, clearHandoff, methodName, HANDOFF_TTL_MS } =
  await import('./lib/paymentHandoff.js');

beforeEach(() => store.clear());

test('a handoff is remembered per split and per diner, in cents', () => {
  rememberHandoff('s1', 'p1', { method: 'venmo', amount: 21.404 });
  assert.deepEqual({ ...readHandoff('s1', 'p1'), at: 0 }, { method: 'venmo', amount: 21.4, at: 0 });
  assert.equal(readHandoff('s1', 'p2'), null, 'another diner on the same phone is not asked');
  assert.equal(readHandoff('s2', 'p1'), null, 'another split is not asked');
});

test('clearing it stops the question', () => {
  rememberHandoff('s1', 'p1', { method: 'cashapp', amount: 10 });
  clearHandoff('s1', 'p1');
  assert.equal(readHandoff('s1', 'p1'), null);
});

test('a stale handoff is dropped rather than asked about hours later', () => {
  const rec = rememberHandoff('s1', 'p1', { method: 'venmo', amount: 10 });
  assert.equal(readHandoff('s1', 'p1', rec.at + HANDOFF_TTL_MS + 1), null);
});

test('storage that throws never breaks paying', () => {
  const saved = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  try {
    assert.doesNotThrow(() => rememberHandoff('s1', 'p1', { method: 'venmo', amount: 1 }));
    assert.equal(readHandoff('s1', 'p1'), null);
    assert.doesNotThrow(() => clearHandoff('s1', 'p1'));
  } finally {
    globalThis.sessionStorage = saved;
  }
});

test('payment apps are named the way diners know them', () => {
  assert.equal(methodName('venmo'), 'Venmo');
  assert.equal(methodName('cashapp'), 'Cash App');
});
