/**
 * Browser coverage for the guest-facing screens.
 *
 * The worker suites assert what the server computes. This asserts what a person
 * standing in a restaurant actually sees: that the scanned receipt reads as a
 * receipt, that the total on screen is the total they will be charged, that the
 * buttons do what their labels say.
 *
 * It drives the real built bundle in a real browser with the network stubbed at
 * the edge, so no Base44 app, no credentials and no OCR bill are involved. Run
 * it against dist/:
 *
 *     npm run build && npm run test:ui
 *
 * Named .browser.mjs rather than .test.mjs so the `npm test` glob cannot pick
 * it up: it needs Chromium and a built dist/, and CI has neither in the fast
 * lane. Run it with `npm run test:ui`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { chromiumPath } from './chromium-path.mjs';

const DIST = resolve(import.meta.dirname, '../dist');
const PHONE = { width: 390, height: 844 };
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/**
 * Console noise the harness causes rather than the app.
 *
 * The stubbed endpoints deliberately answer 401 and 500, and the Base44 SDK
 * opens a realtime socket that a static file server cannot speak. What must
 * never appear is a React error, a bad import or a null dereference.
 */
const IGNORED_CONSOLE =
  /favicon|manifest|net::ERR|Failed to load resource|WebSocket|socket\.io|websocket error|connect_error/i;

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.txt': 'text/plain', '.xml': 'application/xml',
};

/** dist/ over HTTP with the SPA fallback the Worker's assets binding provides. */
function serveDist() {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(DIST, path);
    if (!existsSync(file) || path.endsWith('/')) file = join(DIST, 'index.html');
    try {
      const buf = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(buf);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((ok) => server.listen(0, () => ok({ server, port: server.address().port })));
}

// A one-pixel PNG, so the upload path gets a file the browser will decode.
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** The receipt the stubbed scan returns. Prices chosen so the maths is checkable by hand. */
const SCAN = {
  title: 'Olive Garden',
  items: [
    { name: 'Chicken Alfredo', price: 19.95, quantity: 1 },
    { name: 'Lasagna Classico', price: 18.5, quantity: 1 },
    { name: 'Breadsticks', price: 4.5, quantity: 2 },
    { name: 'Iced Tea', price: 3.25, quantity: 3 },
  ],
  tax: 4.2,
  tip: 0,
  total: 61.4,
};
// 19.95 + 18.50 + 9.00 + 9.75 = 57.20 subtotal
const SUBTOTAL = 57.2;

let browser;
let shotCount = 0;
let base;
let httpServer;

before(async () => {
  assert.ok(existsSync(join(DIST, 'index.html')), 'run `npm run build` before the UI suite');
  const { server, port } = await serveDist();
  httpServer = server;
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({
    executablePath: chromiumPath(),
  });
});

after(async () => {
  await browser?.close();
  httpServer?.close();
});

/**
 * A phone-sized page with every network call stubbed and console errors
 * collected, so a test can assert the screen came up clean.
 */
async function phone({ scan = SCAN, onCreate, hostSession = null, hostAllowed = true, uploadDelayMs = 0, scanDelayMs = 0, directScan = true, scanFailures = 0, restaurant = null, failRating = false, failAlert = false } = {}) {
  const context = await browser.newContext({
    viewport: PHONE, deviceScaleFactor: 2, userAgent: IPHONE_UA, isMobile: true, hasTouch: true,
  });
  const errors = [];
  const page = await context.newPage();
  // UI_SHOTS=<dir>: save what each test's phone was showing when it closed,
  // numbered in run order with the page's path in the name. For looking at
  // the screens (a theme change, a layout change), not for asserting.
  if (process.env.UI_SHOTS) {
    const close = context.close.bind(context);
    context.close = async (...args) => {
      shotCount += 1;
      const where = (() => { try { return new URL(page.url()).pathname.replace(/[^a-z0-9]+/gi, '-'); } catch { return 'page'; } })();
      await page.screenshot({ path: `${process.env.UI_SHOTS}/${String(shotCount).padStart(3, '0')}${where}.png` }).catch(() => {});
      return close(...args);
    };
  }
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  // UI_WIDTHS=<file>: log each test's final layout width, for finding a screen
  // that a phone would zoom out to fit (see "fits a 360px phone" below).
  if (process.env.UI_WIDTHS) {
    const close = context.close.bind(context);
    context.close = async (...args) => {
      const w = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth, location.pathname + location.search]).catch(() => null);
      if (w) appendFileSync(process.env.UI_WIDTHS, `${w[0]}\t${w[1]}\t${w[2]}\n`);
      return close(...args);
    };
  }

  const created = [];
  const confirmCalls = [];
  const settingsCalls = [];
  const qrCalls = [];
  const uploadCalls = [];
  const scanCalls = [];
  const statusCalls = [];
  // The rating screen's three server calls, kept apart because the assertions
  // are about which of them happened and in what order: the star write, the
  // page to the manager, and the stamp that says the guest reached Google.
  const ratingCalls = [];
  const alertCalls = [];
  // Every read of the guest-visible restaurant record, so a test can count the
  // round trips standing between a guest's tap and the rating write.
  const publicRestaurantCalls = [];
  // Every poll of any kind. The host screen reads through getSessionAsHost and
  // a diner through getSplitStatus, so a test that counts only one of them is
  // counting nothing on half the screens.
  const pollCalls = [];
  /** Every join or claim — the same endpoint carries both. */
  const joinCalls = [];
  /** Join steps counted (shared/funnel.js), in the order they were sent. */
  const funnelCalls = [];
  // The split the host screen reads back. Mutated by confirmPayment below so
  // the page behaves like the real thing across a confirm.
  let hostState = hostSession ? structuredClone(hostSession) : null;

  /**
   * Supabase Storage, which is where the receipt photo goes now.
   *
   * A separate route because it is a different origin and a path with no /api/
   * in it — the rule below never saw these requests, so six upload tests were
   * asserting against a network call that had silently stopped being made.
   *
   * The returned URL is no longer the server's to choose: uploadReceipt.js
   * derives it from the object key via getPublicUrl. So "which photo was used"
   * is answered by the key in the request path, and the tests read it there.
   */
  await page.route('**/storage/v1/object/**', async (route) => {
    uploadCalls.push({ at: Date.now(), url: route.request().url() });
    if (uploadDelayMs) await new Promise((r) => setTimeout(r, uploadDelayMs));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ Key: new URL(route.request().url()).pathname.split('/object/').pop() }),
    });
  });

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const send = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });

    // ── The rating screen ────────────────────────────────────────────────
    // Before these three existed, getPublicRestaurant fell through to the
    // catch-all `{}` below, RatingCapture read `restaurant` as null and
    // rendered nothing at all. Every guest-facing assertion about it would
    // have passed against a blank screen.
    if (url.includes('/fn/getPublicRestaurant')) {
      publicRestaurantCalls.push(route.request().postDataJSON());
      return send({ restaurant });
    }
    if (url.includes('/fn/submitGuestRating')) {
      const payload = route.request().postDataJSON();
      ratingCalls.push(payload);
      if (failRating) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Service error"}' });
      }
      return send(payload.action === 'rate' ? { rating_id: 'rat_test_1' } : { ok: true });
    }
    if (url.includes('/api/rating-alert')) {
      alertCalls.push(route.request().postDataJSON());
      if (failAlert) {
        return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"Alert could not be delivered"}' });
      }
      return send({ ok: true, notified: true });
    }

    if (url.includes('/api/scan-receipt')) {
      scanCalls.push(Date.now());
      // scanFailures: the first N scans fail, the rest succeed — a busy model
      // that recovers, which is what the retake and retry paths are for.
      if (!directScan || scanCalls.length <= scanFailures) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: '{"code":"not_configured"}' });
      }
      if (scanDelayMs) await new Promise((r) => setTimeout(r, scanDelayMs));
      return send(scan);
    }
    if (url.includes('InvokeLLM')) return send(scan);
    // Still routed so that a call would be visible: a test asserts the scan
    // makes none, because the arithmetic moved into the browser.
    if (url.includes('/fn/validateReceiptParse')) {
      return route.fulfill({ status: 500, body: '{}' });
    }
    if (url.includes('/fn/createSession')) {
      const payload = route.request().postDataJSON();
      created.push(payload);
      if (onCreate) onCreate(payload);
      return send({ session: { id: 'sess_test_1', ...payload }, host_key: 'hk_test_secret_value' });
    }
    if (url.includes('/fn/generateQRSignature')) {
      const payload = route.request().postDataJSON();
      qrCalls.push(payload);
      if (!payload.host_key) {
        return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Unauthorized"}' });
      }
      return send({ qr_token: 'sess_test_1.9999999999999.sig', expires_at: 9999999999999 });
    }
    if (url.includes('/fn/updateSplitSettings')) {
      const payload = route.request().postDataJSON();
      settingsCalls.push(payload);
      if (!payload.host_key) {
        return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"Only the host can change this split"}' });
      }
      hostState = { ...hostState, ...(payload.host_payment_info ? { host_payment_info: payload.host_payment_info } : {}), ...(payload.status ? { status: payload.status } : {}) };
      return send({ session: hostState });
    }
    // The diner saying they have sent it. Answers with the session, because the
    // caller does `setSession(res.data.session)` — falling through to the
    // catch-all `{}` set the whole split to undefined, which unmounts the
    // rating sheet the same tap just asked for.
    if (url.includes('/fn/markMePaid')) {
      const payload = route.request().postDataJSON();
      hostState = {
        ...hostState,
        participants: hostState.participants.map((p) =>
          p.participant_id === payload.participant_id
            ? { ...p, payment_status: 'pending_verification' }
            : p),
      };
      return send({ session: hostState });
    }
    /**
     * Joining, and claiming — the same endpoint does both.
     *
     * There was no stub for this at all, so every claim fell through to the
     * catch-all `{}` below and `res.data?.session` came back undefined. Nothing
     * noticed, because until now no test clicked an unclaimed item: the
     * fixtures arrived with everything already claimed by other people.
     *
     * It honours the items and participants it is sent, because that is what
     * claimMutation posts — a stub answering with the session it already had
     * would show a claim reverting a beat after the tap, which is precisely the
     * bug a test would exist to catch.
     */
    if (url.includes('/fn/countFunnelStep')) {
      funnelCalls.push(route.request().postDataJSON());
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/fn/joinSession')) {
      const payload = route.request().postDataJSON();
      joinCalls.push(payload);
      const already = (hostState.participants || [])
        .some((p) => p.participant_id === payload.participant_id);
      hostState = {
        ...hostState,
        ...(payload.items ? { items: payload.items } : {}),
        participants: payload.participants || (already
          ? hostState.participants
          : [...(hostState.participants || []), {
            participant_id: payload.participant_id,
            name: payload.name,
            amount_owed: 0,
            payment_status: 'unpaid',
          }]),
      };
      return send({ session: hostState });
    }
    if (url.includes('/fn/getSplitStatus')) {
      const payload = route.request().postDataJSON();
      statusCalls.push({ ...payload, header: route.request().headers()['x-billtap-participant'] });
      pollCalls.push('guest');
      return send({ session: hostState });
    }
    if (url.includes('/fn/getSessionAsHost')) {
      pollCalls.push('host');
      const { host_key } = route.request().postDataJSON();
      if (!hostAllowed || !host_key) {
        return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"Not the host of this split"}' });
      }
      return send({ session: hostState });
    }
    if (url.includes('/fn/confirmPayment')) {
      const payload = route.request().postDataJSON();
      confirmCalls.push(payload);
      hostState = {
        ...hostState,
        participants: hostState.participants.map((p) => {
          if (p.participant_id !== payload.participant_id) return p;
          return payload.action === 'undo'
            ? { ...p, payment_status: 'unpaid', paid_amount: undefined, paid_at: undefined }
            : { ...p, payment_status: 'paid', paid_amount: p.amount_owed, paid_at: 1 };
        }),
      };
      hostState.status = hostState.participants.every((p) => p.payment_status === 'paid') ? 'completed' : 'claiming';
      return send({ session: hostState });
    }
    if (url.includes('/entities/User/me') || url.includes('/auth/me')) {
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"anon"}' });
    }
    // The ordinary entity read a diner falls back to. Base44's rules answer
    // this with nothing unless they are a participant or the owner; the tests
    // that need "a diner can see the split but not act on it" get it here.
    if (url.includes('/entities/Session')) return send(hostState ? [hostState] : []);
    return send({});
  });

  return {
    context, page, errors, created, confirmCalls, settingsCalls, qrCalls, statusCalls, pollCalls, uploadCalls, scanCalls,
    ratingCalls, alertCalls, joinCalls, publicRestaurantCalls, funnelCalls,
    host: () => hostState,
    /** Change the split behind the app's back, the way another phone would. */
    setHost: (next) => { hostState = next; },
  };
}

/** A split mid-service: one diner says they sent it, one has not moved. */
const HOST_SESSION = {
  id: 'sess_test_1',
  title: 'Olive Garden',
  split_mode: 'itemized',
  total_amount: 61.4,
  tax: 4.2,
  tip: 0,
  status: 'claiming',
  items: [
    { id: 'i1', name: 'Chicken Alfredo', price: 19.95, quantity: 1, claimed_by: ['p_1700000000000_aaa'] },
    { id: 'i2', name: 'Lasagna Classico', price: 41.45, quantity: 1, claimed_by: ['p_1700000000001_bbb'] },
  ],
  participants: [
    { participant_id: 'p_1700000000000_aaa', name: 'Alice', amount_owed: 21.4, payment_status: 'pending_verification' },
    { participant_id: 'p_1700000000001_bbb', name: 'Bob', amount_owed: 40, payment_status: 'unpaid' },
  ],
};

/**
 * The same bill with nothing claimed and nobody in it — what a guest scanning
 * the QR first actually meets.
 */
const OPEN_SESSION = {
  ...HOST_SESSION,
  status: 'claiming',
  items: HOST_SESSION.items.map((i) => ({ ...i, claimed_by: [] })),
  participants: [],
};

/** A restaurant with a review link set and the default alert threshold. */
const RESTAURANT = {
  id: 'r_test_1',
  name: 'Mariposa',
  slug: 'mariposa',
  google_review_url: 'https://g.page/r/mariposa/review',
  rating_threshold: 3,
};

/** The same split, but eaten at a restaurant — which is what opens the rating. */
const RESTAURANT_SESSION = { ...HOST_SESSION, restaurant_id: 'r_test_1' };

/**
 * Pays as Bob and taps `stars`, landing on whatever screen that earns.
 *
 * Bob rather than Alice because Alice is already pending_verification, and the
 * pay button a settled diner sees is disabled. The session deliberately carries
 * no host_payment_info, so the button calls markMePaid directly instead of
 * handing off to a payment app — which is the path that opens the sheet.
 *
 * window.open is replaced before any tap, so a test can ask where the guest was
 * sent without Chromium actually opening Google.
 */
async function toRating(page, { stars } = {}) {
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('billtap_participant_id', 'p_1700000000001_bbb');
    localStorage.setItem('billtap_participant_name', 'Bob');
  });
  await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });

  // The install prompt is fixed-position and lands over the pay bar, so a tap
  // aimed at the button hits the banner instead. Not matched on an amount:
  // Bob's is his proportional share of tax, not his amount_owed, and pinning
  // the assertion to $44.29 would make this helper break on a tax change.
  for (const dismiss of await page.getByRole('button', { name: /Dismiss/i }).all()) {
    await dismiss.click({ timeout: 5000 }).catch(() => {});
  }
  await page.getByRole('button', { name: /^Pay \$/ }).click();
  await page.getByText(/How was Mariposa\?/i).waitFor({ timeout: 15000 });
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (u) => { window.__opened.push(u); return null; };
  });
  if (stars) {
    await page.getByRole('button', { name: `${stars} star${stars > 1 ? 's' : ''}`, exact: true }).click();
  }
}

/** Where the guest was actually sent, if anywhere. */
const openedUrls = (page) => page.evaluate(() => window.__opened || []);

