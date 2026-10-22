import test from 'node:test';
import assert from 'node:assert/strict';
import { openGrants, formatClose, OPEN_GRANTS } from './lib/grants.js';

test('a dated grant shows through its closing day and is gone the day after', () => {
  const names = (d) => openGrants(d).map((g) => g.name);
  assert.ok(names('2026-10-31').includes('Galaxy Grant'));
  assert.ok(!names('2026-11-01').includes('Galaxy Grant'));
  assert.ok(names('2027-06-01').includes('Freed Fellowship'), 'monthly grants never expire');
});

test('soonest deadline first, rolling last', () => {
  const list = openGrants('2026-10-22');
  assert.equal(list[0].closes, '2026-10-31');
  assert.equal(list.at(-1).closes, undefined);
  assert.equal(list.length, OPEN_GRANTS.length);
});

test('formatClose reads the date as written, in any timezone', () => {
  assert.equal(formatClose('2026-12-07'), 'Dec 7, 2026');
});
