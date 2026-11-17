/**
 * Venmo, Cash App and Zelle: what a host may save for each, and where tapping
 * "Pay" sends a diner. See shared/payment-apps.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAYMENT_METHODS, HANDLE_PROMPT, MEMO_TYPED_BY_HAND, methodName, normalizeHandle, paymentLinks,
} from '../shared/payment-apps.js';

test('all three apps are offered, named and prompted for', () => {
  assert.deepEqual([...PAYMENT_METHODS], ['venmo', 'cashapp', 'zelle']);
  assert.deepEqual(PAYMENT_METHODS.map(methodName), ['Venmo', 'Cash App', 'Zelle']);
  for (const m of PAYMENT_METHODS) {
    assert.ok(HANDLE_PROMPT[m]?.label && HANDLE_PROMPT[m]?.placeholder, m);
    assert.equal(typeof MEMO_TYPED_BY_HAND[m], 'boolean', m);
  }
  assert.equal(methodName('bitcoin'), 'the payment app');
});

test('a Venmo username is stored the way Venmo prints it', () => {
  for (const typed of ['kai', '@kai', '$kai', '  @kai  ']) {
    assert.deepEqual(normalizeHandle('venmo', typed), { handle: '@kai' }, typed);
  }
  assert.deepEqual(normalizeHandle('venmo', '@kai-stats_2'), { handle: '@kai-stats_2' });
});

test('Venmo refuses what its link cannot be pointed at', () => {
  for (const typed of ['(702) 555-0100', 'kai@example.com', 'kai stats', 'a'.repeat(31), '']) {
    assert.ok('error' in normalizeHandle('venmo', typed), typed);
  }
});

test('a Cash App $cashtag is stored with its $', () => {
  for (const typed of ['KaiStats', '$KaiStats', '@KaiStats']) {
    assert.deepEqual(normalizeHandle('cashapp', typed), { handle: '$KaiStats' }, typed);
  }
  assert.deepEqual(normalizeHandle('cashapp', '$kai2'), { handle: '$kai2' });
});

test('Cash App refuses what is not a cashtag', () => {
  // A cashtag needs a letter, and carries no punctuation, email or phone.
  for (const typed of ['$12345', 'kai-stats', 'kai@example.com', '(702) 555-0100', '$' + 'a'.repeat(21)]) {
    assert.ok('error' in normalizeHandle('cashapp', typed), typed);
  }
});

test('Zelle takes an email or a US phone number, as typed', () => {
  for (const typed of ['kai.s+tips@example.com', '(702) 555-0100', '702-555-0100', '+1 702 555 0100', '7025550100']) {
    assert.deepEqual(normalizeHandle('zelle', typed), { handle: typed }, typed);
  }
  for (const typed of ['@kai', '$kai', '555-0100', 'kai@', '12345678901234']) {
    assert.ok('error' in normalizeHandle('zelle', typed), typed);
  }
});

test('an unknown app is refused', () => {
  assert.ok('error' in normalizeHandle('bitcoin', 'kai'));
});

test('Venmo opens with the amount and the memo filled in', () => {
  const links = paymentLinks({ method: 'venmo', handle: '@kai' }, 21.4, 'BillTap · Bob · Dinner');
  assert.equal(links.app, 'venmo://paycharge?txn=pay&recipients=@kai&amount=21.40&note=BillTap%20%C2%B7%20Bob%20%C2%B7%20Dinner');
  assert.equal(links.web, 'https://venmo.com/u/kai?txn=pay&amount=21.40&note=BillTap%20%C2%B7%20Bob%20%C2%B7%20Dinner');
});

test('Cash App opens on the cashtag with the amount, on the web as well as in the app', () => {
  // The old web fallback was cash.app/$tag, which dropped the amount, and the
  // app link was a cashapp:// form Cash App does not document.
  const links = paymentLinks({ method: 'cashapp', handle: '$KaiStats' }, 9.999, 'ignored');
  assert.equal(links.app, 'https://cash.app/$KaiStats/10.00');
  assert.equal(links.web, links.app);
  assert.equal(paymentLinks({ method: 'cashapp', handle: 'KaiStats' }, 5, '').app, 'https://cash.app/$KaiStats/5.00');
});

test('Zelle has no link: its sheet shows the details instead', () => {
  assert.equal(paymentLinks({ method: 'zelle', handle: 'kai@example.com' }, 10, 'x'), null);
  assert.equal(paymentLinks(null, 10, 'x'), null);
});

test('a stored handle is encoded into the link, never trusted as URL syntax', () => {
  const links = paymentLinks({ method: 'venmo', handle: 'kai&amount=500' }, 1, '');
  assert.ok(!links.app.includes('&amount=500'));
  assert.ok(!paymentLinks({ method: 'cashapp', handle: 'kai/../x' }, 1, '').app.includes('/../'));
});