/** Opens the receipt screen with (or without) the host secret on the device. */
async function openReceipt(page, { withHostKey = true } = {}) {
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  if (withHostKey) {
    await page.evaluate(() => localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value'));
  } else {
    await page.evaluate(() => localStorage.removeItem('billtap-hostkey-sess_test_1'));
  }
  await page.goto(`${base}/receipt-detail?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Who owes what').waitFor({ timeout: 15000 });
}

/** Walks step 1 and lands on the review screen. */
async function toReview(page) {
  await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
  // Reading starts the moment the photo is picked; there is no second tap.
  await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
  await page.getByRole('heading', { name: 'Olive Garden' }).or(page.getByLabel('Where were you?')).waitFor({ timeout: 15000 });
}

// A `money(page)` helper — every dollar figure on screen, in order — used to
// live here and was called by nothing. It is in git if a test ever wants it;
// what it was doing meanwhile was sitting inside a directory the old lint
// config never looked at.

/** The total in the receipt footer. */
async function totalOnScreen(page) {
  const t = await page.locator('text=/^\\$[\\d,]+\\.\\d{2}$/').last().innerText();
  return Number(t.replace(/[$,]/g, ''));
}

// ── The review screen opens simple ──────────────────────────────────────────

test('a scanned receipt lands on the review screen', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await assert.doesNotReject(page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 5000 }));
  } finally { await context.close(); }
});

test('the review screen has no text boxes to fill in by default', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    assert.equal(await page.locator('input:visible').count(), 0,
      'the default path is "read it and continue", not "fill in this form"');
  } finally { await context.close(); }
});

test('every scanned item is on screen with its price', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    for (const item of SCAN.items) assert.match(text, new RegExp(item.name));
    assert.match(text, /\$19\.95/);
    assert.match(text, /\$18\.50/);
  } finally { await context.close(); }
});

test('a quantity is shown as a multiplier and priced as a line, not a unit', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    assert.match(text, /2×\s*Breadsticks/);
    assert.match(text, /\$9\.00/, '2 × $4.50');
    assert.match(text, /3×\s*Iced Tea/);
    assert.match(text, /\$9\.75/, '3 × $3.25');
  } finally { await context.close(); }
});

test('the item count is stated once, in words a diner reads', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await assert.doesNotReject(page.getByText('4 items', { exact: true }).waitFor({ timeout: 3000 }));
  } finally { await context.close(); }
});

test('a clean scan gets no congratulatory banner', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    assert.ok(!/fix anything that looks wrong/i.test(text));
    assert.ok(!/Found 4 items/i.test(text));
  } finally { await context.close(); }
});

test('the total on screen is the subtotal plus tax plus tip', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    assert.equal(await totalOnScreen(page), Number((SUBTOTAL + SCAN.tax).toFixed(2)));
  } finally { await context.close(); }
});

test('a zero tip is not printed as a $0.00 line', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const rows = await page.locator('body').innerText();
    assert.ok(!/\$0\.00/.test(rows), 'nothing on this screen should read $0.00');
  } finally { await context.close(); }
});

test('tax is shown, because the diner is paying it', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    assert.match(text, /Tax/);
    assert.match(text, /\$4\.20/);
  } finally { await context.close(); }
});

// ── Editing ─────────────────────────────────────────────────────────────────

test('"Change something" is what opens the editor', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    const inputs = await page.locator('input:visible').count();
    assert.equal(inputs, 4 * 2 + 2, 'name and price per item, plus the title and tax');
  } finally { await context.close(); }
});

test('the editor closes again and the receipt comes back', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByRole('button', { name: /Looks good/i }).click();
    assert.equal(await page.locator('input:visible').count(), 0);
    await assert.doesNotReject(page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 3000 }));
  } finally { await context.close(); }
});

test('a corrected price is reflected in the total immediately', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const before = await totalOnScreen(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByLabel('Item 1 price').fill('29.95');
    assert.equal(await totalOnScreen(page), Number((before + 10).toFixed(2)));
  } finally { await context.close(); }
});

test('the price field shows the cents in full, even on a three-figure entrée', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    const field = page.getByLabel('Item 1 price');

    // index.css pads every number input 16px a side, and the root font is
    // fluid, so the box is a good deal narrower than its w-* class suggests.
    // $129.95 is an ordinary steakhouse line; if that does not fit, someone is
    // reading a price that is not the price.
    await field.fill('129.95');
    const fits = await field.evaluate((n) => n.scrollWidth <= n.clientWidth);
    assert.equal(fits, true, '129.95 is being clipped — the field is too narrow');
  } finally { await context.close(); }
});

test('removing an item drops it from the receipt and from the total', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const before = await totalOnScreen(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByRole('button', { name: /Remove Chicken Alfredo/i }).click();
    await page.getByRole('button', { name: /Looks good/i }).click();
    await page.getByText('3 items', { exact: true }).waitFor();
    assert.equal(await totalOnScreen(page), Number((before - 19.95).toFixed(2)));
    assert.ok(!(await page.locator('body').innerText()).includes('Chicken Alfredo'));
  } finally { await context.close(); }
});

test('an item the scan missed can be added by hand', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByRole('button', { name: /Add an item/i }).click();
    await page.getByLabel('Item 5 name').fill('Tiramisu');
    await page.getByLabel('Item 5 price').fill('8.95');
    await page.getByRole('button', { name: /Looks good/i }).click();
    const text = await page.locator('body').innerText();
    assert.match(text, /Tiramisu/);
    assert.match(text, /\$8\.95/);
  } finally { await context.close(); }
});

test('the restaurant name can be corrected, with suggestions', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByLabel('Where were you?').fill('Chip');
    await page.getByRole('button', { name: 'Chipotle', exact: true }).click();
    await page.getByRole('button', { name: /Looks good/i }).click();
    await assert.doesNotReject(page.getByRole('heading', { name: 'Chipotle' }).waitFor({ timeout: 3000 }));
  } finally { await context.close(); }
});

// ── When the scan is not trustworthy ────────────────────────────────────────

test('a low-confidence scan opens the editor by itself and says why', async () => {
  // Driven by the scan itself now, not by a stubbed verdict: the arithmetic
  // runs in the browser, so a receipt whose numbers do not reconcile is the
  // actual input. $57.20 of items and $4.20 tax against a printed $75.00.
  const { context, page } = await phone({ scan: { ...SCAN, total: 75 } });
  try {
    await toReview(page);
    assert.ok(await page.locator('input:visible').count() > 0, 'editing is already open');
    const text = await page.locator('body').innerText();
    assert.match(text, /hard to read/i);
    assert.match(text, /61\.40/, 'what the items actually come to');
    assert.match(text, /75\.00/, 'what the receipt claims');
  } finally { await context.close(); }
});

test('a total that does not match the receipt must be fixed or accepted before sharing', async () => {
  // $61.40 of lines against a printed $75.00. The AI reading is never trusted
  // silently: the QR stays locked until the host looks.
  const { context, page } = await phone({ scan: { ...SCAN, total: 75 } });
  try {
    await toReview(page);
    const qr = page.getByRole('button', { name: /Show the QR code/i });
    assert.equal(await qr.isDisabled(), true, 'the table cannot be invited to a bill that does not add up');
    assert.match(await page.getByTestId('receipt-gap').innerText(), /left short/);

    // Accepting is explicit and names the amount.
    await page.getByRole('button', { name: /Use \$61\.40 anyway/ }).click();
    assert.equal(await qr.isDisabled(), false, 'accepting the gap unlocks the QR');

    // Fixing the misread line clears the warning, live.
    await page.getByRole('button', { name: /Add an item/i }).click();
    const n = await page.locator('input[aria-label$=" price"]').count();
    await page.getByLabel(`Item ${n} name`).fill('Wine');
    await page.getByLabel(`Item ${n} price`).fill('13.60');
    assert.match(await page.getByTestId('receipt-check').innerText(), /Matches the \$75\.00/);
    assert.equal(await page.getByTestId('receipt-gap').count(), 0);
  } finally { await context.close(); }
});

test('a middling scan asks for a look without opening the editor', async () => {
  // The totals reconcile, but one item came back with no name — worth a glance,
  // not worth forcing nineteen fields open.
  const items = [...SCAN.items, { name: '', price: 0, quantity: 1 }];
  const { context, page } = await phone({ scan: { ...SCAN, items } });
  try {
    await toReview(page);
    assert.equal(await page.locator('input:visible').count(), 0);
    assert.match(await page.locator('body').innerText(), /quick look/i);
  } finally { await context.close(); }
});

test('a scan that found nothing opens the editor rather than an empty receipt', async () => {
  const { context, page } = await phone({ scan: { ...SCAN, items: [], tax: 0, tip: 0, total: 0 } });
  try {
    await toReview(page);
    assert.ok(await page.locator('input:visible').count() > 0);
  } finally { await context.close(); }
});

test('the arithmetic check cannot cost the diner their scan', async () => {
  // It used to be a server call awaited before anything was shown, so a failure
  // there discarded a perfectly good parse. It now runs in the browser, which
  // removes the failure mode rather than handling it — the endpoint is still
  // stubbed to 500 here to prove nothing depends on it.
  const { context, page } = await phone();
  try {
    await toReview(page);
    assert.match(await page.locator('body').innerText(), /Chicken Alfredo/);
  } finally { await context.close(); }
});

// ── Tip and split method ────────────────────────────────────────────────────

test('a tip preset adds the right amount to the total', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const before = await totalOnScreen(page);
    await page.getByRole('button', { name: 'Tip 20%' }).click();
    const expected = Number((before + SUBTOTAL * 0.2).toFixed(2));
    assert.equal(await totalOnScreen(page), expected);
    assert.match(await page.locator('body').innerText(), /Tip/);
  } finally { await context.close(); }
});

test('the tip is a percentage of the food, not of the food plus tax', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: 'Tip 20%' }).click();
    const text = await page.locator('body').innerText();
    assert.match(text, /\$11\.44/, '20% of the $57.20 subtotal');
  } finally { await context.close(); }
});

test('"No tip" is selectable and leaves the total at the bill', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: 'Tip 20%' }).click();
    await page.getByRole('button', { name: 'No tip' }).click();
    assert.equal(await totalOnScreen(page), Number((SUBTOTAL + SCAN.tax).toFixed(2)));
  } finally { await context.close(); }
});

test('a custom tip amount can be typed in', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const before = await totalOnScreen(page);
    await page.getByRole('button', { name: /Type a different amount/i }).click();
    await page.getByLabel(/Custom tip amount/i).fill('7');
    assert.equal(await totalOnScreen(page), Number((before + 7).toFixed(2)));
  } finally { await context.close(); }
});

test('itemized is the split method offered first, and it explains itself', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const chosen = page.getByRole('button', { name: /Everyone picks what they ate/i });
    assert.equal(await chosen.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('body').innerText(), /Tax and tip get split fairly/);
  } finally { await context.close(); }
});

test('exactly one split method is ever selected', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Split it evenly/i }).click();
    assert.equal(await page.locator('button[aria-pressed="true"]').filter({ hasText: /picks what they ate|evenly|decide who pays/ }).count(), 1);
    assert.match(await page.locator('body').innerText(), /Everyone pays the same amount/);
  } finally { await context.close(); }
});

// ── Getting the code ────────────────────────────────────────────────────────

test('the button says what it produces', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await assert.doesNotReject(page.getByRole('button', { name: /Show the QR code/i }).waitFor({ timeout: 3000 }));
    assert.match(await page.locator('body').innerText(), /no app, no sign-up/i);
  } finally { await context.close(); }
});

test('an itemized split with no items cannot be shared', async () => {
  const { context, page } = await phone({ scan: { ...SCAN, items: [], tax: 0, tip: 0, total: 0 } });
  try {
    await toReview(page);
    assert.equal(await page.getByRole('button', { name: /Show the QR code/i }).isDisabled(), true);
  } finally { await context.close(); }
});

test('creating the split sends the server what is on the screen', async () => {
  const { context, page, created } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: 'Tip 20%' }).click();
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForURL(/session-host\?id=sess_test_1/, { timeout: 10000 });

    const sent = created[0];
    assert.equal(sent.title, 'Olive Garden');
    assert.equal(sent.items.length, 4);
    assert.equal(sent.tax, 4.2);
    assert.equal(sent.split_mode, 'itemized');
    assert.equal(Number(sent.tip.toFixed(2)), 11.44);
    assert.equal(Number(sent.total_amount.toFixed(2)), Number((SUBTOTAL + 4.2 + 11.44).toFixed(2)));
  } finally { await context.close(); }
});

test('a guest is taken to the host screen, not bounced to a login', async () => {
  // The destination changed with the host key: whoever just made the split is
  // the host, and the button they pressed said "Show the QR code". It used to
  // ask Base44 whether they were signed in and drop a guest on the diner's
  // screen, which has no QR on it.
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForURL(/\/session-host\?id=/, { timeout: 10000 });
    assert.ok(!page.url().includes('/login'), 'a diner with no account must never see a login wall');
  } finally { await context.close(); }
});

// ── The screen itself ───────────────────────────────────────────────────────

test('the review screen fits a phone with nothing spilling sideways', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${width}px overflowed by ${overflow}px`);
    }
  } finally { await context.close(); }
});

test('the receipt is readable — real contrast, not near-black on black', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const contrast = await page.getByRole('heading', { name: 'Olive Garden' }).evaluate((el) => {
      const parse = (c) => {
        const n = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
        return { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 };
      };
      // The cards are rgba(255,255,255,0.03) over dark chrome. Reading that as
      // white is how a contrast check reports 1.04:1 on a page that is actually
      // fine — so composite the translucent layers down to an opaque colour.
      const flatten = (node) => {
        const stack = [];
        for (let n = node; n; n = n.parentElement) {
          const c = parse(getComputedStyle(n).backgroundColor);
          if (c.a > 0) stack.push(c);
          if (c.a === 1) break;
        }
        let out = stack.pop() || { r: 255, g: 255, b: 255, a: 1 };
        while (stack.length) {
          const top = stack.pop();
          out = {
            r: top.r * top.a + out.r * (1 - top.a),
            g: top.g * top.a + out.g * (1 - top.a),
            b: top.b * top.a + out.b * (1 - top.a),
            a: 1,
          };
        }
        return out;
      };
      const lum = ({ r, g, b }) => {
        const [R, G, B] = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * R + 0.7152 * G + 0.0722 * B;
      };
      const bg = flatten(el);
      const fg = parse(getComputedStyle(el).color);
      const text = fg.a === 1 ? fg : {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      };
      const a = lum(text), b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    assert.ok(contrast >= 4.5, `contrast was ${contrast.toFixed(2)}:1, below the 4.5:1 floor`);
  } finally { await context.close(); }
});

test('every interactive control on the review screen is thumb-sized', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    const small = await page.locator('button:visible').evaluateAll((els) =>
      els
        .map((e) => ({ label: (e.innerText || e.ariaLabel || '').slice(0, 30), h: e.getBoundingClientRect().height }))
        .filter((b) => b.h > 0 && b.h < 44));
    assert.deepEqual(small, [], 'controls under 44px are hard to hit while holding a phone');
  } finally { await context.close(); }
});

test('the review screen renders without a single console error', async () => {
  const { context, page, errors } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Change something/i }).click();
    await page.getByRole('button', { name: 'Tip 18%' }).click();
    // The stubbed auth check answers 401 and validateReceiptParse answers 500 on
    // purpose; the browser logs those itself. What must not appear is a React
    // error, a bad import or a null dereference.
    const real = errors.filter((e) => !IGNORED_CONSOLE.test(e));
    assert.deepEqual(real, []);
  } finally { await context.close(); }
});

// ── A guest host, from photograph to QR code ────────────────────────────────
//
// The journey the product is sold on, walked by someone with no account: scan
// the receipt at a restaurant table, get a code the table can scan. Every step
// of this used to end at a login wall or on a screen with no QR on it.

async function toHostScreen(page) {
  await toReview(page);
  await page.getByRole('button', { name: /Show the QR code/i }).click();
  await page.waitForURL(/\/session-host\?id=/, { timeout: 15000 });
  // The screen returns a spinner until the split loads; everything below it
  // only exists once it has.
  await page.getByRole('button', { name: /Claim My Items|View Progress/i }).waitFor({ timeout: 15000 });
}

test('a guest with no account reaches the QR screen after scanning', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    assert.ok(!page.url().includes('/login'), 'no account, no login wall');
  } finally { await context.close(); }
});

test('the button that says "Show the QR code" actually shows a QR code', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    await page.waitForTimeout(1500);
    const qr = await page.evaluate(() => {
      const square = [...document.querySelectorAll('svg')].find((s) => {
        const r = s.getBoundingClientRect();
        return r.width > 120 && Math.abs(r.width - r.height) < 4;
      });
      return square ? square.getBoundingClientRect().width : 0;
    });
    assert.ok(qr > 120, `expected a scannable QR, measured ${qr}px`);
  } finally { await context.close(); }
});

test('the QR is minted with the host key rather than an account', async () => {
  const { context, page, qrCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    await page.waitForTimeout(800);
    assert.ok(qrCalls.length > 0, 'the host screen asked for a token');
    assert.equal(qrCalls[0].host_key, 'hk_test_secret_value',
      'without the key this endpoint answers 401 and the guest host gets no QR');
  } finally { await context.close(); }
});

test('a guest host can set where the table should send the money', async () => {
  const { context, page, settingsCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    await page.getByRole('button', { name: /Claim My Items|View Progress/i }).click();
    await page.getByRole('button', { name: 'Venmo', exact: true }).click();
    await page.getByPlaceholder('e.g. @yourname').fill('@kai');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForTimeout(600);

    const call = settingsCalls.find((c) => c.host_payment_info);
    assert.ok(call, 'without this nobody at the table has anywhere to send money');
    assert.equal(call.host_key, 'hk_test_secret_value');
    assert.deepEqual(call.host_payment_info, { method: 'venmo', handle: '@kai' });
  } finally { await context.close(); }
});

test('the host screen fits a phone', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    await page.waitForTimeout(1200);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `overflowed by ${overflow}px`);
  } finally { await context.close(); }
});

// ── Confirming that the money arrived ───────────────────────────────────────

test('creating a split leaves the host secret on the device that made it', async () => {
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForURL(/\/session-host\?id=/, { timeout: 10000 });
    const stored = await page.evaluate(() => localStorage.getItem('billtap-hostkey-sess_test_1'));
    assert.equal(stored, 'hk_test_secret_value', 'without this the host can never confirm a payment');
  } finally { await context.close(); }
});

test('the host sees a confirm button naming the person and the amount', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await assert.doesNotReject(page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).waitFor({ timeout: 5000 }));
    await assert.doesNotReject(page.getByRole('button', { name: /Got \$40\.00 from Bob/i }).waitFor({ timeout: 5000 }));
  } finally { await context.close(); }
});

test('a diner without the host secret sees the split but gets no confirm buttons', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION, hostAllowed: false });
  try {
    await openReceipt(page, { withHostKey: false });
    assert.match(await page.locator('body').innerText(), /Alice/, 'they can still read their own receipt');
    assert.equal(await page.getByRole('button', { name: /Got \$/i }).count(), 0,
      'appending ?host=1 to the URL used to be enough to make these appear');
    assert.equal(await page.getByRole('button', { name: /Undo/i }).count(), 0);
  } finally { await context.close(); }
});

test('confirming sends the host key and the one participant, never the whole table', async () => {
  const { context, page, confirmCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByRole('button', { name: /Undo/i }).first().waitFor({ timeout: 5000 });

    assert.equal(confirmCalls.length, 1);
    assert.deepEqual(confirmCalls[0], {
      session_id: 'sess_test_1',
      participant_id: 'p_1700000000000_aaa',
      host_key: 'hk_test_secret_value',
      action: 'confirm',
    });
    assert.ok(!('participants' in confirmCalls[0]), 'the browser does not get to rewrite the participants array');
  } finally { await context.close(); }
});

test('a confirmed diner turns into an undo, and the tally moves', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    assert.match(await page.locator('body').innerText(), /0\/2 confirmed/);

    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByText('1/2 confirmed').waitFor({ timeout: 5000 });
    assert.match(await page.locator('body').innerText(), /You confirmed it/);
  } finally { await context.close(); }
});

test('the host can take a confirmation back', async () => {
  const { context, page, confirmCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByRole('button', { name: /Undo/i }).first().click();
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).waitFor({ timeout: 5000 });
    assert.equal(confirmCalls.at(-1).action, 'undo');
  } finally { await context.close(); }
});

test('"says they sent it" and "you confirmed it" are told apart in words', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    const text = await page.locator('body').innerText();
    assert.match(text, /Says they sent it/, 'Alice tapped the button');
    assert.match(text, /Not paid yet/, 'Bob has not');
    assert.ok(!/pending_verification/.test(text), 'a host should never be shown a schema enum');
  } finally { await context.close(); }
});

test('the tally counts confirmations, and says how many still need checking', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    const text = await page.locator('body').innerText();
    assert.match(text, /0\/2 confirmed/, 'nobody is confirmed yet, however many have tapped');
    assert.match(text, /1 waiting on you/);
  } finally { await context.close(); }
});

test('the host sees money collected against the bill, not just a headcount', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    assert.match(await page.locator('body').innerText(), /\$0\.00 of \$61\.40 collected/);
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByText(/\$21\.40 of \$61\.40 collected/).waitFor({ timeout: 5000 });
  } finally { await context.close(); }
});

test('the host sees every dollar of the bill, including what nobody has claimed', async () => {
  // A $30 bottle nobody has put their name to. Before, the host saw "0 of 2
  // confirmed" and nothing about the $30 they were about to absorb.
  const session = {
    ...HOST_SESSION,
    total_amount: 91.4,
    items: [...HOST_SESSION.items, { id: 'i3', name: 'Bottle of Chianti', price: 30, quantity: 1, claimed_by: [] }],
  };
  const { context, page } = await phone({ hostSession: session });
  try {
    await openReceipt(page);
    const breakdown = await page.getByTestId('money-breakdown').innerText();
    assert.match(breakdown, /Back to you\s+\$0\.00/);
    assert.match(breakdown, /Sent, check it arrived\s+\$21\.40/);
    assert.match(breakdown, /Not paid yet\s+\$40\.00/);
    assert.match(breakdown, /Nobody has claimed\s+\$31\.38/, 'the $30 bottle plus its share of the $4.20 tax');
    assert.match(await page.locator('body').innerText(), /1 item has not been claimed by anyone/);
    assert.match(await page.locator('body').innerText(), /In progress/, 'a status word, not "claiming"');
  } finally { await context.close(); }
});

test('everyone ticked off and the bill covered is a celebration', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByRole('button', { name: /Got \$40\.00 from Bob/i }).click();
    await page.getByText(/All Settled/i).waitFor({ timeout: 5000 });
    assert.match(await page.locator('body').innerText(), /\$61\.40 of \$61\.40 collected/);
  } finally { await context.close(); }
});

test('everyone ticked off but the bill short is not a celebration', async () => {
  // Alice was confirmed at $21.40 and then claimed another $10 of food, so her
  // share is $31.40 while what she actually handed over stays at $21.40. Every
  // row is ticked and the bill is still $10 light — the one case where a
  // headcount lies and only the money tells the truth.
  const short = structuredClone(HOST_SESSION);
  short.total_amount = 71.4;
  short.participants[0] = {
    ...short.participants[0],
    amount_owed: 31.4, payment_status: 'paid', paid_amount: 21.4, paid_at: 1,
  };
  const { context, page } = await phone({ hostSession: short });
  try {
    await openReceipt(page);
    assert.match(await page.locator('body').innerText(), /Claimed \$10\.00 more after paying/);

    await page.getByRole('button', { name: /Got \$40\.00 from Bob/i }).click();
    await page.getByText(/of the bill is still uncovered/i).waitFor({ timeout: 5000 });
    assert.ok(!(await page.locator('body').innerText()).includes('All Settled'));
  } finally { await context.close(); }
});

test('the receipt screen renders without console errors for the host', async () => {
  const { context, page, errors } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.getByRole('button', { name: /Got \$21\.40 from Alice/i }).click();
    await page.getByText('1/2 confirmed').waitFor({ timeout: 5000 });
    const real = errors.filter((e) => !IGNORED_CONSOLE.test(e));
    assert.deepEqual(real, []);
  } finally { await context.close(); }
});

test('the confirm controls are thumb-sized and the screen fits a phone', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `overflowed by ${overflow}px`);
    const small = await page.locator('button:visible').evaluateAll((els) =>
      els.map((e) => ({ label: (e.innerText || e.ariaLabel || '').slice(0, 30), h: e.getBoundingClientRect().height }))
        .filter((b) => b.h > 0 && b.h < 44));
    assert.deepEqual(small, []);
  } finally { await context.close(); }
});

// ── The rest of the app still boots ─────────────────────────────────────────

for (const route of ['/', '/restaurants', '/about', '/blog', '/blog/podium-alternative', '/blog/qr-without-pos-change', '/blog/catch-1-star-early', '/blog/cost-of-one-lost-regular', '/changelog', '/privacy', '/terms', '/new-receipt', '/login']) {
  test(`${route} renders on a phone without errors or sideways scroll`, async () => {
    const { context, page, errors } = await phone();
    try {
      await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
      const rootText = await page.locator('#root').innerText();
      assert.ok(rootText.trim().length > 0, 'the page painted something');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `overflowed by ${overflow}px`);
      const real = errors.filter((e) => !IGNORED_CONSOLE.test(e));
      assert.deepEqual(real, []);
    } finally { await context.close(); }
  });
}

// ── The table updating itself ───────────────────────────────────────────────
//
// The moment the product is sold on: as each person settles up, a tick appears
// on every other screen with nobody refreshing anything. This used to be a
// Session.subscribe() that could not fire for a guest, so the ticks only ever
// showed what was true when the page loaded.

test('a payment landing elsewhere appears on the host screen by itself', async () => {
  const { context, page, host, setHost } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    assert.match(await page.locator('body').innerText(), /0\/2 confirmed/);

    // Another device confirms Alice. Nothing is clicked here.
    const next = structuredClone(host());
    next.participants[0] = { ...next.participants[0], payment_status: 'paid', paid_amount: 21.4, paid_at: 1 };
    setHost(next);

    await page.getByText('1/2 confirmed').waitFor({ timeout: 15000 });
    assert.match(await page.locator('body').innerText(), /\$21\.40 of \$61\.40 collected/);
  } finally { await context.close(); }
});

