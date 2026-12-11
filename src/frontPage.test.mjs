/**
 * The consumer front door (/, src/pages/FrontPage.jsx): routing, theme, and
 * the claims this page adds on top of src/consumerClaims.test.mjs.
 *
 * Same contract as that file: each claim is tied to the code that makes it
 * true, so removing the feature without changing the page fails the build.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAYMENT_METHODS } from '../shared/payment-apps.js';
import { computeShares } from '../shared/group-ledger.js';
import { themeForPath } from '../shared/theme.js';
import { BUDGETS } from '../worker/lib/budget.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const page = read('./pages/FrontPage.jsx');
const table = read('./components/split-v2/LivingTable.jsx');
const app = read('./App.jsx');
const worker = read('../worker/index.js');

/** Visible copy only: comments may explain what is NOT built. */
const copyOf = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');

test('/ is the consumer front door: routed, bright, indexable', () => {
  assert.match(app, /path="\/" element=\{<AnimatedPage direction=\{direction\}><FrontPage \/>/);
  assert.equal(themeForPath('/'), 'bright');
  assert.match(page, /path="\/"/);
  assert.ok(!/\bnoindex\b/.test(copyOf(page)), 'the front door must be indexable');
});

test('the old consumer addresses redirect to /, on the server and in the app', () => {
  assert.match(worker, /'\/split-bills': '\/'/);
  assert.match(worker, /'\/split-bills\/new': '\/'/);
  assert.match(app, /path="\/split-bills" element=\{<Navigate/);
  assert.match(app, /path="\/split-bills\/new" element=\{<Navigate to="\/"/);
  for (const f of ['./pages/Group.jsx', './pages/SessionHost.jsx', './pages/Home.jsx', './pages/Spending.jsx']) {
    assert.ok(!read(f).includes('/split-bills'), `${f} still links to /split-bills`);
  }
  assert.match(read('../worker/routes/create-pro-checkout.js'), /cancel_url: `\$\{origin\}\/#pricing`/);
});

test('BillTap Social and BillTap Home are both on the page, and both open real screens', () => {
  assert.match(page, /BillTap Social/);
  assert.match(page, /BillTap Home/);
  assert.match(page, /to="\/new-receipt"/);
  // "Start a group" opens the New group sheet that the Add menu uses. The menu's
  // options moved from BottomNav to src/lib/appNav.js (Dec 2026), shared by the
  // phone's tab bar and the desktop sidebar.
  assert.match(page, /to="\/home\?new=1"/);
  assert.match(read('./lib/appNav.js'), /path: "\/home\?new=1"/);
});

test('Pro checkout is wired: the real route, and sign-in comes back to #pricing', () => {
  assert.match(page, /fetch\("\/api\/create-pro-checkout"/);
  assert.match(page, /encodeURIComponent\("\/#pricing"\)/);
  assert.match(page, /id="pricing"/);
  assert.match(page, /\$3\.99/);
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

test('"Receipt scanning, free": the scan route has no Pro check', () => {
  assert.match(page, /Receipt scanning, free/);
  const scan = read('../worker/routes/scan-receipt.js');
  assert.ok(!/isPro|plan === 'pro'|requirePro|groupPro/.test(scan), 'scan-receipt checks Pro');
});

test('"tax and tip follow what each person had": itemized splits share the extras by subtotal', () => {
  assert.match(page, /tax and tip follow what each person actually had/);
  const r = computeShares(10000, { mode: 'itemized', items: [{ name: 'Steak', cents: 6000, members: ['a'] }, { name: 'Salad', cents: 2000, members: ['b'] }] }, ['a', 'b']);
  assert.deepEqual(r.owed, { a: 7500, b: 2500 });
});

test('Home: repeating household bills, a usual split, and opt-in weekly email reminders exist', () => {
  assert.match(page, /Rent, Utilities, Internet, Groceries and Subscriptions, repeating monthly/);
  assert.match(page, /usual split/);
  assert.match(page, /Weekly email reminders for members who opt in/);
  const ledger = read('../shared/group-ledger.js');
  assert.match(ledger, /export function nextDate/);
  assert.match(read('../worker/routes/fn/group-reminders.js'), /subscribe/i);
});

test('the demos are labelled as sample data', () => {
  assert.match(table, /Sample check/);
  assert.equal((page.match(/Sample numbers/g) || []).length, 2);
});

test('the page promises nothing that is not built', () => {
  for (const src of [page, table]) {
    const copy = copyOf(src);
    for (const re of [/text (?:message|reminder)s?/i, /\bSMS\b/, /download (?:the|our) app/i, /native app/i, /Google Play/i, /bank (?:sync|connection)/i, /instant(?:ly)? (?:transfer|payout)/i]) {
      assert.ok(!re.test(copy), `the front page says ${re}`);
    }
  }
});
