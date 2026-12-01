import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayName, firstName } from './lib/userName.js';

test('a Google sign-in is greeted by the name Google sent', () => {
  const user = { email: 'kai@example.com', user_metadata: { full_name: 'Kai Cogmon', name: 'Kai Cogmon' } };
  assert.equal(displayName(user), 'Kai Cogmon');
  assert.equal(firstName(user), 'Kai');
});

test('"name" is used when "full_name" is absent', () => {
  assert.equal(displayName({ user_metadata: { name: '  Ana  Ruiz ' } }), 'Ana  Ruiz');
  assert.equal(firstName({ user_metadata: { name: '  Ana  Ruiz ' } }), 'Ana');
});

test('an email-link account has no name, and no one is called by a blank one', () => {
  assert.equal(displayName({ email: 'kai@example.com', user_metadata: {} }), null);
  assert.equal(displayName({ user_metadata: { full_name: '   ' } }), null);
  assert.equal(displayName(null), null);
  assert.equal(firstName(undefined), null);
});