test('a diner arriving shows up on the host screen without a refresh', async () => {
  const { context, page, host, setHost } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    const next = structuredClone(host());
    next.participants.push({
      participant_id: 'p_1700000000002_ccc', name: 'Priya', amount_owed: 0, payment_status: 'unpaid',
    });
    setHost(next);

    await page.getByText('Priya').first().waitFor({ timeout: 15000 });
    assert.match(await page.locator('body').innerText(), /0\/3 confirmed/);
  } finally { await context.close(); }
});

test('polling slows right down once the split is finished', async () => {
  const done = structuredClone(HOST_SESSION);
  done.status = 'completed';
  done.participants = done.participants.map((p) => ({ ...p, payment_status: 'paid', paid_amount: p.amount_owed }));

  const { context, page, pollCalls } = await phone({ hostSession: done });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value'));
    await page.goto(`${base}/receipt-detail?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Who owes what').waitFor({ timeout: 15000 });

    await page.waitForTimeout(6000);
    const settled = pollCalls.length;
    await page.waitForTimeout(8000);
    assert.equal(pollCalls.length, settled, 'a finished split is checked rarely, not every few seconds');
  } finally { await context.close(); }
});

test('a host undo after the split finished reaches the diner\'s open screen', async () => {
  /**
   * Polling used to stop at "completed", on the reasoning that nothing further
   * happens to a finished split. Undo does: the host takes back a confirmation,
   * the split reopens, and the diner owes again. Their open screen kept saying
   * "confirmed" until they reloaded. It now keeps checking every 30 seconds.
   */
  const paid = (p) => ({ ...p, payment_status: 'paid', paid_amount: p.amount_owed, paid_at: 1 });
  const done = {
    ...structuredClone(HOST_SESSION),
    host_payment_info: { method: 'venmo', handle: '@kai' },
    status: 'completed',
  };
  done.participants = done.participants.map(paid);
  const { context, page, host, setHost } = await phone({ hostSession: done });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /Payment confirmed by the host/ }).waitFor({ timeout: 15000 });

    const undone = structuredClone(host());
    undone.status = 'claiming';
    undone.participants = undone.participants.map((p) => (p.participant_id === 'p_1700000000001_bbb'
      ? { participant_id: p.participant_id, name: p.name, amount_owed: p.amount_owed, payment_status: 'unpaid' }
      : p));
    setHost(undone);

    await page.getByRole('button', { name: /^Pay \$.* via Venmo/i }).waitFor({ timeout: 40000 });
  } finally { await context.close(); }
});

test('a phone in a pocket does not poll', async () => {
  const { context, page, pollCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    // Report the tab as hidden from the very first paint, the way a locked
    // phone would. Most of a meal is spent like this.
    await page.addInitScript(() => {
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
      Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value'));
    await page.goto(`${base}/receipt-detail?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(8000);

    assert.ok(pollCalls.length <= 1,
      `a hidden tab made ${pollCalls.length} polls; a table of six would be paying for all of them`);
  } finally { await context.close(); }
});

test('every poll says which diner it is for, so one table is not one bucket', async () => {
  const { context, page, statusCalls } = await phone({ hostSession: HOST_SESSION, hostAllowed: false });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(6000);

    assert.ok(statusCalls.length > 0, 'the claim screen polls');
    const withParticipant = statusCalls.filter((c) => c.participant_id);
    assert.ok(withParticipant.length > 0, 'the poll is scoped to a diner');
    assert.equal(withParticipant[0].header, withParticipant[0].participant_id,
      'the rate-limit header rides along, or six diners on one wifi share one allowance');
  } finally { await context.close(); }
});

