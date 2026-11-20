/**
 * The redesigned consumer page (/split-bills/new) claims only what is built.
 *
 * Same contract as src/consumerClaims.test.mjs for /split-bills: each claim on
 * the page is tied to the code that makes it true, so removing the feature
 * without changing the page fails the build.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAYMENT_METHODS } from '../shared/payment-apps.js';
import { computeShares } from '../shared/group-ledger.js';
import { themeForPath } from '../shared/theme.js';
import { BUDGETS } from '../worker/lib/budget.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const page = read('./pages/SplitBillsNew.jsx');
const table = read('./components/split-v2/LivingTable.jsx');
const app = read('./App.jsx');

/** Visible copy only: comments may explain what is NOT built. */
const copyOf = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');

test('the preview is routed, bright, and kept out of search', () => {
  assert.match(app, /path="\/split-bills\/new"/);
  assert.equal(themeForPath('/split-bills/new'), 'bright');
  assert.match(page, /noindex/);
});

test('"Venmo, Cash App or PayPal with the amount filled in, or Zelle": all four are payment methods', () => {
  assert.match(page, /Venmo, Cash App or PayPal with the amount filled in, or Zelle/);
  assert.match(table, /Venmo, Cash App, PayPal or Zelle/);
  assert.deepEqual([...PAYMENT_METHODS].sort(), ['cashapp', 'paypal', 'venmo', 'zelle']);
});

test('"No daily limit": no daily budget meters adding an expense', () => {
  assert.match(page, /No daily limit/);
  const src = read('../worker/lib/rate-limit.js');
  const costly = src.slice(src.indexOf('const COSTLY'), src.indexOf(']);', src.indexOf('const COSTLY')));
  assert.ok(!costly.includes("'/api/fn/addGroupEntry'"), 'adding an expense is not metered as costly');
  for (const bucket of Object.keys(BUDGETS)) assert.ok(!/entr|expense/.test(bucket), `budget ${bucket} would cap expenses`);
});

test('"Receipt scanning on the free plan": the scan route has no Pro check', () => {
  assert.match(page, /Receipt scanning on the free plan/);
  const scan = read('../worker/routes/scan-receipt.js');
  assert.ok(!/isPro|plan === 'pro'|requirePro|groupPro/.test(scan), 'scan-receipt checks Pro');
});

test('"tax and tip follow what each person had": itemized splits share the extras by subtotal', () => {
  assert.match(page, /tax and tip follow what each person actually had/);
  // A $60 steak and a $20 salad on a $100 check: the steak carries three quarters of the $20 extra.
  const r = computeShares(10000, { mode: 'itemized', items: [{ name: 'Steak', cents: 6000, members: ['a'] }, { name: 'Salad', cents: 2000, members: ['b'] }] }, ['a', 'b']);
  assert.deepEqual(r.owed, { a: 7500, b: 2500 });
});

test('"the fewest payments to get everyone square": debts are simplified', () => {
  assert.match(page, /fewest payments to get everyone square/);
  assert.match(read('../shared/group-ledger.js'), /export function simplifyDebts/);
});

test('the demo is labelled as sample data', () => {
  assert.match(table, /Sample check/);
  assert.match(page, /Sample numbers/);
});

test('the page promises nothing that is not built', () => {
  for (const src of [page, table]) {
    const copy = copyOf(src);
    for (const re of [/text (?:message|reminder)s?/i, /\bSMS\b/, /download (?:the|our) app/i, /native app/i, /Google Play/i, /bank (?:sync|connection)/i, /instant(?:ly)? (?:transfer|payout)/i]) {
      assert.ok(!re.test(copy), `the preview page says ${re}`);
    }
  }
});
