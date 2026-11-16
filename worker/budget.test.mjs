/**
 * Daily global budget: counts across every caller and fails closed.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { consumeDailyBudget, capFor, BUDGETS } from './lib/budget.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'service' };

function quiet() { console.error = () => {}; }

test('caps default sensibly and accept a whole-number override', () => {
  assert.equal(capFor({}, 'scan'), 500);
  assert.equal(capFor({}, 'scan_backup'), 200);
  assert.equal(capFor({}, 'sms'), 100);
  assert.equal(capFor({ DAILY_SCAN_BUDGET: '25' }, 'scan'), 25);
  assert.equal(capFor({ DAILY_SMS_BUDGET: '0' }, 'sms'), 0);
  // Garbage falls back to the default rather than to "unlimited".
  assert.equal(capFor({ DAILY_SCAN_BUDGET: 'lots' }, 'scan'), 500);
  assert.equal(capFor({ DAILY_SCAN_BUDGET: '-3' }, 'scan'), 500);
  assert.throws(() => capFor({}, 'nope'));
});

test('asks the database with the bucket and the cap, as the service role', async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), init };
    return new Response('true', { status: 200 });
  };
  assert.equal(await consumeDailyBudget({ ...env, DAILY_SCAN_BUDGET: '42' }, 'scan'), true);
  assert.equal(seen.url, 'https://db.example/rest/v1/rpc/consume_daily_budget');
  assert.deepEqual(JSON.parse(seen.init.body), { p_bucket: 'scan', p_cap: 42 });
  assert.equal(seen.init.headers.Authorization, 'Bearer service');
});

test('an exhausted budget refuses', async () => {
  quiet();
  globalThis.fetch = async () => new Response('false', { status: 200 });
  assert.equal(await consumeDailyBudget(env, 'sms'), false);
});

test('fails closed when the function is missing (migration not applied)', async () => {
  quiet();
  globalThis.fetch = async () => new Response('{"code":"PGRST202"}', { status: 404 });
  assert.equal(await consumeDailyBudget(env, 'scan'), false);
});

test('fails closed when the database cannot be reached', async () => {
  quiet();
  globalThis.fetch = async () => { throw new Error('network down'); };
  assert.equal(await consumeDailyBudget(env, 'scan'), false);
});

test('fails closed on an answer that is not exactly true', async () => {
  quiet();
  globalThis.fetch = async () => new Response('"yes"', { status: 200 });
  assert.equal(await consumeDailyBudget(env, 'scan'), false);
});

test('with no database configured there is nothing to count against', async () => {
  quiet();
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  assert.equal(await consumeDailyBudget({}, 'scan'), true);
});

test('the migration defines the function the Worker calls, closed to guest roles', () => {
  const sql = readFileSync(join(ROOT, 'supabase/migrations/0032_daily_budget.sql'), 'utf8');
  assert.match(sql, /function public\.consume_daily_budget\(p_bucket text, p_cap integer\)/);
  assert.match(sql, /security definer/);
  assert.match(sql, /revoke all on function public\.consume_daily_budget\(text, integer\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.consume_daily_budget\(text, integer\) to service_role/);
  assert.match(sql, /enable row level security/);
  // Every bucket the Worker uses fits the table's check constraint.
  for (const bucket of Object.keys(BUDGETS)) assert.match(bucket, /^[a-z_]{1,32}$/);
});

test('the scanner and the SMS alert both draw on the budget', () => {
  const scan = readFileSync(join(ROOT, 'worker/routes/scan-receipt.js'), 'utf8');
  assert.match(scan, /consumeDailyBudget\(env, 'scan'\)/);
  assert.equal((scan.match(/consumeDailyBudget\(env, 'scan_backup'\)/g) || []).length, 2,
    'both paths into the Claude fallback must be budgeted');
  const alert = readFileSync(join(ROOT, 'worker/routes/rating-alert.js'), 'utf8');
  assert.match(alert, /consumeDailyBudget\(env, 'sms'\)/);
});

test('a spent scan budget refuses before the model is called', async () => {
  quiet();
  const { onRequestPost } = await import('./routes/scan-receipt.js');
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/rpc/consume_daily_budget')) return new Response('false', { status: 200 });
    throw new Error(`unexpected call to ${url}`);
  };
  const res = await onRequestPost({
    request: new Request('https://billtap.app/api/scan-receipt', {
      method: 'POST',
      headers: { 'content-type': 'image/jpeg' },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    }),
    env: { ...env, GEMINI_API_KEY: 'g' },
  });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'busy');
  assert.ok(!calls.some((u) => u.includes('googleapis')), 'Gemini was called past the budget');
});