test('taking the phone back out of a pocket reads the split at once', async () => {
  // The likeliest moment for something to have changed is the moment you look
  // again, so this must not wait out the interval — the tick a diner is waiting
  // for should already be there when the screen lights up.
  const { context, page, pollCalls, host, setHost } = await phone({ hostSession: HOST_SESSION });
  try {
    await page.addInitScript(() => {
      window.__hidden = true;
      Object.defineProperty(document, 'visibilityState', {
        get: () => (window.__hidden ? 'hidden' : 'visible'), configurable: true,
      });
      Object.defineProperty(document, 'hidden', { get: () => window.__hidden, configurable: true });
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value'));
    await page.goto(`${base}/receipt-detail?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);

    const whileAway = pollCalls.length;

    // Someone paid while the phone was face-down on the table.
    const next = structuredClone(host());
    next.participants[0] = { ...next.participants[0], payment_status: 'paid', paid_amount: 21.4, paid_at: 1 };
    setHost(next);

    await page.evaluate(() => {
      window.__hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // Well inside FAST_MS, so this can only pass if the visibility handler read
    // straight away rather than the next scheduled tick happening to land.
    await page.getByText('1/2 confirmed').waitFor({ timeout: 1200 });
    assert.ok(pollCalls.length > whileAway, 'coming back should read, not wait');
  } finally { await context.close(); }
});

// ── A bill history for someone with no account ──────────────────────────────
//
// "Bill History — every split you've been in" is on the landing page. For a
// guest host, the person this product is built for, /dashboard used to answer
// by replacing the page with the landing page.

test('a guest with no account can see the splits from their phone', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Olive Garden', total: 61.4, status: 'claiming',
          role: 'host', participants: 2, paid: 1, created_at: Date.now() },
      ]));
    });
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });

    await page.getByText('Olive Garden').first().waitFor({ timeout: 15000 });
    assert.ok(!page.url().includes('/login'));
    const text = await page.locator('body').innerText();
    assert.match(text, /Splits from this phone/);
    assert.match(text, /\$61\.40/);
  } finally { await context.close(); }
});

test('the history is drawn from the cache before the network answers', async () => {
  // A list that waits on N round-trips before painting is a list that looks
  // broken on a restaurant's wifi.
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Cached Diner', total: 42, status: 'claiming',
          participants: 3, paid: 2, created_at: Date.now() },
      ]));
    });
    // Every read hangs, so anything on screen came from the cache.
    await page.route('**/fn/getSplitStatus', () => {});
    await page.route('**/fn/getSessionAsHost', () => {});
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });

    await page.getByText('Cached Diner').waitFor({ timeout: 10000 });
    assert.match(await page.locator('body').innerText(), /2 of 3 paid/);
  } finally { await context.close(); }
});

test('the cached summary is replaced by what the server actually says', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Stale Title', total: 1, status: 'claiming',
          role: 'host', participants: 0, paid: 0, created_at: Date.now() },
      ]));
    });
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });

    await page.getByText('Olive Garden').first().waitFor({ timeout: 15000 });
    assert.match(await page.locator('body').innerText(), /\$61\.40/);
  } finally { await context.close(); }
});

test('a split whose row is gone leaves the cached entry in place', async () => {
  const { context, page } = await phone({ hostSession: null });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'ghost', title: 'Last Tuesday', total: 20, status: 'completed',
          participants: 2, paid: 2, created_at: Date.now() },
      ]));
    });
    await page.route('**/fn/getSplitStatus', (r) =>
      r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Session not found"}' }));
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });

    await page.getByText('Last Tuesday').waitFor({ timeout: 10000 });
    assert.match(await page.locator('body').innerText(), /Last Tuesday/,
      'one bad read must not empty somebody history');
  } finally { await context.close(); }
});

test('the history opens the host screen for a split you hosted', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap-hostkey-sess_test_1', 'hk_test_secret_value');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Olive Garden', total: 61.4, role: 'host',
          participants: 2, paid: 0, created_at: Date.now() },
      ]));
    });
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Olive Garden').first().waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Olive Garden/i }).first().click();

    await page.waitForURL(/receipt-detail\?id=sess_test_1/, { timeout: 10000 });
    assert.ok(!page.url().includes('host=1'), 'that flag stopped meaning anything when the host key landed');
  } finally { await context.close(); }
});

test('the history opens the claim screen for a split you only ate at', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION, hostAllowed: false });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.removeItem('billtap-hostkey-sess_test_1');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Olive Garden', total: 61.4, role: 'guest',
          participants: 2, paid: 0, created_at: Date.now() },
      ]));
    });
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Olive Garden').first().waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Olive Garden/i }).first().click();

    await page.waitForURL(/\/claim\?id=sess_test_1/, { timeout: 10000 });
  } finally { await context.close(); }
});

test('a guest sees what they owe, not a column they cannot read', async () => {
  // The scoped read withholds everyone else's amount_owed, so summing every
  // participant would show a diner $0.00 owed on a bill they have not paid.
  const owing = structuredClone(HOST_SESSION);
  owing.participants = [
    { participant_id: 'p_1700000000000_aaa', name: 'Alice', payment_status: 'paid' },
    { participant_id: 'p_1700000000009_zzz', name: 'You', amount_owed: 23.5, payment_status: 'unpaid' },
  ];
  const { context, page } = await phone({ hostSession: owing, hostAllowed: false });
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('billtap_participant_id', 'p_1700000000009_zzz');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_test_1', title: 'Olive Garden', total: 61.4, role: 'guest',
          participants: 2, paid: 1, created_at: Date.now() },
      ]));
    });
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText('You owe').waitFor({ timeout: 15000 });
    await page.getByText('$23.50').first().waitFor({ timeout: 10000 });
  } finally { await context.close(); }
});

test('Bills keeps what you owe apart from what you are owed', async () => {
  // Found 1 Dec 2026: the cards summed every unpaid share whatever your part in
  // the bill, so a guest who had hosted one dinner saw their friends' $46.45
  // added to their own $12.05 under "You owe", and money collected as host
  // under "You paid".
  const { context, page, errors } = await phone({ hostSession: null });
  const ME = 'p_1700000000009_zzz';
  const SESSIONS = {
    sess_host_a: { id: 'sess_host_a', title: 'Olive Garden', total_amount: 70.55, status: 'claiming', split_mode: 'even', participants: [
      { participant_id: 'p_a', name: 'Kim', amount_owed: 24.10, payment_status: 'paid', paid_amount: 24.10 },
      { participant_id: 'p_b', name: 'Dev', amount_owed: 23.20, payment_status: 'pending_verification' },
      { participant_id: 'p_c', name: 'Hana', amount_owed: 23.25, payment_status: 'unpaid' }] },
    sess_guest_b: { id: 'sess_guest_b', title: 'Taco night', total_amount: 48.2, status: 'claiming', participants: [
      { participant_id: 'p_x', name: 'Ana', payment_status: 'paid' },
      { participant_id: ME, name: 'You', amount_owed: 12.05, payment_status: 'unpaid' }] },
  };
  for (const fn of ['getSessionAsHost', 'getSplitStatus']) {
    await page.route(`**/api/fn/${fn}`, async (route) => {
      const { session_id: id } = JSON.parse(route.request().postData() || '{}');
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSIONS[id] }) });
    });
  }
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((ME) => {
      localStorage.setItem('billtap_participant_id', ME);
      localStorage.setItem('billtap-hostkey-sess_host_a', 'hk_a');
      localStorage.setItem('billtap-split-history', JSON.stringify([
        { id: 'sess_host_a', title: 'Olive Garden', total: 70.55, role: 'host', participants: 3, paid: 1, created_at: Date.now() },
        { id: 'sess_guest_b', title: 'Taco night', total: 48.2, role: 'guest', participants: 2, paid: 1, created_at: Date.now() - 1000 },
      ]));
    }, ME);
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    const tile = (label) => page.locator('div.rounded-2xl', { has: page.getByText(label, { exact: true }) }).first();
    // Unpaid plus sent-but-unconfirmed on the bill you hosted; your own share on the one you joined.
    await tile("You're owed").getByText('$46.45').waitFor({ timeout: 15000 });
    await tile('You owe').getByText('$12.05').waitFor();
    assert.equal(await page.getByText('$58.50').count(), 0, 'the two are never added together');
    assert.equal(await page.getByText('You paid', { exact: true }).count(), 0);
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('a phone with no history is invited to split its first bill', async () => {
  const { context, page } = await phone({ hostSession: null });
  try {
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/No bills yet/i).waitFor({ timeout: 15000 });
    assert.ok(!page.url().includes('/login'));
  } finally { await context.close(); }
});

// ── Forgetting a password ───────────────────────────────────────────────────
//
// Login.jsx has linked to /forgot-password since it was written and the page
// never existed, so the whole recovery path ended at a 404.

async function authPage(path) {
  const context = await browser.newContext({
    viewport: PHONE, deviceScaleFactor: 2, userAgent: IPHONE_UA, isMobile: true, hasTouch: true,
  });
  const errors = [];
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  const authCalls = [];
  // Supabase auth lives on another origin, so this cannot be scoped to /api/.
  await page.route('**/auth/v1/**', async (route) => {
    authCalls.push({ url: route.request().url(), body: route.request().postDataJSON?.() });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/')) {
      authCalls.push({ url, body: route.request().postDataJSON?.() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
  return { context, page, errors, authCalls };
}

test('sign-in asks for an email and nothing else', async () => {
  // There is no password field any more. The reset flow it implied ran on a
  // third party's domain, with a link that 404'd, and it locked the owner out
  // of his own product — see src/pages/Login.jsx. No password, nothing to
  // reset, nothing to break.
  const { context, page } = await authPage('/login');
  try {
    assert.equal(await page.locator('input[type="password"]').count(), 0,
      'a password field means a reset flow, and a reset flow is what broke');
    await page.getByLabel('Email').waitFor();
    await page.getByRole('button', { name: /Email me a sign-in link/i }).waitFor();
  } finally { await context.close(); }
});

test('asking for a link sends the request and says so', async () => {
  const { context, page, authCalls } = await authPage('/login');
  try {
    await page.getByLabel('Email').fill('owner@example.com');
    await page.getByRole('button', { name: /Email me a sign-in link/i }).click();
    await page.getByRole('heading', { name: /Check your email/i }).waitFor({ timeout: 10000 });
    assert.ok(authCalls.length >= 1, 'no request left the browser');
  } finally { await context.close(); }
});

test('the confirmation never reveals whether that email has an account', async () => {
  // This endpoint would otherwise answer, to anybody who asks, whether a given
  // address is a BillTap customer. The wording is deliberately conditional.
  const { context, page } = await authPage('/login');
  try {
    await page.getByLabel('Email').fill('definitely-not-a-user@example.com');
    await page.getByRole('button', { name: /Email me a sign-in link/i }).click();
    await page.getByRole('heading', { name: /Check your email/i }).waitFor({ timeout: 10000 });
    const text = await page.locator('body').innerText();
    assert.match(text, /If .* has a BillTap account/i);
    assert.ok(!/no account|not found|unknown/i.test(text), 'the screen disclosed whether the address exists');
  } finally { await context.close(); }
});

test('a failure to send is reported without disclosing anything either', async () => {
  const context = await browser.newContext({ viewport: PHONE, userAgent: IPHONE_UA, isMobile: true });
  const page = await context.newPage();
  try {
    await page.route('**/auth/**', (r) =>
      r.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate limited"}' }));
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Email').fill('owner@example.com');
    await page.getByRole('button', { name: /Email me a sign-in link/i }).click();
    await page.getByRole('alert').waitFor({ timeout: 10000 });
    const text = await page.getByRole('alert').innerText();
    assert.match(text, /Could not send/i);
    assert.ok(!/no account|not found/i.test(text));
  } finally { await context.close(); }
});

test('the old reset links land on sign-in instead of a dead end', async () => {
  // Both paths are in Base44's old emails and in people's history. A 404 is the
  // worst answer for somebody who is already unable to get in, which is exactly
  // how this migration started.
  for (const path of ['/forgot-password', '/reset-password?token=stale']) {
    const context = await browser.newContext({ viewport: PHONE, userAgent: IPHONE_UA, isMobile: true });
    const page = await context.newPage();
    try {
      const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200, `${path} answered ${response.status()}`);
      await page.getByRole('button', { name: /Email me a sign-in link/i }).waitFor({ timeout: 10000 });
    } finally { await context.close(); }
  }
});

test('signing up is the same screen, not a second one to get wrong', async () => {
  const context = await browser.newContext({ viewport: PHONE, userAgent: IPHONE_UA, isMobile: true });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/register`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Email me a sign-in link/i }).waitFor({ timeout: 10000 });
  } finally { await context.close(); }
});

test('the sign-in screen says out loud that splitting needs no account', async () => {
  // The single most important property of this product, stated where somebody
  // who wandered onto the login page by mistake will read it.
  const { context, page } = await authPage('/login');
  try {
    // Waited for, not assumed. authPage returns at domcontentloaded, and
    // reading body text before React has rendered gets a single letter of the
    // shell — which fails with a message that looks nothing like the cause.
    await page.getByRole('button', { name: /Email me a sign-in link/i }).waitFor({ timeout: 10000 });
    assert.match(await page.locator('body').innerText(), /never needs an account/i);
  } finally { await context.close(); }
});

test('the recovery pages fit a phone and log nothing', async () => {
  for (const path of ['/forgot-password', '/reset-password?token=abc']) {
    const { context, page, errors } = await authPage(path);
    try {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${path} overflowed by ${overflow}px`);
      assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
    } finally { await context.close(); }
  }
});

// ── The security page ───────────────────────────────────────────────────────

test('the security page renders and is reachable from the footer', async () => {
  const { context, page, errors } = await phone();
  try {
    await page.goto(`${base}/security`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Security', level: 1 }).waitFor({ timeout: 10000 });
    const text = await page.locator('#root').innerText();
    assert.match(text, /never see a card number/i);
    assert.match(text, /security@billtap\.app/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `overflowed by ${overflow}px`);
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('the gaps are on the page, not buried in a comment', async () => {
  // The section that makes the rest of the page worth reading. If it is ever
  // quietly dropped for looking bad next to a competitor, this fails.
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/security`, { waitUntil: 'networkidle' });
    const text = await page.locator('#root').innerText();
    assert.match(text, /have not had a third-party penetration test/i);
    assert.match(text, /hold no security certification/i);
    assert.match(text, /Encryption at rest is our providers/i);
  } finally { await context.close(); }
});

test('a researcher can find the reporting route without reading prose', async () => {
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/security`, { waitUntil: 'networkidle' });
    const mailto = page.getByRole('link', { name: /security@billtap\.app/ });
    assert.equal(await mailto.getAttribute('href'), 'mailto:security@billtap.app');
    const wellKnown = page.getByRole('link', { name: /security\.txt/ });
    assert.equal(await wellKnown.getAttribute('href'), '/.well-known/security.txt');
  } finally { await context.close(); }
});

test('the security page is in the prerendered HTML, not only after React boots', async () => {
  // Vendor questionnaires and crawlers do not run JavaScript.
  const res = await fetch(`${base}/security.html`);
  const html = await res.text();
  assert.match(html, /never see a card number/i);
  assert.match(html, /penetration test/i);
});

// ── How long a scan takes ───────────────────────────────────────────────────
//
// "Scanning takes too long" has been the standing complaint about this product.
// The upload is the longest phase on a restaurant's wifi, and it used to wait
// for a button press that comes seconds after the photo is chosen.

test('the upload starts when the photo is chosen, not when the button is tapped', async () => {
  const { context, page, uploadCalls } = await phone();
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });

    // Nobody has pressed anything yet.
    await page.waitForTimeout(1500);
    assert.equal(uploadCalls.length, 1,
      'the network sat idle here — the seconds between picking a photo and finding the button');
  } finally { await context.close(); }
});

test('a scan does not upload the same photo twice', async () => {
  const { context, page, uploadCalls } = await phone();
  try {
    await toReview(page);
    /**
     * Waited for, then held — not read the instant the review screen appears.
     *
     * The upload is started in the background on file select and the review
     * screen can paint before the route handler has recorded that request. An
     * instant read counted zero on a slow machine and failed a correct app
     * about one run in six. Waiting for the first call, then holding a beat
     * longer, still catches the bug this test exists for: a second upload of
     * the same photo would land inside that window and make the count two.
     */
    const deadline = Date.now() + 5000;
    while (uploadCalls.length < 1 && Date.now() < deadline) await page.waitForTimeout(50);
    await page.waitForTimeout(400);
    assert.equal(uploadCalls.length, 1, 'the background upload is reused, not repeated');
  } finally { await context.close(); }
});

test('picking the photo is enough: the receipt is read with no second tap', async () => {
  // "Parse Receipt with AI" used to be a second decision after choosing the
  // photo — the one thing on the screen a guest had to work out. Now the pick
  // starts the read, and the button exists only as the retry.
  const { context, page, scanCalls } = await phone();
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Read the receipt again/i }).count(), 0,
      'no disabled gold bar before there is anything to read');
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 15000 });
    assert.equal(scanCalls.length, 1, 'read once, not once per render');
  } finally { await context.close(); }
});

test('on a phone the photo box talks about taking a photo, not dropping or clicking', async () => {
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Tap to take a photo').waitFor({ timeout: 15000 });
    assert.equal(await page.getByText(/Drop receipt photo|click to upload/i).count(), 0);
  } finally { await context.close(); }
});

test('a retaken photo after a failed read is the one the split keeps', async () => {
  // The bug worth guarding: matching the second photo with the first upload is
  // a receipt for the wrong table. Since reading starts on pick, the moment a
  // guest can retake is after a read fails — so that is where this is tested.
  const { context, page, uploadCalls, created, scanCalls } = await phone({ hostSession: HOST_SESSION, scanFailures: 1 });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('alert').waitFor({ timeout: 15000 });

    await page.locator('#file-input').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 15000 });
    assert.equal(scanCalls.length, 2);

    // And it is the SECOND photo that gets used. Carrying the first one
    // forward would attach the wrong table's receipt to this split.
    //
    // Matched on the object key rather than a stubbed response URL: the key is
    // minted per upload by uploadReceipt.js and the public URL is derived from
    // it, so this checks the thing the app actually stored rather than
    // something the test handed it.
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForURL(/session-host/, { timeout: 10000 });
    // Counted here, not straight after the read: storing the photo runs
    // alongside the read and nothing waits for it until the split is created.
    assert.equal(uploadCalls.length, 2);
    const secondKey = new URL(uploadCalls[1].url).pathname.split('/').pop();
    assert.ok(
      created[0].image_url.includes(secondKey),
      `the split kept the first photo: stored ${created[0].image_url}, expected the key ${secondKey}`,
    );
  } finally { await context.close(); }
});

test('the arithmetic check costs no network call at all', async () => {
  // It was a third round trip, awaited before the diner saw anything, to add up
  // a column of numbers the phone was already holding.
  const { context, page } = await phone();
  const calls = [];
  try {
    page.on('request', (r) => { if (r.url().includes('validateReceiptParse')) calls.push(r.url()); });
    await toReview(page);
    assert.deepEqual(calls, []);
  } finally { await context.close(); }
});

test('a receipt that does not add up is still caught, without the server', async () => {
  const { context, page } = await phone({
    scan: { title: 'Olive Garden', items: [{ name: 'Steak', price: 20, quantity: 1 }], tax: 0, tip: 0, total: 95 },
  });
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    assert.match(text, /hard to read/i, 'low confidence opens the editor and says why');
    assert.match(text, /20\.00/);
    assert.match(text, /95\.00/);
  } finally { await context.close(); }
});

test('a clean receipt is not accused of being hard to read', async () => {
  const { context, page } = await phone({
    scan: { title: 'Olive Garden', items: [{ name: 'Steak', price: 20, quantity: 1 }], tax: 2, tip: 3, total: 25 },
  });
  try {
    await toReview(page);
    const text = await page.locator('body').innerText();
    assert.ok(!/hard to read/i.test(text));
    assert.equal(await page.locator('input:visible').count(), 0, 'the editor stays shut');
  } finally { await context.close(); }
});

// ── Reading the receipt without Base44 ──────────────────────────────────────

test('the scan goes straight to our own endpoint, not through Base44', async () => {
  const { context, page, scanCalls } = await phone();
  try {
    await toReview(page);
    assert.equal(scanCalls.length, 1);
  } finally { await context.close(); }
});

test('the model no longer waits for the image to finish uploading', async () => {
  // The change that matters. With storage crawling at 4 seconds, the scan used
  // to sit behind it waiting for a URL; now the image goes to the model inline
  // and storage runs alongside.
  const { context, page } = await phone({ uploadDelayMs: 4000 });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    const started = Date.now();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 20000 });
    const elapsed = Date.now() - started;

    assert.ok(elapsed < 3000, `waited ${elapsed}ms behind a 4s upload that nothing needed`);
  } finally { await context.close(); }
});

test('a split still carries its receipt image, just not on the critical path', async () => {
  const { context, page, created, uploadCalls } = await phone({ uploadDelayMs: 1200, hostSession: HOST_SESSION });
  try {
    await toReview(page);
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForURL(/session-host/, { timeout: 15000 });
    const key = new URL(uploadCalls[0].url).pathname.split('/').pop();
    assert.ok(created[0].image_url.includes(key), `stored ${created[0].image_url}, expected key ${key}`);
  } finally { await context.close(); }
});

test('a scan that cannot run says so, with a retry that could work', async () => {
  // There used to be a fallback through Base44's InvokeLLM here, and these two
  // tests asserted it. It has been removed on purpose: reaching Base44 needed a
  // Base44 session and operators are on Supabase now, so the "degraded" path
  // could only fail a second time — more slowly, after waiting on an upload the
  // fast path does not wait for.
  //
  // What replaces it is not nothing. The failure surfaces in ErrorNotice, in
  // the page, with the server's own sentence and a retry button that genuinely
  // can succeed — a busy model, a dropped connection. That is the behaviour
  // worth holding, so it is what is tested.
  const { context, page, scanCalls } = await phone({ directScan: false });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });

    await page.getByRole('alert').waitFor({ timeout: 15000 });
    assert.equal(scanCalls.length, 1, 'it tried once');

    const notice = await page.getByRole('alert').innerText();
    // Not a modal, and not "please try again" for a failure retrying cannot fix.
    assert.ok(notice.length > 0, 'the failure has to be visible in the page');
    assert.ok(
      !/undefined|\[object Object\]/i.test(notice),
      `the notice rendered a placeholder instead of a message: ${notice}`,
    );
  } finally { await context.close(); }
});

test('after a failed read, "Read the receipt again" retries the same photo', async () => {
  const { context, page, scanCalls, uploadCalls } = await phone({ scanFailures: 1 });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('alert').waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Read the receipt again/i }).click();
    await page.getByRole('heading', { name: 'Olive Garden' }).waitFor({ timeout: 15000 });
    assert.equal(scanCalls.length, 2);
    assert.equal(uploadCalls.length, 1, 'the retry reuses the upload already made');
  } finally { await context.close(); }
});

test('a failed scan creates no split, so nobody pays against a receipt we could not read', async () => {
  const { context, page, created } = await phone({ directScan: false, hostSession: HOST_SESSION });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByRole('alert').waitFor({ timeout: 15000 });

    assert.deepEqual(created, [], 'a split was created from a receipt that was never read');
  } finally { await context.close(); }
});

// ── Layer 1: what a guest is actually made to download ──────────────────────
//
// Most of this product's traffic is a stranger at a restaurant table with one
// bar of signal who will never have an account. Every kilobyte on that path is
// paid for by somebody who did not choose to be here and cannot leave and come
// back later.
//
// These assert the shape of the loading, not a byte budget: a size threshold
// goes stale the week someone adds a page, and then it either fails constantly
// or gets raised until it means nothing.

/** Every URL the browser actually requested, in order. */
async function requestsFor(path) {
  const context = await browser.newContext({
    viewport: PHONE, deviceScaleFactor: 2, userAgent: IPHONE_UA, isMobile: true, hasTouch: true,
  });
  const urls = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    urls.push(url);
    // Third parties are blocked rather than fetched: this measures what the app
    // asks for, and a test that reaches analytics is slow and flaky and mildly
    // rude.
    if (!url.startsWith(base)) return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
  await context.close();
  return urls;
}

test('a guest never downloads the sign-in client', async () => {
  // It is 56 KB gzipped and it was in the entry chunk, so every diner fetched
  // the whole auth library before the page painted — to discover they are not
  // signed in, which they never will be. Loading it on demand took the entry
  // chunk from 223 KB to 168 KB gzipped.
  const urls = await requestsFor('/');
  const fetched = urls.filter((u) => u.startsWith(base) && u.endsWith('.js'));

  const auth = [];
  for (const url of fetched) {
    const file = join(DIST, new URL(url).pathname);
    if (!existsSync(file)) continue;
    if (readFileSync(file, 'utf8').includes('GoTrueClient')) auth.push(url);
  }

  assert.deepEqual(auth, [], `the auth client was downloaded by a guest: ${auth.join(', ')}`);
});

test('a sign-in link arriving in the URL loads the client, with nothing in storage', async () => {
  // The half that is easy to lose. A magic link lands with the session in the
  // address bar and nothing stored yet, so a storage-only check would make the
  // link silently do nothing — the exact failure this migration exists to end.
  //
  // Asserted against a real navigation because the same claim was a source grep
  // first, and a mutation test showed that blanking the URL check still passed:
  // the words it searched for also appeared in the comment above the code.
  const urls = await requestsFor('/#access_token=pretend&type=magiclink');
  const fetched = urls.filter((u) => u.startsWith(base) && u.endsWith('.js'));

  let found = false;
  for (const url of fetched) {
    const file = join(DIST, new URL(url).pathname);
    if (existsSync(file) && readFileSync(file, 'utf8').includes('GoTrueClient')) found = true;
  }
  assert.ok(found, 'a magic link would have done nothing at all');
});

test('the sign-in screen does download it, because that is what it is for', async () => {
  // The other half. Without this the first test passes just as well by the
  // client being broken, and nobody could sign in at all.
  const urls = await requestsFor('/login');
  const fetched = urls.filter((u) => u.startsWith(base) && u.endsWith('.js'));

  let found = false;
  for (const url of fetched) {
    const file = join(DIST, new URL(url).pathname);
    if (existsSync(file) && readFileSync(file, 'utf8').includes('GoTrueClient')) found = true;
  }

  assert.ok(found, 'the sign-in screen must load the auth client');
});

// ── The rating screen, and the gate that used to live in it ─────────────────
//
// This block is the regression guard on review gating. RatingCapture once
// forked on the star count and showed the Google button only to guests above
// the restaurant's threshold, which is a practice the FTC's review rule covers
// and Google's policy removes reviews for. The fork still exists — a low rating
// is asked what went wrong and pages the manager — but it now rejoins, and
// every guest ends on the same button. None of that had browser coverage.

test('a one-star guest is heard first and still reaches the Google button', async () => {
  const { context, page, errors } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 1 });

    // Heard first: the complaint box, not the review link.
    await page.getByText(/What went wrong\?/i).waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: /Review us on Google/i }).count(), 0,
      'the review link must not be the first thing an unhappy guest is offered');

    await page.locator('textarea').fill('Waited forty minutes for the mains.');
    await page.getByRole('button', { name: /Send to the manager/i }).click();

    // And then reaches it anyway. This is the whole point of the change.
    const google = page.getByRole('button', { name: /Review us on Google/i });
    await google.waitFor({ timeout: 10000 });
    assert.ok(await google.isEnabled(), 'a one-star guest gets the same working button as everyone else');

    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('skipping the complaint box does not cost the guest the link either', async () => {
  // The gate's likeliest hiding place. A guest who does not feel like typing
  // must not be quietly routed out of the flow instead — that is the same
  // suppression wearing a different button.
  const { context, page } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 2 });
    await page.getByText(/What went wrong\?/i).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /^Skip$/ }).click();

    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 10000 });
  } finally { await context.close(); }
});

test('the manager is still paged, which is the half that is paid for', async () => {
  const { context, page, ratingCalls, alertCalls } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 2 });
    await page.locator('textarea').fill('Cold soup.');
    await page.getByRole('button', { name: /Send to the manager/i }).click();
    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 10000 });

    /**
     * Twice, and that is the fix rather than a bug.
     *
     * The first call goes out on the star tap, before this guest had typed
     * anything — which is the whole point: somebody who taps one star and
     * walks out used to page nobody, and they are the guest this product
     * exists to catch. The second carries what they went on to say.
     *
     * How many emails that becomes is the server's decision, not this
     * screen's: rating-alert.js sends the second only when the row has
     * acquired a comment it did not have before, so the spend cap survives.
     */
    assert.equal(alertCalls.length, 2, 'paged on the tap, then again with the detail');
    for (const call of alertCalls) {
      assert.equal(call.rating_id, 'rat_test_1', 'named the rating, not the restaurant');
    }

    const comment = ratingCalls.find((c) => c.action === 'contact');
    assert.ok(comment, 'the comment reached the server');
    assert.equal(comment.comment, 'Cold soup.',
      'stored before the alert fires, or the operator opens an email emptier than the record');
  } finally { await context.close(); }
});

test('a five-star guest is not made to answer "what went wrong" first', async () => {
  // The other half of the fork. Without this, a build that simply showed the
  // complaint box to everybody would pass every test above.
  const { context, page } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 5 });
    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 10000 });
    assert.equal(await page.getByText(/What went wrong\?/i).count(), 0,
      'a rave does not get interrogated on the way out');
  } finally { await context.close(); }
});

test('the tap through to Google is recorded as a tap, not as permission', async () => {
  // routed_to_google used to be written from the star count before the guest
  // had done anything — a record of who the app was willing to let leave. It is
  // now stamped by this tap, so the dashboard number means what its label says.
  const { context, page, ratingCalls } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 5 });
    const google = page.getByRole('button', { name: /Review us on Google/i });
    await google.waitFor({ timeout: 10000 });

    assert.equal(ratingCalls.filter((c) => c.action === 'routed').length, 0, 'nothing stamped before the tap');
    await google.click();

    await page.getByText(/Thank you/i).waitFor({ timeout: 10000 });
    const routed = ratingCalls.filter((c) => c.action === 'routed');
    assert.equal(routed.length, 1, 'the tap was recorded');
    assert.equal(routed[0].rating_id, 'rat_test_1');

    assert.deepEqual(await openedUrls(page), [RESTAURANT.google_review_url],
      'and the guest actually went to the listing');
  } finally { await context.close(); }
});

test('a low rating that taps through is recorded too — it is not a contradiction', async () => {
  // The case the old model could not represent. Under `stars > threshold` a
  // two-star guest reaching Google was impossible by construction; it is now
  // simply a thing that can happen, and the row has to be able to say so.
  const { context, page, ratingCalls } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 2 });
    await page.getByRole('button', { name: /^Skip$/ }).click();
    await page.getByRole('button', { name: /Review us on Google/i }).click();

    await page.getByText(/Thank you/i).waitFor({ timeout: 10000 });
    assert.equal(ratingCalls.filter((c) => c.action === 'routed').length, 1);
    assert.deepEqual(await openedUrls(page), [RESTAURANT.google_review_url]);
  } finally { await context.close(); }
});

test('the complaint box promises speed, not secrecy', async () => {
  // The old copy said "this goes straight to the manager — not online", which
  // was only keepable by withholding the link on the next screen. Saying it
  // now would be a promise the very next tap breaks.
  const { context, page } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 1 });
    await page.getByText(/What went wrong\?/i).waitFor({ timeout: 10000 });

    const sheet = await page.getByRole('dialog').innerText();
    assert.doesNotMatch(sheet, /not online|stays private|instead of a review|won't be posted/i,
      `the complaint screen must not promise the rating stays off the internet:\n${sheet}`);
  } finally { await context.close(); }
});

test('a restaurant with no review link set disables the button rather than lying', async () => {
  // The unpaid and the not-yet-configured case, which getPublicRestaurant
  // signals by nulling the URL. The guest must still be thanked — they are not
  // the party who failed to set it up.
  const { context, page, errors } = await phone({
    hostSession: RESTAURANT_SESSION,
    hostAllowed: false,
    restaurant: { ...RESTAURANT, google_review_url: null },
  });
  try {
    await toRating(page, { stars: 5 });
    const google = page.getByRole('button', { name: /Review us on Google/i });
    await google.waitFor({ timeout: 10000 });
    assert.equal(await google.isEnabled(), false, 'nowhere to send them, so the button says so');
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

// ── The failure paths, where a gate could hide by accident ─────────────────
//
// The screens above are the deliberate behaviour. These are the ones nobody
// designs: an outage must not strand a guest on the complaint screen, because
// a guest who is asked what went wrong and then never offered the link is
// exactly the thing this branch removed — whether that happened on purpose or
// because a write failed.

test('a rating that never saved still gets the guest to the link', async () => {
  // pickStars swallows this by design — "never block the guest on our
  // bookkeeping" — but it is also the call that mints ratingId, which the
  // alert and the routed stamp both need. Failing softly has to mean the guest
  // still moves, not that they quietly stop.
  const { context, page, errors } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT, failRating: true,
  });
  try {
    await toRating(page, { stars: 1 });
    await page.getByText(/What went wrong\?/i).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /^Skip$/ }).click();

    const google = page.getByRole('button', { name: /Review us on Google/i });
    await google.waitFor({ timeout: 10000 });
    assert.ok(await google.isEnabled(), 'an outage must not read as a withheld link');

    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('an alert that could not be delivered does not strand the guest either', async () => {
  // The operator's page is the paid half and this is the moment it fails. The
  // guest cannot be left holding a spinner over it: their rating is already
  // stored, and the send button is not theirs to retry.
  const { context, page, alertCalls } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT, failAlert: true,
  });
  try {
    await toRating(page, { stars: 2 });
    await page.locator('textarea').fill('Nobody came back to the table.');
    await page.getByRole('button', { name: /Send to the manager/i }).click();

    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 10000 });
    // Both attempts made and both failed, and the guest still reached the
    // review screen. The paid half breaking is not theirs to notice.
    assert.equal(alertCalls.length, 2, 'both attempts were made');
  } finally { await context.close(); }
});

test('the Google button cannot be double-tapped into two tabs', async () => {
  // goToGoogle is deliberately synchronous — awaiting before window.open loses
  // the user-gesture and Safari eats the popup — which also means nothing
  // awaits between the tap and the next tap being possible.
  const { context, page, ratingCalls } = await phone({
    hostSession: RESTAURANT_SESSION, hostAllowed: false, restaurant: RESTAURANT,
  });
  try {
    await toRating(page, { stars: 5 });
    const google = page.getByRole('button', { name: /Review us on Google/i });
    await google.waitFor({ timeout: 10000 });

    await google.dispatchEvent('click');
    await google.dispatchEvent('click').catch(() => {});

    await page.getByText(/Thank you/i).waitFor({ timeout: 10000 });
    assert.deepEqual(await openedUrls(page), [RESTAURANT.google_review_url],
      'a guest gets one tab, not one per tap');
    assert.equal(ratingCalls.filter((c) => c.action === 'routed').length, 1,
      'and the tap is counted once');
  } finally { await context.close(); }
});

// ── Demo provisioning ───────────────────────────────────────────────────────
//
// /new is the screen the product is sold from: a name typed at a table, a live
// page, and a QR the prospect scans off the operator's phone. Nothing below
// asserts business rules — those are worker/demo-restaurant.test.mjs — these
// are here because a screen that renders nothing is a React error, a bad
// import or a null dereference, and none of those show up in a node:test.

/** The project ref in scripts/build-for-tests.mjs, which decides the auth key. */
const AUTH_KEY = 'sb-uitest-auth-token';

const OPERATOR = {
  id: 'user_kai',
  email: 'kai@billtap.app',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
};

/**
 * A signed-in operator, on a phone, with the demo endpoints stubbed.
 *
 * The session is planted in localStorage under the key supabase-js derives from
 * the project URL — see storageKey() in src/lib/supabase.js — because that is
 * the only thing authPending() checks before deciding whether to fetch an auth
 * client at all. A far-future expiry so nothing tries to refresh mid-test.
 */
async function operatorPage(path, { demos = [], onCreate = null, createFails = null } = {}) {
  const context = await browser.newContext({
    viewport: PHONE, deviceScaleFactor: 2, userAgent: IPHONE_UA, isMobile: true, hasTouch: true,
  });
  const errors = [];
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  const createCalls = [];
  let made = 0;

  await page.route('**/auth/v1/**', async (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(OPERATOR),
  }));

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const send = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });

    if (url.includes('/fn/listMyDemoRestaurants')) return send({ demos });
    if (url.includes('/fn/createDemoRestaurant')) {
      const payload = route.request().postDataJSON();
      createCalls.push(payload);
      if (createFails) {
        return route.fulfill({
          status: createFails.status, contentType: 'application/json',
          body: JSON.stringify({ error: createFails.error }),
        });
      }
      made += 1;
      const slug = `hr-a7f3k${made}`;
      const demo = {
        slug,
        name: payload.name.trim(),
        url: `https://billtap.app/r/${slug}`,
        expires_at: Date.now() + 24 * 3600000,
      };
      demos.push(demo);
      if (onCreate) onCreate(payload);
      return send(demo);
    }
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });

  // The session has to exist before the app boots, or authPending() answers no
  // on the very load being tested and ProtectedRoute bounces to /login.
  await page.addInitScript(([key, user]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'stub-access-token',
      token_type: 'bearer',
      expires_in: 86400,
      expires_at: Math.floor(Date.now() / 1000) + 86400,
      refresh_token: 'stub-refresh-token',
      user,
    }));
  }, [AUTH_KEY, OPERATOR]);

  await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
  return { context, page, errors, createCalls, demos };
}

