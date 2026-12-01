import test from 'node:test';
import assert from 'node:assert/strict';
import { installChunkRecovery } from './lib/chunkRecovery.js';

function page() {
  const listeners = [];
  const store = new Map();
  const win = {
    reloads: 0,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    location: { reload() { win.reloads += 1; } },
  };
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };
  const fire = () => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    for (const [type, fn] of listeners) if (type === 'vite:preloadError') fn(event);
    return event;
  };
  return { win, storage, fire };
}

test('a failed chunk reloads the page once instead of showing the error', () => {
  const { win, storage, fire } = page();
  installChunkRecovery(win, storage, () => 1_000_000);
  const event = fire();
  assert.equal(win.reloads, 1);
  assert.equal(event.prevented, true);
});

test('a second failure within a minute reaches the error boundary, no reload loop', () => {
  const { win, storage, fire } = page();
  let t = 1_000_000;
  installChunkRecovery(win, storage, () => t);
  fire();
  t += 5_000;
  const second = fire();
  assert.equal(win.reloads, 1);
  assert.equal(second.prevented, false);
});

test('without storage there is no loop guard, so it does not reload at all', () => {
  const { win, fire } = page();
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  installChunkRecovery(win, broken);
  assert.equal(fire().prevented, false);
  assert.equal(win.reloads, 0);
});
