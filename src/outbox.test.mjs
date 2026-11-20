/** src/lib/outbox.js: offline additions are kept in order, sent once, and a refusal never blocks the rest. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
globalThis.localStorage = fakeStorage();
beforeEach(() => { globalThis.localStorage = fakeStorage(); });

const { enqueue, flush, isNetworkError, mintClientId, pending } = await import('./lib/outbox.js');
const item = (group, desc) => ({ name: 'addGroupEntry', body: { group_id: group, client_id: mintClientId(), entry: { description: desc } } });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

test('client ids are unique and well formed', () => {
  const ids = new Set(Array.from({ length: 200 }, mintClientId));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^c_[A-Za-z0-9_-]{8,40}$/);
});

test('only additions with a client id can be queued; the same one is kept once', () => {
  const a = item('g1', 'Gas');
  enqueue(a);
  enqueue(a);
  assert.equal(pending().length, 1);
  assert.throws(() => enqueue({ name: 'deleteGroupEntry', body: { client_id: 'c_x' } }));
  assert.throws(() => enqueue({ name: 'addGroupEntry', body: {} }));
  enqueue(item('g2', 'Tolls'));
  assert.equal(pending('g2').length, 1);
});

test('network failures are told apart from refusals', () => {
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkError(httpError(400)), false);
  assert.equal(isNetworkError(httpError(503)), false);
});

test('flush sends in order, stops while offline, drops what the server refuses', async () => {
  const [a, b, c] = [item('g1', 'A'), item('g1', 'B'), item('g1', 'C')];
  enqueue(a); enqueue(b); enqueue(c);
  const seen = [];
  let r = await flush(async (_n, body) => { seen.push(body.entry.description); if (body.entry.description === 'B') throw new TypeError('offline'); });
  assert.deepEqual(seen, ['A', 'B']);
  assert.deepEqual(r, { sent: 1, failed: [], left: 2 });
  r = await flush(async (_n, body) => { if (body.entry.description === 'B') throw httpError(400); });
  assert.equal(r.sent, 1);
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].body.entry.description, 'B');
  assert.equal(r.left, 0);
});

test('a server error keeps the item for later rather than dropping it', async () => {
  enqueue(item('g1', 'A'));
  const r = await flush(async () => { throw httpError(503); });
  assert.deepEqual({ sent: r.sent, left: r.left, failed: r.failed.length }, { sent: 0, left: 1, failed: 0 });
});

test('two flushes at once share one run', async () => {
  enqueue(item('g1', 'A'));
  let calls = 0;
  const send = async () => { calls += 1; await new Promise((ok) => setTimeout(ok, 5)); };
  await Promise.all([flush(send), flush(send)]);
  assert.equal(calls, 1);
});