test('/new comes up for a signed-in operator rather than bouncing to login', async () => {
  const { context, page, errors } = await operatorPage('/new');
  try {
    await page.getByLabel(/Restaurant name/i).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Create demo page/i }).waitFor();
    assert.ok(!page.url().includes('/login'), `bounced to ${page.url()}`);
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('typing a name produces a page, a QR and a readable URL', async () => {
  // The whole screen, and the reason it exists. The QR is not decoration: the
  // prospect scans it off the operator's phone, which is what makes the next
  // thirty seconds his rather than a demonstration he is watching.
  const { context, page, createCalls, errors } = await operatorPage('/new');
  try {
    await page.getByLabel(/Restaurant name/i).fill('Herb and Rye');
    await page.getByRole('button', { name: /Create demo page/i }).click();

    await page.getByRole('heading', { name: 'Herb and Rye' }).waitFor({ timeout: 15000 });
    assert.deepEqual(createCalls, [{ name: 'Herb and Rye', service_style: 'table' }], 'the name and the room style, and nothing else');

    // A QR that renders as an empty <svg> would look right in a screenshot and
    // scan as nothing, so this asserts it has actual modules in it.
    const modules = await page.locator('svg').first().locator('path, rect').count();
    assert.ok(modules > 0, 'the QR rendered no modules — it would scan as nothing');

    await page.getByText('billtap.app/r/hr-a7f3k1').waitFor({ timeout: 10000 });
    await page.getByText(/left$/).first().waitFor({ timeout: 10000 });
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('the field is cleared and refocused, so the next stop is one tap away', async () => {
  const { context, page } = await operatorPage('/new');
  try {
    await page.getByLabel(/Restaurant name/i).fill('Herb and Rye');
    await page.getByRole('button', { name: /Create demo page/i }).click();
    await page.getByRole('heading', { name: 'Herb and Rye' }).waitFor({ timeout: 15000 });

    assert.equal(await page.getByLabel(/Restaurant name/i).inputValue(), '');
  } finally { await context.close(); }
});

test('demos from earlier stops are listed, so one can be re-opened', async () => {
  const earlier = [{
    slug: 'ab-99xyz2', name: 'Atomic Liquors',
    url: 'https://billtap.app/r/ab-99xyz2', expires_at: Date.now() + 5 * 3600000,
  }];
  const { context, page } = await operatorPage('/new', { demos: earlier });
  try {
    await page.getByRole('heading', { name: 'Atomic Liquors' }).waitFor({ timeout: 15000 });
    await page.getByText('billtap.app/r/ab-99xyz2').waitFor();
  } finally { await context.close(); }
});

test('a refusal from the server is shown rather than swallowed', async () => {
  // The message that matters is the 403: an operator whose address is not on
  // DEMO_OPERATOR_EMAILS needs to see why, not a button that does nothing.
  const { context, page } = await operatorPage('/new', {
    createFails: { status: 403, error: 'Not allowed' },
  });
  try {
    await page.getByLabel(/Restaurant name/i).fill('Herb and Rye');
    await page.getByRole('button', { name: /Create demo page/i }).click();
    await page.getByText('Not allowed').waitFor({ timeout: 15000 });
    assert.equal(await page.getByRole('heading', { name: 'Herb and Rye' }).count(), 0);
  } finally { await context.close(); }
});

test('the button cannot be double-tapped into two demo pages', async () => {
  // He is standing up, one-handed, in a hurry. Two taps must not be two live
  // pages in a stranger's name.
  const { context, page, createCalls } = await operatorPage('/new');
  try {
    await page.getByLabel(/Restaurant name/i).fill('Herb and Rye');
    const button = page.getByRole('button', { name: /Create demo page/i });
    await button.dispatchEvent('click');
    await button.dispatchEvent('click').catch(() => {});
    await page.getByRole('heading', { name: 'Herb and Rye' }).waitFor({ timeout: 15000 });
    assert.equal(createCalls.length, 1, `${createCalls.length} pages published from one intent`);
  } finally { await context.close(); }
});

// ── The table page a demo QR lands on ───────────────────────────────────────

test('a demo table page tells crawlers to stay away', async () => {
  // A search result for a real business's name pointing at billtap.app is the
  // claim the unguessable slug exists to avoid making, and it would outlive the
  // row by however long the index takes to catch up.
  const { context, page } = await phone({
    restaurant: { id: 'r_demo', name: 'Herb and Rye', slug: 'hr-a7f3kq', google_review_url: null, rating_threshold: 3, demo: true },
  });
  try {
    await page.goto(`${base}/r/hr-a7f3kq`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Herb and Rye' }).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content?.includes('noindex'), null, { timeout: 10000 });
  } finally { await context.close(); }
});

test('a Spanish phone at a table reads Spanish, stars and all', async () => {
  // The table pages and the rating sheet were never wrapped for translation:
  // a guest who scanned the code on a Spanish phone read "You're at", "Start
  // the split" and five stars named "1 star"…"5 stars" (found 1 Dec 2026).
  const { context, page } = await phone({
    restaurant: { id: 'r_es', name: 'Mariposa', slug: 'mariposa', google_review_url: 'https://g.page/r/x/review', rating_threshold: 3, demo: false },
  });
  try {
    await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('billtap-lang', 'es'));
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Mariposa' }).waitFor({ timeout: 15000 });
    await page.getByText('Estás en', { exact: true }).waitFor();
    await page.getByRole('button', { name: /Empezar a dividir/ }).waitFor();
    assert.equal(await page.getByText("You're at", { exact: true }).count(), 0);
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '1 estrella', exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '2 estrellas', exact: true }).click();
    await page.getByRole('heading', { name: '¿Qué salió mal?' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Servicio lento' }).waitFor();
  } finally { await context.close(); }
});

test("a real restaurant's table page stays indexable", async () => {
  // Theirs, and there is no reason to hide it.
  const { context, page } = await phone({
    restaurant: { id: 'r_real', name: 'Mariposa', slug: 'mariposa', google_review_url: null, rating_threshold: 3, demo: false },
  });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Mariposa' }).waitFor({ timeout: 15000 });
    const robots = await page.locator('meta[name="robots"]').count();
    assert.ok(
      robots === 0 || !(await page.locator('meta[name="robots"]').first().getAttribute('content')).includes('noindex'),
      "a paying restaurant's own table page must not be deindexed",
    );
  } finally { await context.close(); }
});

// ── The room that never presents a check ────────────────────────────────────
//
// A counter-service place takes the money before the food, so "I've paid" —
// the event the rating flow has always hung off — happens there before the
// first bite. The trigger moves to the guest's own scan of a code on the cup,
// the bag or the number tent, and it has to land on the question rather than
// on a button that photographs a bill. See migration 0026.

/** Mariposa, with the same review link, taking the money at a counter. */
const COUNTER = { ...RESTAURANT, service_style: 'counter' };

test('the rating link opens on the stars, not on a bill', async () => {
  const { context, page } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Mariposa' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '5 stars' }).waitFor({ timeout: 10000 });

    // Not a button, and not the first thing. Somebody holding a coffee has no
    // check to split, and leading with one tells them the code was not for them.
    assert.equal(await page.getByRole('button', { name: 'Start the split' }).count(), 0);
  } finally { await context.close(); }
});

test('one tap records the rating, with no bill invented for a visit that had none', async () => {
  const { context, page, created, ratingCalls } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });

    // The Google handoff, which means the star was submitted and the guest was
    // not asked a second time on the way.
    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 15000 });

    assert.equal(created.length, 1, 'one session, opened by the tap');
    assert.equal(created[0].kind, 'rating_only');
    assert.equal(created[0].total_amount, 0, 'a counter visit carries no check to invent');
    assert.equal(created[0].restaurant_slug, 'mariposa');

    const rated = ratingCalls.filter((c) => c.action === 'rate');
    assert.equal(rated.length, 1, 'submitted once, not once per render');
    assert.equal(rated[0].stars, 5, 'and it is the star the guest actually tapped');
  } finally { await context.close(); }
});

test('an unhappy guest at a counter pages the manager, with nobody to tell in the room', async () => {
  // The half worth more here than at a table. A dining room has a server who
  // comes back to ask how everything is; a counter has nobody, so this is the
  // only way the operator hears it before it is public.
  const { context, page, alertCalls } = await phone({ restaurant: COUNTER });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '2 stars' }).click({ timeout: 15000 });

    await page.getByRole('heading', { name: /What went wrong/i }).waitFor({ timeout: 15000 });

    // And the link is still theirs — the gate stayed gone. Skipping the
    // question lands on the same handoff every guest gets.
    await page.getByRole('button', { name: 'Skip' }).click();
    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 10000 });

    // Asserted here rather than at the heading, because the page is fired and
    // not awaited on purpose — the guest's next screen must never wait on an
    // email. It went out on the tap, before this guest typed or skipped
    // anything, which is the guest this product exists to catch.
    assert.ok(alertCalls.length >= 1, 'the manager was paged without the guest saying a word');
    assert.equal(alertCalls[0].rating_id, 'rat_test_1', 'named the rating, not the restaurant');
  } finally { await context.close(); }
});

test('a counter restaurant gets the rating screen from a plain scan too', async () => {
  // They have no table tent to reprint and no check to present. A bare scan of
  // their link opening on "Start the split" is the product telling their guests
  // it is for somebody else.
  const { context, page } = await phone({ restaurant: COUNTER });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByRole('button', { name: 'Start the split' }).count(), 0);
  } finally { await context.close(); }
});

test('a table-service tent still opens on the split it was printed for', async () => {
  // The conservative direction, and the one every card already on a table
  // depends on: no style set, or 'table', means nothing about that page moves.
  const { context, page } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Start the split' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Rate your visit' }).waitFor({ timeout: 10000 });
    // The star row belongs to the rating screen, not to this one.
    assert.equal(await page.getByRole('button', { name: '5 stars' }).count(), 0);
  } finally { await context.close(); }
});

test('the star tap is not held behind a second fetch of a restaurant already on screen', async () => {
  // The page loaded this record a moment ago. RatingCapture fetching it again
  // put a full round trip between the tap and the write, because the write
  // waits for the record before it decides whether to page anyone.
  const { context, page, publicRestaurantCalls, ratingCalls } = await phone({ restaurant: COUNTER });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /Review us on Google/i }).waitFor({ timeout: 15000 });

    assert.equal(publicRestaurantCalls.length, 1, 'one read of the restaurant for the whole visit');
    assert.equal(ratingCalls.filter((c) => c.action === 'rate').length, 1);
  } finally { await context.close(); }
});

test('closing the rating does not offer the same guest the question again', async () => {
  // A second tap on a fresh star row was a second session, a second rating
  // and a second page to the manager about one person.
  const { context, page, created, ratingCalls } = await phone({ restaurant: COUNTER });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /Maybe later/i }).click({ timeout: 15000 });

    await page.getByText(/Thanks — Mariposa got it/).waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: '5 stars' }).count(), 0, 'no fresh star row to tap twice');
    assert.equal(created.length, 1);
    assert.equal(ratingCalls.filter((c) => c.action === 'rate').length, 1);
  } finally { await context.close(); }
});

test('the door demo can still run twice on one phone, on purpose', async () => {
  // Kai hands the same phone to the next prospect. A duplicate has to be a
  // choice somebody makes, not something the page makes impossible.
  const { context, page, created } = await phone({ restaurant: COUNTER });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /Maybe later/i }).click({ timeout: 15000 });
    await page.getByRole('button', { name: 'Rate another visit' }).click({ timeout: 10000 });
    await page.getByRole('button', { name: '2 stars' }).click({ timeout: 10000 });
    await page.getByRole('heading', { name: /What went wrong/i }).waitFor({ timeout: 15000 });
    assert.equal(created.length, 2, 'the second rating was chosen, and it went through');
  } finally { await context.close(); }
});

test('a table guest who rated is thanked instead of shown the button again', async () => {
  const { context, page, created } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Rate your visit' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /Maybe later/i }).click({ timeout: 15000 });
    await page.getByText(/your 5-star rating is in/).waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Rate your visit' }).count(), 0);
    assert.equal(created.length, 1);
  } finally { await context.close(); }
});

test('a guest who closes the sheet without rating still has the button', async () => {
  // Thanks is for a rating the server confirmed. Skipping is not a rating.
  const { context, page, ratingCalls } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Rate your visit' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: 'Skip' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: 'Rate your visit' }).waitFor({ timeout: 10000 });
    assert.equal(ratingCalls.length, 0);
  } finally { await context.close(); }
});

test('a rating the server refused is not thanked as recorded', async () => {
  const { context, page } = await phone({ restaurant: COUNTER, failRating: true });
  try {
    await page.goto(`${base}/r/mariposa/rate`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '5 stars' }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /Maybe later/i }).click({ timeout: 15000 });
    await page.getByRole('button', { name: '5 stars' }).waitFor({ timeout: 10000 });
    assert.equal(await page.getByText(/got it/).count(), 0);
  } finally { await context.close(); }
});

// ── Waving away the restaurant question ─────────────────────────────────────

test('dismissing "is this <restaurant>?" does not strand the split', async () => {
  /**
   * The ✕ used to be implemented as setTitle("") — it hid the prompt, which
   * renders only while there is a title, and broke the split doing it: `title`
   * is also the name of the bill and createSession refuses without one. A diner
   * who tapped it was left holding a fully parsed receipt and a button that
   * answered "title is required" every time they pressed it, with no way back
   * except starting the whole scan again.
   *
   * Found by walking the guest path against production with a real photograph,
   * which is the only way it could be found: every test here had answered the
   * question rather than waved it away.
   */
  const { context, page, created } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: 'Not a restaurant' }).click();

    // The question is gone...
    await page.waitForFunction(() => !/Is this /.test(document.body.innerText), null, { timeout: 5000 });
    // ...and the bill still has its name.
    await page.getByRole('button', { name: /Show the QR code/i }).click();
    await page.waitForFunction(() => !/title is required/i.test(document.body.innerText), null, { timeout: 10000 });

    assert.equal(created.length, 1, 'the split was created');
    assert.equal(created[0].title, 'Olive Garden', 'and it kept the name off the receipt');
  } finally { await context.close(); }
});

test('a second receipt asks the question again', async () => {
  // Waving it away once must not suppress it for the rest of the visit — the
  // next photograph may be from a different restaurant entirely.
  const { context, page } = await phone();
  try {
    await toReview(page);
    await page.getByRole('button', { name: 'Not a restaurant' }).click();
    await page.waitForFunction(() => !/Is this /.test(document.body.innerText), null, { timeout: 5000 });

    await toReview(page);
    await page.waitForFunction(() => /Is this /.test(document.body.innerText), null, { timeout: 15000 });
  } finally { await context.close(); }
});

// ── The guest sees the bill before being asked who they are ─────────────────

test('a guest lands on the items, not on a name wall', async () => {
  /**
   * The gate used to open the moment the page loaded: somebody scanned a QR
   * expecting to see the check and got "What's your name?" on an otherwise
   * empty screen, before they knew what they were joining or what they owed.
   * A cold ask at the one moment they had least reason to answer it.
   */
  const { context, page } = await phone({ hostSession: OPEN_SESSION });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Chicken Alfredo/i).waitFor({ timeout: 15000 });
    assert.equal(await page.getByRole('heading', { name: /What's your name/i }).count(), 0,
      'the bill is visible first');
  } finally { await context.close(); }
});

// ── Coming back from Venmo ─────────────────────────────────────────────────
//
// Tapping "Pay" hands the diner to Venmo and used to record nothing. They came
// back to the same "Pay $X" button, which reopened Venmo with the same amount,
// and there was no way to say the money had gone.

/** Bob on the split, with the install prompt out of the way of the pay bar. */
async function openAsBob(page) {
  await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
  for (const dismiss of await page.getByRole('button', { name: /Dismiss/i }).all()) {
    await dismiss.click({ timeout: 5000 }).catch(() => {});
  }
}

async function asBob(page) {
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('billtap_participant_id', 'p_1700000000001_bbb');
    localStorage.setItem('billtap_participant_name', 'Bob');
  });
}

/**
 * Bob coming back from Venmo, with the record the Pay button writes already
 * in place (src/lib/paymentHandoff.js). Seeded rather than produced by a real
 * tap: headless Chromium never completes a venmo:// hand-off and drops every
 * later input event on the page, which a phone does not.
 */
async function backFromVenmo(page, amount = 44.29) {
  await asBob(page);
  await page.evaluate((amt) => sessionStorage.setItem(
    'billtap-handoff-sess_test_1-p_1700000000001_bbb',
    JSON.stringify({ method: 'venmo', amount: amt, at: Date.now() }),
  ), amount);
  await openAsBob(page);
  await page.getByTestId('payment-followup').waitFor({ timeout: 15000 });
}

const VENMO_SESSION = { ...HOST_SESSION, host_payment_info: { method: 'venmo', handle: '@kai' } };

test('tapping Pay hands off to Venmo and asks how it went, instead of offering Pay again', async () => {
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.evaluate(() => { window.open = () => null; });
    await page.getByRole('button', { name: /^Pay \$.* via venmo/i }).click();
    await page.getByTestId('payment-followup').waitFor({ timeout: 8000 });
    assert.match(await page.getByTestId('payment-followup').innerText(), /Did your Venmo payment go through\?/);
    assert.equal(await page.getByRole('button', { name: /^Pay \$/ }).count(), 0, 'no blind second payment');
    const stored = await page.evaluate(() => sessionStorage.getItem('billtap-handoff-sess_test_1-p_1700000000001_bbb'));
    assert.equal(JSON.parse(stored).amount, 44.29, 'the amount Venmo was opened for is remembered');
  } finally { await context.close(); }
});

test('back from Venmo, "Yes, I sent it" tells the host to check', async () => {
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await backFromVenmo(page);
    await page.getByRole('button', { name: /Yes, I sent \$44\.29/ }).click();
    await page.getByText(/Sent — waiting for host/).waitFor({ timeout: 8000 });
    assert.equal(await page.getByTestId('payment-followup').count(), 0);
  } finally { await context.close(); }
});

test('a diner who has paid can keep tracking with the table, naming who paid the restaurant', async () => {
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await backFromVenmo(page);
    await page.getByRole('button', { name: /Yes, I sent \$44\.29/ }).click();
    await page.getByRole('button', { name: /Keep tracking with this table/ }).click();
    await page.getByLabel('Who paid the restaurant?').waitFor({ timeout: 8000 });
    assert.equal(await page.getByLabel('Who paid the restaurant?').inputValue(), '', 'a diner is never assumed to be the payer');
    await page.getByRole('button', { name: 'Add this bill' }).click();
    await page.getByText('Add the name of whoever paid the restaurant.').waitFor();
  } finally { await context.close(); }
});

test('back from Venmo, "No, I didn\'t pay" puts the Pay button back', async () => {
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await backFromVenmo(page);
    await page.getByRole('button', { name: /No, I didn.t pay/ }).click();
    await page.getByRole('button', { name: /^Pay \$.* via venmo/i }).waitFor({ timeout: 5000 });
  } finally { await context.close(); }
});

test('the question survives the tab being reloaded while Venmo was open', async () => {
  // A phone short of memory discards the browser tab behind the payment app.
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await backFromVenmo(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('payment-followup').waitFor({ timeout: 15000 });
  } finally { await context.close(); }
});

test('a share that changed since Venmo was opened is pointed out', async () => {
  const { context, page } = await phone({ hostSession: VENMO_SESSION });
  try {
    await backFromVenmo(page, 30);
    assert.match(
      await page.getByTestId('payment-followup').innerText(),
      /Your share is now \$44\.29\. You opened Venmo for \$30\.00\./,
    );
  } finally { await context.close(); }
});

// ── Cash App and Zelle ─────────────────────────────────────────────────────
//
// Venmo is handed the memo in its link. Cash App's link fills in the amount
// but not "For", and Zelle has no link at all, so both show the memo first.
// See shared/payment-apps.js.

const CASHAPP_SESSION = { ...HOST_SESSION, host_payment_info: { method: 'cashapp', handle: '$KaiStats' } };
const ZELLE_SESSION = { ...HOST_SESSION, host_payment_info: { method: 'zelle', handle: 'kai@example.com' } };

test('Cash App shows the memo, then opens on the cashtag with the amount, then asks how it went', async () => {
  const { context, page } = await phone({ hostSession: CASHAPP_SESSION });
  const opened = [];
  await context.route('https://cash.app/**', (route) => {
    opened.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Cash App</p>' });
  });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /^Pay \$.* via Cash App/i }).click();
    const sheet = page.getByTestId('pay-sheet');
    await sheet.waitFor({ timeout: 8000 });
    const text = await sheet.innerText();
    assert.match(text, /Send via Cash App/);
    assert.match(text, /\$KaiStats/);
    assert.match(text, /\$44\.29/);
    assert.match(text, /BillTap · Bob · Olive Garden/, 'the memo the host matches payments by');

    await page.getByRole('button', { name: /Copy memo & open Cash App/ }).click();
    await page.waitForURL(/cash\.app/, { timeout: 8000 });
    assert.equal(opened[0], 'https://cash.app/$KaiStats/44.29', 'the amount travels with the link');

    await page.goBack({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('payment-followup').waitFor({ timeout: 15000 });
    assert.match(await page.getByTestId('payment-followup').innerText(), /Did your Cash App payment go through\?/);
  } finally { await context.close(); }
});

test('Zelle shows who to send it to, the amount and the memo, and takes "I\'ve sent it"', async () => {
  const { context, page } = await phone({ hostSession: ZELLE_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /^Pay \$.* via Zelle/i }).click();
    const sheet = page.getByTestId('pay-sheet');
    await sheet.waitFor({ timeout: 8000 });
    const text = await sheet.innerText();
    assert.match(text, /Send via Zelle/);
    assert.match(text, /kai@example\.com/);
    assert.match(text, /\$44\.29/);
    assert.match(text, /BillTap · Bob · Olive Garden/);
    assert.equal(await sheet.getByRole('button', { name: 'Copy kai@example.com' }).count(), 1);

    await sheet.getByRole('button', { name: /I.ve Sent Payment/ }).click();
    await page.getByText(/Sent — waiting for host/).waitFor({ timeout: 8000 });
  } finally { await context.close(); }
});

