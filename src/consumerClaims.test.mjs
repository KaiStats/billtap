/**
 * The consumer front door (/, src/pages/FrontPage.jsx) claims only what is built.
 * It was /split-bills (Landing.jsx) until 20 Nov 2026; that address now redirects here.
 *
 * Each line of the lifecycle and each BillTap cell of the Splitwise comparison
 * is tied here to the code that makes it true, so removing a feature without
 * changing the page fails the build. And the page may not promise things that
 * do not exist (texts, a native app), however they are phrased.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAYMENT_METHODS } from '../shared/payment-apps.js';
import { payerInput, CURRENCIES } from '../shared/group-ledger.js';
import { searchGroups } from '../shared/search.js';
import { yourSpending } from '../shared/spending.js';
import { HANDLERS } from '../worker/routes/functions.js';
import { BUDGETS } from '../worker/lib/budget.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const landing = read('./pages/FrontPage.jsx');
const app = read('./App.jsx');

test('the lifecycle and the comparison are on the page', () => {
  for (const title of ['Capture the bill', 'Understand the receipt', 'Divide it fairly', 'Track who paid', 'Settle up', 'Remember it', 'See where it went']) {
    assert.ok(landing.includes(`title: "${title}"`), title);
  }
  assert.match(landing, /What Splitwise charges extra for, included/);
  assert.match(landing, /apps\.apple\.com\/us\/app\/splitwise\/id458023433/, 'the comparison names its source');
  assert.match(landing, /Splitwise is a trademark of Splitwise, Inc\./);
});

test('"several people can pay one bill": the form turns amounts per payer into the entry', () => {
  assert.match(landing, /Several people can pay one bill/);
  const r = payerInput({ several: true, amounts: { m_a: '30', m_b: '20' }, totalCents: 5000 });
  assert.deepEqual(r.input, { paid_amounts: { m_a: 3000, m_b: 2000 } });
});

test('"Venmo, Cash App or PayPal ... or Zelle": all four are payment methods', () => {
  assert.match(landing, /Venmo, Cash App or PayPal with the amount filled in, or Zelle/);
  assert.deepEqual([...PAYMENT_METHODS].sort(), ['cashapp', 'paypal', 'venmo', 'zelle']);
});

test('"receipt photo, comments and every edit": the handlers exist', () => {
  assert.match(landing, /keeps its receipt photo, its comments and every edit/);
  for (const name of ['attachGroupReceipt', 'getGroupReceiptUrl', 'commentOnGroupEntry', 'getGroupEntryHistory']) {
    assert.equal(typeof HANDLERS[name], 'function', name);
  }
});

test('"Search all of it": search runs across every group', () => {
  assert.match(landing, /Search all of it/);
  const loaded = [{ group: { id: 'g_1', name: 'Flat', members: [{ id: 'm_a', name: 'Ana' }], currency: 'USD' }, entries: [{ id: 'e_1', type: 'expense', description: 'Rent', amount_cents: 120000, paid: { m_a: 120000 }, owed: { m_a: 120000 }, occurred_on: '2026-11-01' }] }];
  assert.equal(searchGroups(loaded, 'rent').length, 1);
});

test('"your share by month, by category and by group": the spending screen exists', () => {
  assert.match(app, /path="\/spending"/);
  assert.equal(typeof yourSpending, 'function');
});

test('"Unlimited" expenses: no daily budget meters adding an expense or making a group', () => {
  assert.match(landing, /us: "Unlimited"/);
  const src = read('../worker/lib/rate-limit.js');
  const costly = src.slice(src.indexOf('const COSTLY'), src.indexOf(']);', src.indexOf('const COSTLY')));
  assert.ok(!costly.includes("'/api/fn/addGroupEntry'"), 'adding an expense is not metered as costly');
  for (const bucket of Object.keys(BUDGETS)) assert.ok(!/entr|expense/.test(bucket), `budget ${bucket} would cap expenses`);
});

test('"Currency conversion: Included": the rate lookup has no Pro check, and many currencies exist', () => {
  const groups = read('../worker/routes/fn/groups.js');
  const fx = groups.slice(groups.indexOf('async getFxRate'), groups.indexOf('async getFxRate') + 1200);
  assert.ok(!/isPro|plan === 'pro'|groupPro/.test(fx), 'getFxRate checks Pro');
  assert.ok(CURRENCIES.length >= 100);
});

test('the page promises nothing that is not built', () => {
  // The visible copy only: strip comments so explanations of what is NOT built
  // can stay in the source.
  const copy = landing.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const re of [/text (?:message|reminder)s?/i, /\bSMS\b/, /download (?:the|our) app/i, /native app/i, /Google Play/i, /bank (?:sync|connection)/i, /instant(?:ly)? (?:transfer|payout)/i]) {
    assert.ok(!re.test(copy), `the consumer page says ${re}`);
  }
});
