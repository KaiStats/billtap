/**
 * Turnstile in front of the scanner and the lead form.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTurnstile, TURNSTILE_HEADER, TURNSTILE_STATUS_HEADER } from './lib/turnstile.js';
import { onRequestPost as scan } from './routes/scan-receipt.js';
import { onRequestPost as lead } from './routes/restaurant-lead.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

const ON = { TURNSTILE_SECRET_KEY: 'secret' };
const req = (headers = {}) => new Request('https://billtap.app/api/scan-receipt', { method: 'POST', headers });

test('off until the secret is set: nothing is called, everything passes', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  assert.equal(await checkTurnstile(req(), {}), null);
});

test('on: a request with no token is refused without calling Cloudflare', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  assert.equal(await checkTurnstile(req(), ON), 'missing_token');
});

test('on: a valid token passes, and Cloudflare is given the secret, token and address', async () => {
  let form;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    form = init.body;
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
  const result = await checkTurnstile(req({ [TURNSTILE_HEADER]: 'tok', 'CF-Connecting-IP': '203.0.113.5' }), ON);
  assert.equal(result, null);
  assert.equal(form.get('secret'), 'secret');
  assert.equal(form.get('response'), 'tok');
  assert.equal(form.get('remoteip'), '203.0.113.5');
});

test('on: a rejected token is refused', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ success: false }), { status: 200 });
  assert.equal(await checkTurnstile(req({ [TURNSTILE_HEADER]: 'tok' }), ON), 'rejected');
});

test('on: an unreachable siteverify fails closed', async () => {
  console.error = () => {};
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.equal(await checkTurnstile(req({ [TURNSTILE_HEADER]: 'tok' }), ON), 'unavailable');
});

test('the scanner refuses a failed challenge before any model or budget is touched', async () => {
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); throw new Error('nothing should be called'); };
  const res = await scan({
    request: new Request('https://billtap.app/api/scan-receipt', {
      method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Uint8Array([1, 2, 3]),
    }),
    env: { ...ON, GEMINI_API_KEY: 'g', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 's' },
  });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'challenge_failed');
  assert.deepEqual(calls, []);
});

test('the lead form refuses a failed challenge before any email is sent', async () => {
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); throw new Error('nothing should be called'); };
  const res = await lead({
    request: new Request('https://billtap.app/api/restaurant-lead', {
      method: 'POST', body: JSON.stringify({ restaurant_name: 'Joe', email: 'joe@example.com' }),
    }),
    env: ON,
  });
  assert.equal(res.status, 403);
  assert.deepEqual(calls, []);
});

test('both browser callers attach the token, and the CSP allows only the Turnstile frame', () => {
  const scanPage = readFileSync(join(ROOT, 'src/pages/NewReceipt.jsx'), 'utf8');
  const leadPage = readFileSync(join(ROOT, 'src/pages/Restaurants.jsx'), 'utf8');
  assert.match(scanPage, /"\/api\/scan-receipt"[\s\S]{0,200}turnstileHeaders\(\)/);
  assert.match(leadPage, /"\/api\/restaurant-lead"[\s\S]{0,200}turnstileHeaders\(\)/);
  // A failed challenge on the scanner still offers "split evenly instead".
  assert.match(scanPage, /challenge_failed/);
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /frame-src https:\/\/challenges\.cloudflare\.com;/);
});

// ── The secret is set but the browser build has no site key ────────────────
//
// Then every scan and lead arrives with no token and is refused, and nothing
// said why: the scanner just fell back to "split evenly". The Worker cannot
// see the build's variables, so a build without a site key says so in a
// header, and the Worker raises an alarm when it holds the secret. A forged
// header can only raise that alarm (once a minute); it never lets a request in.

function capture() {
  const lines = [];
  console.error = (line) => { lines.push(String(line)); };
  return lines;
}

test('on, with a build that has no site key: refused, and an alarm names the missing key', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  const lines = capture();
  const result = await checkTurnstile(req({ [TURNSTILE_STATUS_HEADER]: 'no-site-key' }), ON);
  assert.equal(result, 'missing_token', 'still refused');
  const alarm = lines.map((l) => { try { return JSON.parse(l); } catch { return {}; } })
    .find((l) => l.alarm === 'turnstile_site_key_missing');
  assert.ok(alarm, 'an alarm was raised');
  assert.equal(alarm.severity, 'critical');
  assert.match(alarm.effect, /VITE_TURNSTILE_SITE_KEY/);
});

test('on, a request with no token and no such header raises nothing', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  const lines = capture();
  assert.equal(await checkTurnstile(req(), ON), 'missing_token');
  assert.ok(!lines.some((l) => l.includes('turnstile_site_key_missing')), 'a script without a token is not a misconfiguration');
});

test('off, the header is ignored', async () => {
  const lines = capture();
  assert.equal(await checkTurnstile(req({ [TURNSTILE_STATUS_HEADER]: 'no-site-key' }), {}), null);
  assert.equal(lines.length, 0);
});

test('a browser build with no site key says so on every guarded request', async () => {
  const client = await import('../src/lib/turnstile.js');
  assert.deepEqual(await client.turnstileHeaders(), { [TURNSTILE_STATUS_HEADER]: 'no-site-key' });
  assert.equal(client.TURNSTILE_STATUS_HEADER, TURNSTILE_STATUS_HEADER, 'both sides name the same header');
});