test('the host is asked for the handle each app needs, and a wrong one is caught before saving', async () => {
  const { context, page, settingsCalls } = await phone({ hostSession: HOST_SESSION });
  try {
    await toHostScreen(page);
    await page.getByRole('button', { name: /Claim My Items|View Progress/i }).click();

    // A handle with no app picked used to close the sheet as if it had saved.
    await page.getByPlaceholder('e.g. @yourname').fill('KaiStats');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('alert').getByText(/Pick Venmo, Cash App, Zelle or PayPal/).waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'Cash App', exact: true }).click();
    await page.getByPlaceholder('e.g. $yourname').fill('kai@example.com');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('alert').getByText(/Cash App needs your \$Cashtag/).waitFor({ timeout: 5000 });
    assert.equal(settingsCalls.filter((c) => c.host_payment_info).length, 0, 'nothing wrong is sent');

    await page.getByRole('button', { name: 'Zelle', exact: true }).click();
    await page.getByPlaceholder('e.g. (555) 123-4567').fill('kai@example.com');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForTimeout(600);
    const call = settingsCalls.find((c) => c.host_payment_info);
    assert.deepEqual(call?.host_payment_info, { method: 'zelle', handle: 'kai@example.com' });
  } finally { await context.close(); }
});

test('a diner whose phone is in Spanish joins in Spanish, and the join is still counted', async () => {
  const even = {
    ...OPEN_SESSION,
    split_mode: 'even',
    participants: [{ participant_id: 'p_host', name: 'Alice', amount_owed: 61.4, payment_status: 'unpaid' }],
  };
  const { context, page, funnelCalls } = await phone({ hostSession: even });
  await context.addInitScript(() => { try { if (!localStorage.getItem('billtap-lang')) localStorage.setItem('billtap-lang', 'es'); } catch { /* ignore */ } });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: '¿Cómo te llamas?' }).waitFor({ timeout: 15000 });
    await page.getByPlaceholder('Basta con tu nombre').fill('Lucía');
    await page.getByRole('button', { name: /Unirme a la división/ }).click();
    const deadline = Date.now() + 10000;
    while (!funnelCalls.some((c) => c.step === 'join_ok') && Date.now() < deadline) await page.waitForTimeout(50);
    assert.deepEqual(funnelCalls.map((c) => c.step), ['guest_opened', 'join_asked', 'join_sent', 'join_ok']);
    await page.getByText('Dividido en partes iguales entre los invitados').waitFor();
    const text = await page.evaluate(() => document.body.innerText);
    for (const english of ["What's your name", 'Join the Split', 'Split equally among guests', 'Your share', "I've Sent Payment"]) {
      assert.ok(!text.includes(english), `English on the guest screen: ${english}`);
    }
    // The switch for a guest is one small link to the other language.
    await page.getByRole('button', { name: 'English' }).waitFor();
  } finally { await context.close(); }
});

test('an even split still asks, because there is nothing to tap', async () => {
  /**
   * The regression that moving the gate introduced, and the reason it is worth
   * a browser test rather than a reading of the code.
   *
   * The replacement trigger lives in toggleClaim, and toggleClaim is only
   * reachable from the item list — which renders on itemized bills only. On an
   * even split a first-time guest was therefore never asked, never joined, and
   * never appeared in participants: they were shown the *whole* bill as their
   * share instead of their fraction of it, the host's screen never showed them
   * arriving, and "I've Sent Payment" answered 404 for as long as they kept
   * pressing it.
   */
  const even = {
    ...OPEN_SESSION,
    split_mode: 'even',
    participants: [{ participant_id: 'p_host', name: 'Alice', amount_owed: 61.4, payment_status: 'unpaid' }],
  };
  const { context, page, funnelCalls } = await phone({ hostSession: even });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: /What's your name/i }).waitFor({ timeout: 15000 });

    // And every step of getting in is counted, in order, with nothing but the
    // step name and the diner's id for the rate limiter (shared/funnel.js).
    await page.getByPlaceholder('First name is fine').fill('Dana');
    await page.getByRole('button', { name: /Join the Split/ }).click();
    const deadline = Date.now() + 10000;
    while (!funnelCalls.some((c) => c.step === 'join_ok') && Date.now() < deadline) await page.waitForTimeout(50);
    assert.deepEqual(funnelCalls.map((c) => c.step), ['guest_opened', 'join_asked', 'join_sent', 'join_ok']);
    for (const c of funnelCalls) assert.deepEqual(Object.keys(c).sort(), ['participant_id', 'step']);
  } finally { await context.close(); }
});

test('an even split lets somebody look at the bill without joining it', async () => {
  // The gate is a full-screen opaque panel. Without a way off it, a guest who
  // opened the split only to see what it came to is trapped on a text field.
  const even = {
    ...OPEN_SESSION,
    split_mode: 'even',
    participants: [{ participant_id: 'p_host', name: 'Alice', amount_owed: 61.4, payment_status: 'unpaid' }],
  };
  const { context, page } = await phone({ hostSession: even });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: /What's your name/i }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Just looking at the bill/i }).click();
    await page.getByText(/Even Split/i).waitFor({ timeout: 8000 });
    // And it stays gone — the effect that opened it must not immediately re-fire.
    await page.waitForTimeout(1200);
    assert.equal(await page.getByRole('heading', { name: /What's your name/i }).count(), 0);
  } finally { await context.close(); }
});

test('an itemized bill is still shown before the name is asked', async () => {
  // The other half of the same rule: the improvement must survive the fix.
  const { context, page } = await phone({ hostSession: OPEN_SESSION });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Chicken Alfredo/i).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1200);
    assert.equal(await page.getByRole('heading', { name: /What's your name/i }).count(), 0);
  } finally { await context.close(); }
});

test('claiming asks the name, then finishes the tap that asked', async () => {
  // Answering must not be a detour: the item they reached for is remembered and
  // claimed for them, so they land back on exactly the thing they tapped.
  const { context, page } = await phone({ hostSession: OPEN_SESSION });
  try {
    await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Chicken Alfredo/i).waitFor({ timeout: 15000 });

    await page.getByText(/Chicken Alfredo/i).first().click();
    await page.getByRole('heading', { name: /What's your name/i }).waitFor({ timeout: 8000 });

    await page.getByPlaceholder(/First name is fine/i).fill('Priya');
    await page.getByRole('button', { name: /Join the Split/i }).click();

    // The gate closes and the tap completes.
    await page.waitForFunction(
      () => !/What's your name/.test(document.body.innerText),
      null, { timeout: 10000 },
    );
    await page.waitForFunction(
      () => /1\/\d+ claimed|👤 You/.test(document.body.innerText),
      null, { timeout: 12000 },
    );
  } finally { await context.close(); }
});

// ── The host is asked where the money goes ─────────────────────────────────

test('the host screen says guests cannot pay them yet', async () => {
  /**
   * The payment handle was only ever requested behind "Claim My Items". A host
   * who did the obvious thing — show the QR, let the table scan — never saw it,
   * so guests tapped "Pay" and were told to ask the host, and the split marked
   * them settled anyway. The one thing the product exists to finish was the one
   * thing it did not.
   */
  const { context, page } = await phone({ hostSession: { ...OPEN_SESSION, host_payment_info: null } });
  try {
    await page.goto(`${base}/session-host?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Guests can't pay you yet/i).waitFor({ timeout: 15000 });
    await page.getByText(/Venmo, Cash App, Zelle or PayPal/i).waitFor({ timeout: 5000 });
  } finally { await context.close(); }
});

test('a host who already set a handle is not nagged', async () => {
  const paid = { ...OPEN_SESSION, host_payment_info: { method: 'venmo', handle: '@kai' } };
  const { context, page } = await phone({ hostSession: paid });
  try {
    await page.goto(`${base}/session-host?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Have everyone at the table scan this/i).waitFor({ timeout: 15000 });
    assert.equal(await page.getByText(/Guests can't pay you yet/i).count(), 0);
  } finally { await context.close(); }
});

// ── Guest-flow review, 20 Nov 2026 ──────────────────────────────────────────
//
// Found by walking the guest path at phone width with an accessibility
// checker. Each test pins one defect that was on the live split screen.

/** Bob's split with a three-of item on it, nothing of his claimed yet. */
const QTY_SESSION = {
  ...OPEN_SESSION,
  items: [
    { id: 'i1', name: 'Chicken Alfredo', price: 19.95, quantity: 1, claimed_by: [] },
    { id: 'i3', name: 'Iced Tea', price: 3.25, quantity: 3, claimed_by: [] },
  ],
  participants: [
    { participant_id: 'p_1700000000001_bbb', name: 'Bob', amount_owed: 0, payment_status: 'unpaid' },
  ],
};

test('Expand is beside the claim button, not a button inside it', async () => {
  // A <button> inside a <button> is invalid HTML, and VoiceOver and TalkBack
  // each handle it differently: one reads both as one control, the other
  // cannot reach the inner one at all.
  const { context, page, errors, joinCalls } = await phone({ hostSession: QTY_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    const expand = page.getByRole('button', { name: /Expand Iced Tea into 3 individual items/ });
    await expand.waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => document.querySelectorAll('button button').length), 0);

    // Still sitting on the card it belongs to, where it always was.
    const card = await page.getByRole('button', { name: /^Claim Iced Tea/ }).boundingBox();
    const box = await expand.boundingBox();
    assert.ok(box.x > card.x + card.width / 2 && box.x + box.width <= card.x + card.width, 'right half of the card');
    assert.ok(box.y > card.y && box.y + box.height <= card.y + card.height, 'inside the card vertically');
    // Below the price, not over it — the first version of this fix laid the
    // 48px button over a 24px gap and covered the amount.
    const price = await page.getByText('$9.75', { exact: true }).boundingBox();
    assert.ok(box.y >= price.y + price.height - 1, `Expand at ${box.y} overlaps the price ending at ${price.y + price.height}`);

    // And it expands without claiming the item on the way.
    await expand.click();
    await page.getByRole('button', { name: /^Claim Iced Tea/ }).nth(2).waitFor({ timeout: 8000 });
    const sent = joinCalls.at(-1);
    assert.equal(sent.items.filter((i) => i.name === 'Iced Tea').length, 3);
    assert.ok(sent.items.every((i) => (i.claimed_by || []).length === 0), 'expanding is not claiming');
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('a screen reader hears what each dish costs', async () => {
  // aria-label replaces the row's visible text, and it used to stop at the name.
  const { context, page } = await phone({ hostSession: QTY_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: 'Claim Chicken Alfredo, $19.95' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Claim Iced Tea, $9.75' }).waitFor({ timeout: 5000 });
  } finally { await context.close(); }
});

test('with nothing claimed, Pay $0.00 looks as disabled as it is', async () => {
  // It was disabled but kept full gold, so it read as broken when tapped.
  const { context, page } = await phone({ hostSession: QTY_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    const pay = page.getByRole('button', { name: 'Pay $0.00' });
    await pay.waitFor({ timeout: 15000 });
    assert.ok(await pay.isDisabled());
    assert.ok(Number(await pay.evaluate((el) => getComputedStyle(el).opacity)) <= 0.5);

    await page.getByRole('button', { name: /^Claim Chicken Alfredo/ }).click();
    const live = page.getByRole('button', { name: /^Pay \$[1-9]/ });
    await live.waitFor({ timeout: 8000 });
    // Polled: the button fades in over the `transition` it already had.
    await live.evaluate((el) => new Promise((ok, fail) => {
      const until = Date.now() + 3000;
      (function check() {
        if (getComputedStyle(el).opacity === '1') return ok();
        if (Date.now() > until) return fail(new Error(`opacity ${getComputedStyle(el).opacity}`));
        requestAnimationFrame(check);
      })();
    }));
  } finally { await context.close(); }
});

test('a guest is not shown an Add Item button that does nothing', async () => {
  // Its onClick was a TODO. Opened without a QR token, which is how the table
  // page's "Join a split already started" arrives, the split showed it.
  const { context, page } = await phone({ hostSession: QTY_SESSION });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /^Claim Chicken Alfredo/ }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByText('+ Add Item').count(), 0);
  } finally { await context.close(); }
});

test('a guest who starts the split from a table code does not get the app tabs', async () => {
  // The app's tabs (Home, Bills, Settle up, Profile) are somebody else's
  // app to a diner who scanned a table tent. Someone opening the scanner from
  // the app keeps them.
  const { context, page } = await phone({ restaurant: RESTAURANT });
  try {
    await page.goto(`${base}/r/mariposa`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Start the split/i }).click({ timeout: 15000 });
    await page.waitForURL(/\/new-receipt\?from=table/, { timeout: 10000 });
    await page.getByText('Tap to take a photo').waitFor({ timeout: 10000 });
    assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).count(), 0, 'the tab bar is hidden');

    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Bills', exact: true }).waitFor({ timeout: 10000 });
  } finally { await context.close(); }
});

// ── BillTap 2.0 phase 4: the diner app ───────────────────────────────────────

/** Opens the claim screen as Bob on whatever session the phone was given. */
async function claimAsBob(page) {
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('billtap_participant_id', 'p_1700000000001_bbb');
    localStorage.setItem('billtap_participant_name', 'Bob');
  });
  await page.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
  for (const dismiss of await page.getByRole('button', { name: /Dismiss/i }).all()) {
    await dismiss.click({ timeout: 5000 }).catch(() => {});
  }
}

test('the tabs read Home, Bills, Scan, Settle up, Profile; Bills holds past bills and spending', async () => {
  const { context, page, errors } = await phone();
  try {
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    for (const name of ['Home', 'Bills', 'Scan', 'Settle up', 'Profile']) await nav.getByRole('button', { name, exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await nav.getByRole('button', { name: 'Bills', exact: true }).getAttribute('aria-current'), 'page');
    const halves = page.getByRole('navigation', { name: 'Bills', exact: true });
    assert.equal(await halves.getByRole('button', { name: 'Past bills' }).getAttribute('aria-current'), 'page');

    const depth = await page.evaluate(() => history.length);
    await halves.getByRole('button', { name: 'Spending' }).click();
    await page.waitForURL(/\/spending$/);
    await page.getByRole('heading', { name: 'Spending', exact: true }).waitFor();
    assert.equal(await nav.getByRole('button', { name: 'Bills', exact: true }).getAttribute('aria-current'), 'page', 'Spending is still the Bills tab');
    assert.equal(await page.evaluate(() => history.length), depth, 'switching halves replaces, so Back leaves Bills');

    await page.goto(`${base}/people`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Settle up', exact: true }).waitFor();
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('the Review step shows the photo, and marks the one line that explains a gap', async () => {
  // Iced Tea (3 × 3.25 = 9.75) read when it is not on the receipt: the lines
  // add up to 9.75 more than the 51.65 printed.
  const { context, page } = await phone({ scan: { ...SCAN, total: 51.65 } });
  try {
    await toReview(page);
    const photo = page.getByRole('button', { name: 'See the whole receipt photo' });
    await photo.waitFor();
    // A bill that disagrees opens for editing: the price box of the line is
    // marked, and the note under the list names it.
    assert.match(await page.locator('#suspect-note').innerText(), /^Iced Tea: Check this line/);
    assert.equal(await page.getByLabel('Item 4 price').getAttribute('aria-describedby'), 'suspect-note');
    await page.getByRole('button', { name: /Looks good, I'm done/ }).click();
    const flagged = page.locator('[data-suspect]');
    await flagged.waitFor();
    assert.equal(await flagged.count(), 1);
    assert.match(await flagged.innerText(), /Iced Tea[\s\S]*Check this line/);

    await photo.click();
    await page.getByRole('dialog', { name: 'Receipt photo' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Receipt photo' }).waitFor({ state: 'detached' });

    // Fix it and the mark goes with the warning.
    await page.getByRole('button', { name: /Change something/ }).click();
    await page.getByRole('button', { name: 'Remove Iced Tea' }).click();
    await page.getByRole('button', { name: /Looks good, I'm done/ }).click();
    assert.equal(await page.locator('[data-suspect]').count(), 0);
  } finally { await context.close(); }
});

test('a quantity read too high is named as the quantity, and a short bill names nothing', async () => {
  const { context, page } = await phone({ scan: { ...SCAN, total: 56.9 } });
  try {
    await toReview(page);
    assert.match(await page.locator('#suspect-note').innerText(), /^Breadsticks: Check the quantity/);
  } finally { await context.close(); }
  const short = await phone({ scan: { ...SCAN, total: 70 } });
  try {
    await toReview(short.page);
    await short.page.getByTestId('receipt-check').waitFor();
    assert.equal(await short.page.locator('#suspect-note, [data-suspect]').count(), 0);
  } finally { await short.context.close(); }
});

test('what a guest owes shows items, tax and tip on their own lines', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await claimAsBob(page);
    const lines = page.getByTestId('share-lines');
    await lines.waitFor({ timeout: 15000 });
    const text = (await lines.innerText()).replace(/\s+/g, ' ');
    assert.match(text, /Items \$41\.45 Tax \$2\.84 Tip \$0\.00/);
  } finally { await context.close(); }
});

test('Finish: sent, then confirmed, then short after claiming more', async () => {
  const bob = (over) => ({
    ...HOST_SESSION,
    host_payment_info: { method: 'venmo', handle: '@kai' },
    participants: HOST_SESSION.participants.map((p) => (p.name === 'Bob' ? { ...p, ...over } : p)),
  });
  const cases = [
    [{ payment_status: 'pending_verification' }, /Sent \$44\.29 to @kai on Venmo[\s\S]*@kai confirms it when the money arrives\./, false],
    [{ payment_status: 'paid', paid_amount: 44.29 }, /Paid\. You're all done[\s\S]*@kai confirmed your \$44\.29\./, true],
    [{ payment_status: 'paid', paid_amount: 40 }, /\$4\.29 still to send[\s\S]*You paid \$40\.00\. Your share is now \$44\.29\./, false],
  ];
  for (const [over, expected, keepLink] of cases) {
    const { context, page } = await phone({ hostSession: bob(over) });
    try {
      await claimAsBob(page);
      const finish = page.getByTestId('finish');
      await finish.waitFor({ timeout: 15000 });
      assert.match(await finish.innerText(), expected);
      assert.equal(await finish.getByRole('link', { name: 'Keep this bill in your History' }).count(), keepLink ? 1 : 0);
      assert.equal(await page.getByText('You owe', { exact: true }).count(), 0, 'nothing is owed on the Finish card');
    } finally { await context.close(); }
  }
});

test('the host can nudge everyone who has not paid, with the link back to the bill', async () => {
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.evaluate(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; });
    // Alice has said she sent it (the host's move is to confirm); Bob has not.
    await page.getByTestId('nudge').click();
    const [shared] = await page.evaluate(() => window.__shared);
    assert.equal(shared.text, 'Still to pay for Olive Garden: Bob $40.00');
    assert.match(shared.url, /\/claim\?id=sess_test_1$/);
    assert.match(await page.getByTestId('nudge').innerText(), /Nudge Bob/);
  } finally { await context.close(); }
});

// ── BillTap 2.0 phase 5: the marketing pages ─────────────────────────────────

test('/restaurants is paper white, its photographs keep the ink surface, and every preview says "Sample numbers"', async () => {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${base}/restaurants`, { waitUntil: 'domcontentloaded' });
      await page.locator('#screens').scrollIntoViewIfNeeded({ timeout: 15000 });
      assert.equal(await page.evaluate(() => document.documentElement.className), 'bright');
      // BillTap 2.0 (Figma 28/30): the hero is paper now, ink words on it;
      // the photographs further down keep the ink surface.
      assert.equal(await page.locator('header.rst-ink').count(), 0);
      assert.equal(await page.locator('h1').evaluate((h) => getComputedStyle(h).color), 'rgb(30, 36, 48)');
      assert.ok(await page.locator('.rst-ink').count() >= 1, 'the photographs keep the ink surface');
      // The sample alert beside the hero is the real card, and says it is a sample.
      assert.ok(await page.getByText('Sample alert', { exact: true }).isVisible());
      assert.equal(await page.locator('[data-plan]').count(), 3, 'three plans, straight after how it works');
      // Past the hero, the page itself is paper.
      const paper = await page.evaluate(() => getComputedStyle(document.querySelector('#screens').parentElement).backgroundColor);
      assert.ok(paper.match(/\d+/g).slice(0, 3).every((c) => Number(c) >= 235), `page background ${paper} is paper, not ink`);

      const panels = page.locator('[data-sample-panel]');
      await panels.first().waitFor();
      assert.equal(await panels.count(), 2, 'Overview and Financial Intelligence');
      for (const panel of await panels.all()) {
        const label = panel.getByText('Sample numbers', { exact: true });
        assert.ok(await label.isVisible(), 'every panel of sample numbers says so where you can see it');
      }
      // The issue card is the real one, and it works on the page.
      const card = page.locator('#rating-sample-issue');
      await card.getByRole('button', { name: "I'm handling it" }).click();
      assert.equal(await card.locator('[data-status]').getAttribute('data-status'), 'handling');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at ${width}`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('another diner\'s claim is named on screen, without moving the dishes', async () => {
  // From Devin's #159. Both dishes open, so "Claim All" stays put and only the message could move them.
  const open = structuredClone(HOST_SESSION);
  for (const item of open.items) item.claimed_by = [];
  const { context, page, host, setHost } = await phone({ hostSession: open });
  try {
    await asBob(page);
    await openAsBob(page);
    const first = page.getByRole('button', { name: /Chicken Alfredo/ }).first();
    await first.waitFor({ timeout: 15000 });
    const y = (await first.boundingBox()).y;

    const next = structuredClone(host());
    next.items[0].claimed_by = ['p_1700000000000_aaa'];
    setHost(next);

    await page.getByText('Alice took Chicken Alfredo').waitFor({ timeout: 20000 });
    assert.equal((await first.boundingBox()).y, y, 'the message floats; the list stays under the thumb');
  } finally { await context.close(); }
});

test('a Claim all by another diner is named as a count, not as its first dish', async () => {
  const open = structuredClone(HOST_SESSION);
  for (const item of open.items) item.claimed_by = [];
  const { context, page, host, setHost } = await phone({ hostSession: open });
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /Chicken Alfredo/ }).first().waitFor({ timeout: 15000 });
    const next = structuredClone(host());
    for (const item of next.items) item.claimed_by = ['p_1700000000000_aaa'];
    setHost(next);
    await page.getByText(`Alice took ${next.items.length} dishes`).waitFor({ timeout: 20000 });
  } finally { await context.close(); }
});

test('the last dish scrolls clear of the bill summary, however tall the summary grows', async () => {
  // A long bill, so the page has to scroll and the tall Venmo follow-up sits
  // over the end of the list.
  const long = structuredClone(VENMO_SESSION);
  const base0 = long.items[0];
  for (let i = 0; i < 9; i++) long.items.push({ ...structuredClone(base0), id: `extra_${i}`, name: `Side dish ${i + 1}`, claimed_by: [] });
  const { context, page } = await phone({ hostSession: long });
  try {
    await backFromVenmo(page);
    await page.getByRole('button', { name: /No, I didn.t pay/ }).waitFor({ timeout: 15000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(400);
    const gap = await page.evaluate(() => {
      const bar = document.querySelector('[role="region"][aria-label="Your bill summary"]');
      const dishes = [...document.querySelectorAll('button[aria-pressed]')];
      const last = dishes[dishes.length - 1];
      return bar.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
    });
    assert.ok(gap >= 0, `the last dish is ${-gap}px under the summary`);
  } finally { await context.close(); }
});

test('the scan overlay sits above the bottom tabs', async () => {
  // From Devin's #159.
  const { context, page } = await phone({ scanDelayMs: 4000 });
  try {
    await page.goto(`${base}/new-receipt`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Upload receipt photo/i }).waitFor();
    await page.locator('#file-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.getByText('Reading your receipt…').waitFor({ timeout: 10000 });
    const covered = await page.evaluate(() => {
      const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 20);
      return !!hit?.closest('.fixed.inset-0')?.textContent.includes('Reading your receipt');
    });
    assert.ok(covered, 'the tab bar is not drawn over the receipt being read');
  } finally { await context.close(); }
});

test('Magic UI: the hero highlight sweeps under "at the table." without changing the headline', async () => {
  for (const [path, text] of [['/', 'Split the bill at the table. Settle up later.'], ['/restaurants', "Find out when a guest is unhappy, while they're still at the table."]]) {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
      const page = await context.newPage();
      try {
        await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
        await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
        const h1 = page.getByRole('heading', { level: 1 });
        await h1.waitFor({ timeout: 15000 });
        // The heading still reads, and is named, as one plain sentence.
        assert.equal((await h1.textContent()).trim(), text);
        await page.getByRole('heading', { level: 1, name: text }).waitFor();
        const mark = h1.locator('[data-highlighter]');
        assert.equal(await mark.textContent(), 'at the table.');
        // Sweeps to full width; with reduced motion it is full from the start.
        if (reducedMotion === 'reduce') assert.match(await mark.evaluate((el) => getComputedStyle(el).backgroundSize), /^100%/);
        await page.waitForFunction((el) => /^100%/.test(getComputedStyle(el).backgroundSize), await mark.elementHandle(), { timeout: 4000 });
      } finally { await context.close(); }
    }
  }
  // The shipped snapshots already carry the finished stroke.
  for (const file of ['index-prerendered.html', 'restaurants.html']) {
    const html = readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8');
    assert.match(html, /data-highlighter[^>]*background-size: 100%/, `${file} ships the stroke drawn`);
  }
});

test('Magic UI: home sections below the fold fade in once, nothing on screen at load is hidden, and reduced motion turns it off', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    // The hero is never wrapped: it paints at once.
    assert.equal(await page.locator('h1').evaluate((h) => !!h.closest('[data-blur-fade]')), false);
    const faq = page.locator('[data-blur-fade]').filter({ has: page.getByRole('heading', { name: 'Questions' }) });
    await page.waitForTimeout(300);
    assert.equal(await faq.getAttribute('data-blur-fade'), 'waiting', 'the FAQ starts below the fold');
    assert.equal(await faq.evaluate((el) => getComputedStyle(el).opacity), '0');
    await faq.scrollIntoViewIfNeeded();
    await page.waitForFunction((el) => getComputedStyle(el).opacity === '1', await faq.elementHandle(), { timeout: 5000 });
    // Scrolling away does not hide it again.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    assert.equal(await faq.evaluate((el) => getComputedStyle(el).opacity), '1');
  } finally { await context.close(); }

  const calm = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const still = await calm.newPage();
  try {
    await still.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await still.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await still.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
    assert.equal(await still.locator('[data-blur-fade]').count(), 0, 'reduced motion: no fades');
  } finally { await calm.close(); }

  // The shipped snapshot is fully visible: no section frozen at opacity 0.
  // (dist/index.html is the SPA shell; the prerendered home is its own file.)
  const html = readFileSync(new URL('../dist/index-prerendered.html', import.meta.url), 'utf8');
  assert.match(html, /Splitting at the table is free\./, 'this is the prerendered home');
  assert.ok(!/opacity:\s*0(?![.\d])/.test(html), 'prerendered home has no hidden sections');
});

test('Magic UI: the beam runs only while a guest waits, honours reduced motion, and never reaches the guest screens', async () => {
  // BillTap 2.0 rule: Magic UI on marketing and owner screens only.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/restaurants`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('#rating-hero-sample');
    await card.waitFor({ timeout: 15000 });
    assert.equal(await card.locator('[data-border-beam]').count(), 1, 'a waiting guest carries the beam');
    assert.equal(await card.locator('[data-border-beam]').getAttribute('aria-hidden'), 'true');
    await card.getByRole('button', { name: "I'm handling it" }).click();
    assert.equal(await card.locator('[data-border-beam]').count(), 0, 'picked up: the beam stops');
  } finally { await context.close(); }

  const calm = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const still = await calm.newPage();
  try {
    await still.goto(`${base}/restaurants`, { waitUntil: 'domcontentloaded' });
    await still.locator('#rating-hero-sample').waitFor({ timeout: 15000 });
    assert.equal(await still.locator('[data-border-beam]').count(), 0, 'reduced motion: no beam anywhere');
  } finally { await calm.close(); }

  // The beam never widens the page: on a phone the sample card sits near the
  // edge, and a masked-but-unclipped beam once let the page scroll sideways.
  const narrow = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const small = await narrow.newPage();
  try {
    await small.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await small.goto(`${base}/restaurants`, { waitUntil: 'domcontentloaded' });
    await small.locator('#rating-hero-sample [data-border-beam]').waitFor({ timeout: 15000 });
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      worst = Math.max(worst, await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
      await small.waitForTimeout(100);
    }
    assert.equal(worst, 0, `the page grew ${worst}px wider while the beam moved`);
  } finally { await narrow.close(); }

  const { context: guest, page: diner } = await phone({ hostSession: HOST_SESSION });
  try {
    await diner.goto(`${base}/claim?id=sess_test_1`, { waitUntil: 'domcontentloaded' });
    await diner.getByRole('button', { name: /^Pay \$/ }).waitFor({ timeout: 15000 });
    assert.equal(await diner.locator('[data-border-beam], [data-dot-pattern]').count(), 0, 'nothing from Magic UI on the guest path');
  } finally { await guest.close(); }
});

test('the homepage has a visible "For restaurants" button and the restaurants band right after the two cards', async () => {
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    const button = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'For restaurants' });
    await button.waitFor({ timeout: 15000 });
    assert.ok(await button.isVisible(), 'on a phone too');
    assert.notEqual(await button.evaluate((a) => getComputedStyle(a).borderTopWidth), '0px', 'drawn as a button, not a text link');
    const order = await page.evaluate(() => {
      // BillTap 2.0 (Figma 27/29): the band is now "Own a restaurant?".
      const band = [...document.querySelectorAll('h2')].find((h) => /Own a restaurant\?/.test(h.textContent));
      const homeCard = document.getElementById('home-life');
      const pricing = document.getElementById('pricing');
      return {
        afterCards: !!(homeCard.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING),
        beforePricing: !!(band.compareDocumentPosition(pricing) & Node.DOCUMENT_POSITION_FOLLOWING),
      };
    });
    assert.deepEqual(order, { afterCards: true, beforePricing: true });
  } finally { await context.close(); }
});

test('the other restaurant pages and the prints are on the light theme', async () => {
  const { context, page } = await phone({ restaurant: RESTAURANT });
  try {
    for (const path of ['/new-restaurants', '/guest-recovery-audit', '/flyer', '/tent/mariposa']) {
      await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      await page.locator('h1').first().waitFor({ timeout: 15000 });
      assert.equal(await page.evaluate(() => document.documentElement.className), 'bright', path);
    }
  } finally { await context.close(); }
});

// ── BillTap 2.0 phase 6: the sweep's fixes ───────────────────────────────────

test('a 404 is on the light theme, says what happened, and leads home', async () => {
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/no-such-page`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Page not found', level: 1 }).waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => document.documentElement.className), 'bright');
    assert.equal(await page.getByRole('link', { name: 'Go to BillTap' }).getAttribute('href'), '/');
  } finally { await context.close(); }
});

test('with text at 200%, the host still sees who owes what, and the owner app does not scroll sideways', async () => {
  // WCAG 1.4.4. The badge used to squeeze the name and amount to a few pixels.
  const { context, page } = await phone({ hostSession: HOST_SESSION });
  try {
    await openReceipt(page);
    await page.addStyleTag({ content: 'html{font-size:32px !important}' });
    const bob = page.getByText('Bob', { exact: true }).first();
    await bob.waitFor();
    const box = await bob.boundingBox();
    assert.ok(box.width > 40, `Bob's name is ${box.width}px wide`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  } finally { await context.close(); }

  // One long word in a stat tile used to widen the whole Guest Recovery page.
  const own = await owner({ width: 1280 });
  try {
    await own.page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    await own.page.locator('#rating-rt1').waitFor({ timeout: 15000 });
    await own.page.addStyleTag({ content: 'html{font-size:32px !important}' });
    await own.page.waitForTimeout(300);
    assert.equal(await own.page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)), 1280);
  } finally { await own.context.close(); }
});

test('every QR code has a text alternative, and tables that scroll sideways can be reached by keyboard', async () => {
  const own = await owner({ width: 1280 });
  try {
    await own.page.goto(`${base}/restaurant-dashboard/settings`, { waitUntil: 'domcontentloaded' });
    await own.page.locator('svg title').first().waitFor({ state: 'attached', timeout: 15000 });
    const untitled = await own.page.evaluate(() => [...document.querySelectorAll('svg')].filter((svg) => svg.querySelector('path[d^="M0 0h"], path[fill]') && svg.getAttribute('height') === '112' && !svg.querySelector('title')).length);
    assert.equal(untitled, 0, 'a QR code on Settings with nothing to read out');
  } finally { await own.context.close(); }
  const { context, page } = await phone();
  try {
    await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
    const regions = page.locator('.overflow-x-auto');
    await regions.first().waitFor({ timeout: 15000 });
    for (const r of await regions.all()) {
      assert.equal(await r.getAttribute('tabindex'), '0');
      assert.ok(await r.getAttribute('aria-label'), 'named, so a screen reader says what it is');
    }
  } finally { await context.close(); }
});

test('consumer screens use a 16px base on a phone; the restaurant side is unchanged', async () => {
  // The fluid clamp sat on its 14px floor below 800px wide, so body text was
  // 14px, text-sm 12.25px and text-xs 10.5px on every phone.
  const { context, page } = await phone({ hostSession: QTY_SESSION });
  const rootPx = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  try {
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /^Claim Chicken Alfredo/ }).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.documentElement.classList.contains('bright'));
    assert.equal(await rootPx(), 16);

    // /restaurants is on the light theme since BillTap 2.0 phase 5, for its
    // colours only: its type stays on the fluid base it was designed on.
    await page.goto(`${base}/restaurants`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-fluid-type]').waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => document.documentElement.className), 'bright');
    assert.equal(await rootPx(), 14, 'the restaurant pages keep their own sizing');
  } finally { await context.close(); }
});

test('an item someone already paid for is readable, and says so', async () => {
  // It was opacity 50% with a strikethrough on top of 30% text: the row that
  // tells the table who covered what was the hardest one to read.
  const paid = {
    ...QTY_SESSION,
    items: [
      { id: 'i1', name: 'Chicken Alfredo', price: 19.95, quantity: 1, claimed_by: ['p_1700000000000_aaa'] },
      { id: 'i3', name: 'Iced Tea', price: 3.25, quantity: 1, claimed_by: [] },
    ],
    participants: [
      { participant_id: 'p_1700000000000_aaa', name: 'Alice', amount_owed: 21.4, payment_status: 'paid' },
      { participant_id: 'p_1700000000001_bbb', name: 'Bob', amount_owed: 0, payment_status: 'unpaid' },
    ],
  };
  const { context, page } = await phone({ hostSession: paid });
  try {
    await asBob(page);
    await openAsBob(page);
    const row = page.getByRole('button', { name: /Chicken Alfredo is already paid for/ });
    await row.waitFor({ timeout: 15000 });
    assert.ok(await row.isDisabled());
    assert.equal(await row.evaluate((el) => getComputedStyle(el).opacity), '1');
    const name = row.getByText('Chicken Alfredo', { exact: true });
    assert.ok(!(await name.evaluate((el) => getComputedStyle(el).textDecorationLine)).includes('line-through'));
    await row.getByText('Paid', { exact: true }).waitFor();
    await row.getByText(/Alice/).waitFor();
  } finally { await context.close(); }
});

test('the split screen fits a 360px phone at the 16px base, without the page zooming out', async () => {
  // A phone widens its layout viewport to fit overflowing content rather than
  // scrolling it, so scrollWidth - innerWidth reads 0 on exactly the page that
  // is broken. innerWidth itself is the tell. At 16px the "Your name:" row ran
  // 28px past a 390px screen because the <input> would not shrink, and Pay
  // slid partly off the edge.
  const { context, page } = await phone({ hostSession: QTY_SESSION });
  try {
    await page.setViewportSize({ width: 360, height: 780 });
    await asBob(page);
    await openAsBob(page);
    await page.getByRole('button', { name: /^Claim Chicken Alfredo/ }).click({ timeout: 15000 });
    await page.getByRole('button', { name: /^Pay \$[1-9]/ }).waitFor({ timeout: 8000 });
    assert.equal(await page.evaluate(() => window.innerWidth), 360);
    const pay = await page.getByRole('button', { name: /^Pay \$[1-9]/ }).boundingBox();
    assert.ok(pay.x + pay.width <= 360, `Pay runs to ${pay.x + pay.width}px on a 360px screen`);
  } finally { await context.close(); }
});

// ── The owner dashboard (BillTap 2.0) ───────────────────────────────────────
//
// Until phase 2 nothing in the suite signed in, so the owner side — the screen
// a paying restaurant lives on — had no browser test at all. These sign in by
// planting a session where supabase-js keeps it (sb-<ref>-auth-token; the test
// build's URL is uitest.supabase.co) and answer the dashboard's calls with one
// restaurant's data. Phase 3 rebuilds this page's layout, and these are what
// say it still does the same job afterwards.

const OWNER_NOW = Date.now();
const hoursAgo = (h) => new Date(OWNER_NOW - h * 3600e3).toISOString();
const OWNER_RESTAURANT = {
  id: 'r_test_1', name: 'Mariposa', slug: 'mariposa', plan: 'active', modules: ['guest_recovery', 'finance'],
  service_style: 'table', rating_threshold: 3, google_review_url: 'https://g.page/r/mariposa/review',
  alert_email: 'owner@example.com', alert_phone: '', google_review_count: 212, google_rating: 4.4,
};
const OWNER_RATINGS = [
  { id: 'rt1', stars: 2, comment: 'Waited 25 minutes for the check.', issue: 'slow_service', created_at: hoursAgo(1), recovery_status: null, guest_email: 'dana@example.com' },
  { id: 'rt2', stars: 1, comment: 'Enchiladas came out cold.', issue: 'food_quality', created_at: hoursAgo(5), recovery_status: 'handling', recovery_claimed_at: hoursAgo(4.8) },
  { id: 'rt3', stars: 5, comment: '', issue: null, created_at: hoursAgo(30), routed_to_google: true },
];
const OWNER_TICKETS = { rt2: { table: '12', server: 'Ana', number: '4471', total: '86.40' } };
const OWNER_FINANCE = {
  snapshots: [{ id: 's1', month: '2026-10', revenue: 182000, food_cost: 52000, beverage_cost: 9000, labor_cost: 58000, net_income: 14560, covers: 7400 }],
  uploads: [], insights: null, targets: [], time_zone: 'America/Los_Angeles',
};

async function owner({ restaurant = OWNER_RESTAURANT, ratings = OWNER_RATINGS, width = 390, events, noteGate } = {}) {
  const mobile = width < 600;
  const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const user = { id: 'u_owner', aud: 'authenticated', role: 'authenticated', email: 'owner@example.com', app_metadata: { provider: 'email' }, user_metadata: {} };
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp: 4102444800, role: 'authenticated', aud: 'authenticated' })}.sig`,
    token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'refresh', user,
  };
  await context.addInitScript((v) => { try { localStorage.setItem('sb-uitest-auth-token', v); } catch { /* storage off */ } }, JSON.stringify(session));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const calls = [];
  const send = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  await page.route('**/auth/v1/**', (r) => (r.request().url().includes('/user') ? send(r, user) : send(r, session)));
  await page.route('**/rest/v1/**', (r) => send(r, []));
  await page.route('**/api/**', (r) => {
    const name = new URL(r.request().url()).pathname.split('/').pop();
    let body = {}; try { body = r.request().postDataJSON() || {}; } catch { /* no body */ }
    calls.push({ name, body });
    switch (name) {
      case 'getRestaurantDashboardData': return send(r, { restaurant, ratings, tickets: OWNER_TICKETS, contacts: [{ id: 'c1', name: 'Dana', email: 'dana@example.com', visits: 2, first_seen: hoursAgo(900), last_seen: hoursAgo(1) }], ...(events ? { recovery_events: events } : {}) });
      case 'getFinanceData': return send(r, OWNER_FINANCE);
      case 'getRestaurantReport': return send(r, { report: null });
      case 'getRoomsSummary': return send(r, { rooms: [], totals: null, paying: true });
      case 'listMyRooms': return send(r, { rooms: [] });
      case 'updateGuestRecovery': {
        const at = new Date().toISOString();
        if (body.note !== undefined) {
          // The test holds the answer until it has looked at the card mid-save.
          return Promise.resolve(noteGate ? noteGate() : null).then(() => (body.note === 'FAIL'
            ? send(r, { error: "Couldn't save the note. Nothing was changed. Try again in a moment." }, 503)
            : send(r, { ok: true, rating_id: body.rating_id, recovery_status: null, events: [{ id: 'evn', kind: 'note', note: body.note, created_at: Date.now() }] })));
        }
        return send(r, { ok: true, recovery_status: body.status, recovery_claimed_at: at, recovery_updated_at: at,
          events: [{ id: `ev_${body.status}`, kind: 'status', status: body.status, created_at: Date.now() }] });
      }
      default: return send(r, {});
    }
  });
  return { context, page, errors, calls };
}

test('a recovery note joins the history only once saved, and a failed one keeps its text', async () => {
  // Migration 0042. The covering manager acts on what the card says, so a
  // note must never look saved before the server has it.
  let release;
  const gate = () => new Promise((ok) => { release = ok; });
  const { context, page, errors, calls } = await owner({
    width: 1280,
    noteGate: gate,
    // A minute ago, so it reads "Today" — or "Yesterday" in the minute after
    // midnight, which is right too; the assertion below takes either.
    events: { rt2: [{ id: 'e1', kind: 'status', status: 'handling', created_at: Date.now() - 60e3 }] },
  });
  try {
    await page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('#rating-rt2');
    await card.getByText('History').waitFor({ timeout: 15000 });
    await card.locator('[data-event="status"]').getByText(/^(Today|Yesterday), \d{1,2}:\d{2}/).waitFor();
    assert.equal(await card.locator('[data-event="status"]').count(), 1);

    // The box opens on demand (Phase 3D), with the cursor already in it.
    const opener = card.getByRole('button', { name: 'Add a note' });
    await opener.click();
    const box = card.getByLabel('Your note');
    await box.waitFor();
    assert.equal(await box.evaluate((el) => el === document.activeElement), true, 'focus lands in the box');
    const save = card.getByRole('button', { name: 'Save note' });
    assert.equal(await save.isDisabled(), true, 'nothing to save yet');
    await box.fill('Comped dessert. Guest happy.');
    await save.click();
    await card.getByRole('button', { name: 'Saving…' }).waitFor();
    assert.equal(await card.locator('[data-event="note"]').count(), 0, 'not shown before the server answers');
    release();
    await card.locator('[data-event="note"]').getByText('Comped dessert. Guest happy.').waitFor();
    // Saved: the box closes, and opens empty next time.
    await opener.waitFor();
    assert.equal(await box.count(), 0);
    const sent = calls.filter((c) => c.name === 'updateGuestRecovery').pop();
    assert.deepEqual(sent.body, { rating_id: 'rt2', note: 'Comped dessert. Guest happy.' });
    await opener.click();
    assert.equal(await box.inputValue(), '');

    // A refusal: the reason is shown, the box stays open with the text, nothing joins the list.
    await box.fill('FAIL');
    await save.click();
    release();
    await card.getByRole('alert').getByText(/Nothing was changed/).waitFor();
    assert.equal(await box.inputValue(), 'FAIL');
    assert.equal(await card.locator('[data-event="note"]').count(), 1);

    // Setting an outcome adds it to the history the server returned.
    await card.getByRole('button', { name: 'Recovered', exact: true }).click();
    await card.locator('[data-event="status"]').nth(1).getByText('Recovered', { exact: true }).waitFor();
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('Recovery lists who still needs you first, and a card you just resolved stays put', async () => {
  // Phase 3D. The list leads (the seven numbers moved below it), waiting guests
  // come before handled ones, and a handled guest's outcome buttons fold away.
  const ratings = [
    ...OWNER_RATINGS,
    { id: 'rt4', stars: 2, comment: 'Wrong order.', issue: 'order_wrong', created_at: hoursAgo(0.5), recovery_status: 'recovered', recovery_claimed_at: hoursAgo(0.4) },
  ];
  const { context, page, errors } = await owner({ ratings });
  try {
    await page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    await page.locator('#rating-rt1').waitFor({ timeout: 15000 });
    // rt4 is the newest, but it is handled: it comes after both waiting guests.
    const order = await page.locator('[id^="rating-"]').evaluateAll((els) => els.map((e) => e.id));
    assert.deepEqual(order, ['rating-rt1', 'rating-rt2', 'rating-rt4']);
    assert.equal(await page.locator('[data-waiting-count]').innerText(), '2');
    // The list comes before the numbers.
    const listTop = await page.locator('#rating-rt1').evaluate((el) => el.getBoundingClientRect().top);
    const numbersTop = await page.getByRole('heading', { name: 'How recovery is going' }).evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(listTop < numbersTop);

    // A handled guest: outcome buttons folded behind "Change outcome".
    const done = page.locator('#rating-rt4');
    assert.equal(await done.getByRole('button', { name: 'Partly recovered' }).count(), 0);
    await done.getByRole('button', { name: 'Change outcome' }).click();
    await done.getByRole('button', { name: 'Partly recovered' }).waitFor();
    assert.equal(await done.getByRole('button', { name: 'Recovered', exact: true }).getAttribute('aria-pressed'), 'true');

    // Resolving a waiting guest does not move the card out from under the thumb.
    const rt1 = page.locator('#rating-rt1');
    await rt1.getByRole('button', { name: 'Guest had left' }).click();
    await page.waitForFunction(() => document.querySelector('#rating-rt1 [aria-pressed="true"]')?.textContent === 'Guest had left', null, { timeout: 8000 });
    const after = await page.locator('[id^="rating-"]').evaluateAll((els) => els.map((e) => e.id));
    assert.deepEqual(after, ['rating-rt1', 'rating-rt2', 'rating-rt4']);
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }

  // Nobody waiting: say so, rather than an empty heading.
  const allDone = await owner({ ratings: [ratings[3]] });
  try {
    await allDone.page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    await allDone.page.getByText('All caught up. Nobody is waiting on you.').waitFor({ timeout: 15000 });
    await allDone.page.getByRole('heading', { name: 'Handled' }).waitFor();
  } finally { await allDone.context.close(); }
});

test('/profile shows the profile to a signed-in user, and the old /Profile link still lands there', async () => {
  // From 20 Nov to 1 Dec 2026 /profile rendered nothing: React Router matches
  // case-insensitively, the legacy "/Profile" redirect was declared first, and
  // /profile redirected to itself. Signed-in users had no way to sign out or
  // delete their account. Nothing opened /profile in a test.
  const { context, page, errors } = await owner();
  try {
    await page.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign out' }).first().waitFor({ timeout: 15000 });
    // An email-link account has no name: the email is the heading, never "You"
    // (it read user.full_name, which a Supabase user never has).
    await page.getByRole('heading', { name: 'owner@example.com', level: 1 }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'You', exact: true }).count(), 0);
    assert.match(new URL(page.url()).pathname, /^\/profile$/);
    // Sign out asks first, in a real dialog that Escape closes.
    await page.getByRole('button', { name: 'Sign out' }).last().click();
    const dialog = page.getByRole('alertdialog', { name: 'Sign out of BillTap?' });
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.goto(`${base}/Profile`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Sign out' }).first().waitFor({ timeout: 15000 });
    assert.equal(new URL(page.url()).pathname, '/profile');
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('/profile sends a signed-out visitor to sign in, not to a blank page', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.route('**/auth/v1/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  try {
    await page.goto(`${base}/profile`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login/, { timeout: 15000 });
  } finally { await context.close(); }
});

test('a signed-in owner gets their dashboard, on the light theme', async () => {
  const { context, page, errors } = await owner();
  try {
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Mariposa', level: 1 }).waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => document.documentElement.className), 'bright');
    // The phone bar: three sections and More (BillTap 2.0 restaurant app).
    const bar = page.getByRole('navigation', { name: 'Restaurant' });
    for (const name of ['Overview', 'Recovery', 'Live Activity']) await bar.getByRole('link', { name }).first().waitFor();
    await bar.getByRole('button', { name: 'More' }).waitFor();
    assert.equal(await bar.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), 'page');
    assert.equal(await page.evaluate(() => window.innerWidth), 390, 'nothing wider than the phone');
    assert.equal(await page.getByText('Spending', { exact: true }).count(), 0, 'no diner tabs on the owner side');
    assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
  } finally { await context.close(); }
});

test('an alert link opens the dashboard on the guest it was about, even with Finances switched on', async () => {
  // The alert email and text link to /restaurant-dashboard?rating=<id>. Links
  // already sent keep working through every redesign, so this pins it.
  const { context, page } = await owner();
  try {
    // The link in every alert already sent is /restaurant-dashboard?rating=…,
    // which is Overview. No tap: the link alone must open Guest Recovery on
    // that guest, with where they sat.
    await page.goto(`${base}/restaurant-dashboard?rating=rt2`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/restaurant-dashboard\/recovery\?rating=rt2$/, { timeout: 15000 });
    const card = page.locator('#rating-rt2');
    await card.waitFor({ timeout: 8000 });
    await page.waitForFunction(() => {
      const r = document.getElementById('rating-rt2')?.getBoundingClientRect();
      return r && r.top < window.innerHeight && r.bottom > 0;
    }, null, { timeout: 5000 });
    assert.match(await card.innerText(), /Enchiladas came out cold/);
    const first = await page.locator('[id^="rating-"]').first().getAttribute('id');
    assert.equal(first, 'rating-rt2', 'the paged-about guest is listed first');
    await page.getByText('From your alert', { exact: true }).waitFor();
    assert.equal(await card.locator('[data-ticket]').innerText(), 'Table 12 · Server Ana · Check #4471 · $86.40');
    assert.equal(await page.locator('#rating-rt1 [data-ticket]').count(), 0, 'no line for a guest with no split');
    // Back goes where they came from, not to the bounce.
    assert.equal(await page.evaluate(() => history.length), 2);
  } finally { await context.close(); }
});

test('a manager picks up an unhappy guest and records how it ended', async () => {
  const { context, page, calls } = await owner();
  try {
    await page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('#rating-rt1');
    await card.getByRole('img', { name: '2 of 5 stars' }).waitFor({ timeout: 8000 });
    assert.equal(await card.locator('[data-status]').getAttribute('data-status'), 'open');
    assert.equal(await card.locator('[data-status]').innerText(), 'Not picked up');
    await card.getByRole('button', { name: /handling it/ }).click();
    await card.locator('[data-status="handling"]').getByText(/Being handled · picked up/).waitFor({ timeout: 8000 });
    await card.getByRole('button', { name: 'Recovered', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#rating-rt1 [aria-pressed="true"]')?.textContent === 'Recovered', null, { timeout: 8000 });
    // Each state reads differently, not one green for every status.
    const looks = await card.locator('[data-status="recovered"]').evaluate((el) => getComputedStyle(el).backgroundColor);
    const other = await page.locator('#rating-rt2 [data-status="handling"]').evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(looks, other);
    const sent = calls.filter((c) => c.name === 'updateGuestRecovery').map((c) => c.body);
    assert.deepEqual(sent, [{ rating_id: 'rt1', status: 'handling' }, { rating_id: 'rt1', status: 'recovered' }]);
  } finally { await context.close(); }
});

test('the Overview shows the last confirmed month, prime cost included', async () => {
  const { context, page } = await owner({ width: 1280 });
  try {
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Mariposa', level: 1 }).waitFor({ timeout: 15000 });
    // (52,000 + 9,000 + 58,000) / 182,000 = 65.4%
    await page.getByText('65.4%').first().waitFor({ timeout: 8000 });
    await page.getByText('$182,000').first().waitFor();
  } finally { await context.close(); }
});

test('without Financial Intelligence an alert link still lands on the guest', async () => {
  const { context, page } = await owner({ restaurant: { ...OWNER_RESTAURANT, modules: ['guest_recovery'] } });
  try {
    await page.goto(`${base}/restaurant-dashboard?rating=rt2`, { waitUntil: 'domcontentloaded' });
    await page.locator('#rating-rt2').waitFor({ timeout: 15000 });
    assert.match(page.url(), /\/restaurant-dashboard\/recovery\?rating=rt2$/);
    await page.waitForFunction(() => {
      const r = document.getElementById('rating-rt2')?.getBoundingClientRect();
      return r && r.top < window.innerHeight && r.bottom > 0;
    }, null, { timeout: 5000 });
  } finally { await context.close(); }
});

test('owner numbers are coloured by what they mean, from the theme', async () => {
  // StatTile takes tone="good" / "bad", never a hex; this checks the tones land
  // on the theme's AA text colours (index.css .bright).
  const { context, page } = await owner({ restaurant: { ...OWNER_RESTAURANT, modules: ['guest_recovery'] } });
  try {
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    // BillTap 2.0 puts the label above the number, so the number is the
    // label's next sibling (it was the one before).
    const colourOf = (label) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::div[1]')
      .evaluate((el) => getComputedStyle(el).color);
    await page.getByText('Paged you', { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await colourOf('Paged you'), 'rgb(201, 59, 48)', 'bad = --error-text #c93b30');
    assert.equal(await colourOf('Went to Google'), 'rgb(23, 132, 73)', 'good = --money-owed #178449');
    // The average is ink now (Figma "19 · Owner overview"): gold-brown text
    // on that tile read as a warning, and nothing about a 4.6 is one.
    assert.equal(await colourOf('Average rating'), 'rgb(30, 36, 48)', 'neutral = ink #1e2430');
  } finally { await context.close(); }
});

test('a restaurant with no unhappy guests yet sees what will appear, not a blank', async () => {
  const { context, page } = await owner({
    restaurant: { ...OWNER_RESTAURANT, modules: ['guest_recovery'] },
    ratings: [{ id: 'ok1', stars: 5, comment: '', issue: null, created_at: hoursAgo(2), routed_to_google: true }],
  });
  try {
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/No unhappy guest is waiting on you/).waitFor({ timeout: 15000 });
    await page.goto(`${base}/restaurant-dashboard/recovery`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/Nothing yet\. Low ratings land here the moment they happen/).waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[id^="rating-"]').count(), 0);
  } finally { await context.close(); }
});

test('all seven restaurant sections open, on a phone and on a desktop, none wider than the screen', async () => {
  const SECTIONS = [
    ['', 'How guests feel'], ['/recovery', 'Needs attention'], ['/activity', 'Live Activity'],
    ['/finance', null], ['/reports', 'Your guest list'], ['/locations', 'Rooms and locations'], ['/settings', 'Manage billing or cancel'],
  ];
  for (const width of [390, 1280]) {
    const { context, page, errors } = await owner({ width });
    try {
      for (const [path, marker] of SECTIONS) {
        await page.goto(`${base}/restaurant-dashboard${path}`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Mariposa', level: 1 }).waitFor({ timeout: 15000 });
        if (marker) await page.locator('[data-owner-content]').getByText(marker, { exact: true }).first().waitFor({ timeout: 8000 });
        assert.equal(await page.evaluate(() => document.documentElement.className), 'bright', path);
        assert.equal(await page.evaluate(() => window.innerWidth), width, `${path || '/'} at ${width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path || '/'} scrolls sideways at ${width}`);
      }
      assert.deepEqual(errors.filter((e) => !IGNORED_CONSOLE.test(e)), []);
    } finally { await context.close(); }
  }
});

test('on a phone, More holds the other four sections and closes when one is picked', async () => {
  const { context, page } = await owner();
  try {
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    const bar = page.getByRole('navigation', { name: 'Restaurant' });
    await bar.getByRole('button', { name: 'More' }).click({ timeout: 15000 });
    const sheet = page.getByRole('dialog', { name: 'More sections' });
    for (const name of ['Financial Intelligence', 'Reports', 'Team & Locations', 'Settings']) await sheet.getByRole('link', { name }).waitFor();
    await sheet.getByRole('link', { name: 'Settings' }).click();
    await page.waitForURL(/\/restaurant-dashboard\/settings$/);
    await sheet.waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await bar.getByRole('button', { name: 'More' }).getAttribute('aria-expanded'), 'false');
  } finally { await context.close(); }
});

test('the desktop sidebar marks where you are and locks what the plan lacks', async () => {
  const { context, page } = await owner({ width: 1280, restaurant: { ...OWNER_RESTAURANT, modules: ['guest_recovery'] } });
  try {
    await page.goto(`${base}/restaurant-dashboard/finance`, { waitUntil: 'domcontentloaded' });
    const side = page.locator('aside').getByRole('navigation', { name: 'Restaurant' });
    await side.getByRole('link', { name: /Financial Intelligence/ }).waitFor({ timeout: 15000 });
    assert.equal(await side.getByRole('link', { name: /Financial Intelligence/ }).getAttribute('aria-current'), 'page');
    assert.equal(await side.getByRole('link', { name: /Financial Intelligence/ }).getByLabel('Not on your plan').count(), 1);
    assert.equal(await side.getByRole('link', { name: /Guest Recovery/ }).getByLabel('Not on your plan').count(), 0);
    await page.locator('[data-locked]').getByRole('heading', { name: 'Financial Intelligence' }).waitFor();
  } finally { await context.close(); }
});

test('Live Activity lists every rating newest first, and the Overview says how the week went', async () => {
  const { context, page } = await owner({ width: 1280 });
  try {
    await page.goto(`${base}/restaurant-dashboard/activity`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-activity]').first().waitFor({ timeout: 15000 });
    assert.deepEqual(await page.locator('[data-activity]').evaluateAll((els) => els.map((e) => e.getAttribute('data-activity'))), ['rt1', 'rt2', 'rt3']);
    assert.match(await page.locator('[data-activity="rt2"]').innerText(), /Table 12 · Server Ana/);
    assert.match(await page.locator('[data-activity="rt3"]').innerText(), /Sent to Google/);
    await page.goto(`${base}/restaurant-dashboard`, { waitUntil: 'domcontentloaded' });
    await page.getByText(/averages? [\d.]+ stars/).first().waitFor({ timeout: 15000 });
    await page.getByText('Show as a table').waitFor();
  } finally { await context.close(); }
});

test('Live Activity is live: a rating that arrives slides in at the top, is announced, and the rest stay put', async () => {
  const { context, page } = await owner({ width: 1280 });
  try {
    await page.goto(`${base}/restaurant-dashboard/activity`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-activity]').first().waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[data-new]').count(), 0, 'nothing is "new" on first draw');
    // A guest rates while the owner is looking.
    const fresh = { id: 'rt9', stars: 2, comment: 'Cold fries.', issue: 'food_quality', created_at: new Date(OWNER_NOW + 60e3).toISOString(), recovery_status: null };
    await page.route('**/api/fn/getRestaurantDashboardData', (r) => r.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ restaurant: OWNER_RESTAURANT, ratings: [fresh, ...OWNER_RATINGS], tickets: OWNER_TICKETS, contacts: [] }) }));
    // Coming back to the tab re-reads the ratings (the minute timer does the same).
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('[data-activity="rt9"]').waitFor({ timeout: 5000 });
    assert.deepEqual(await page.locator('[data-activity]').evaluateAll((els) => els.map((e) => e.getAttribute('data-activity'))), ['rt9', 'rt1', 'rt2', 'rt3']);
    assert.equal(await page.locator('[data-activity="rt9"]').getAttribute('data-new'), 'true');
    assert.equal(await page.locator('[data-new]').count(), 1, 'only the new row moves');
    await page.getByRole('status').filter({ hasText: 'New rating: 2 of 5 stars' }).waitFor();
    // The page did not drop to a spinner or lose its place.
    await page.getByRole('heading', { name: 'Live Activity' }).first().waitFor();
  } finally { await context.close(); }
});

// ── BillTap 2.0 design system (Phase 1) ─────────────────────────────────────
//
// The brief's money rule, held in a browser: an action is never shown as done
// before the server answers. ConfirmDialog is the shared component every
// "Undo payment?" / "Delete group?" will use, so it is tested once here, on the
// internal /design-system page, against a stand-in server call that takes
// 1.2 seconds and can be told to refuse.

test('ConfirmDialog stays open and busy until the server answers, then closes', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/design-system`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Undo a payment' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.waitFor({ timeout: 15000 });
    // Focus starts on the safe answer.
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Keep it');
    await dialog.getByRole('button', { name: 'Undo payment' }).click();
    // Mid-request: still open, action busy, Cancel unavailable, Escape ignored.
    const action = page.getByTestId('confirm-dialog-action');
    assert.equal(await action.getAttribute('aria-busy'), 'true');
    assert.ok(await dialog.getByRole('button', { name: 'Keep it' }).isDisabled());
    await page.keyboard.press('Escape');
    assert.ok(await dialog.isVisible(), 'Escape closed the dialog mid-request');
    // Answered: closes, and only now is the result shown.
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
    await page.getByText('Confirmed by the (sample) server.').waitFor();
  } finally { await context.close(); }
});

test('ConfirmDialog keeps a refused action on screen with the reason, and can be cancelled', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/design-system`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Same, but the server refuses' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: 'Undo payment' }).click();
    await dialog.getByText('The server said no. Nothing was changed.').waitFor({ timeout: 5000 });
    assert.ok(await dialog.isVisible(), 'a refused action closed the dialog as if it had worked');
    assert.equal(await page.getByText('Confirmed by the (sample) server.').count(), 0);
    await dialog.getByRole('button', { name: 'Keep it' }).click();
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
  } finally { await context.close(); }
});

test('the 2.0 screen components: 44px targets, a working segmented control, and a field that announces its error', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/design-system`, { waitUntil: 'domcontentloaded' });
    const section = page.locator('section[aria-labelledby="ds-2"]');
    await section.waitFor({ timeout: 15000 });
    for (const b of await section.getByRole('button').all()) {
      const box = await b.boundingBox();
      assert.ok(box.height >= 44, `${await b.innerText() || await b.getAttribute('aria-label')} is ${box.height}px tall`);
    }
    const group = section.getByRole('group', { name: 'Billing interval' });
    assert.equal(await group.getByRole('button', { name: 'Monthly' }).getAttribute('aria-pressed'), 'true');
    await group.getByRole('button', { name: 'Yearly' }).click();
    assert.equal(await group.getByRole('button', { name: 'Yearly' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await group.getByRole('button', { name: 'Monthly' }).getAttribute('aria-pressed'), 'false');
    await section.getByTestId('ds-interval').getByText('Chosen: annual').waitFor();

    const amount = section.getByLabel('Amount');
    assert.equal(await amount.getAttribute('aria-invalid'), null);
    await amount.fill('abc');
    const err = section.getByRole('alert');
    await err.waitFor();
    assert.equal(await amount.getAttribute('aria-invalid'), 'true');
    assert.ok((await amount.getAttribute('aria-describedby')).includes(await err.getAttribute('id')), 'the error is tied to its field');
    const hint = section.getByLabel('What was it for?');
    assert.match(await hint.getAttribute('aria-describedby'), /-hint$/);
  } finally { await context.close(); }
});

test('Tabs and the dropdown menu work from the keyboard', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/design-system`, { waitUntil: 'domcontentloaded' });
    const open = page.getByRole('tab', { name: 'Open · 3' });
    await open.focus();
    // Radix moves focus on the next tick, and a tab activates when it gets
    // focus, so wait for the selection rather than reading it on the same one.
    await page.keyboard.press('ArrowRight');
    await page.locator('[role="tab"][aria-selected="true"]', { hasText: 'Handling · 1' }).waitFor({ timeout: 3000 });
    await page.getByText('One guest is being looked after.').waitFor();

    const trigger = page.getByRole('button', { name: 'More actions for this guest' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Mark recovered' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'More actions for this guest', 'focus did not return to the trigger');
  } finally { await context.close(); }
});
