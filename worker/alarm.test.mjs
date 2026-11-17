/**
 * Alarms reach Sentry, not just the log (independent audit: "make missing
 * rate-limit protection trigger an immediate operational alert").
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { raiseAlarm, buildAlarmEvent } from './lib/alarm.js';
import { rateLimit } from './lib/rate-limit.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

const DSN = 'https://pubkey@o1.ingest.sentry.io/42';

function capture() {
  const sent = [];
  const logged = [];
  globalThis.fetch = async (url, init) => {
    const [, , payload] = String(init.body).split('\n');
    sent.push({ url: String(url), event: JSON.parse(payload) });
    return new Response('{}', { status: 200 });
  };
  console.error = (line) => logged.push(String(line));
  return { sent, logged };
}

/** A sampler that admits each key once, like AUDIT_SAMPLER within one minute. */
function sampler() {
  const seen = new Set();
  return { limit: async ({ key }) => { const ok = !seen.has(key); seen.add(key); return { success: ok }; } };
}

test('an alarm is logged and sent to Sentry, grouped by alarm and key', async () => {
  const { sent, logged } = capture();
  const ok = await raiseAlarm({ SENTRY_DSN: DSN, ENVIRONMENT: 'production' },
    { alarm: 'rate_limiter_binding_missing', key: '/api/scan-receipt', severity: 'critical', effect: 'refused' });
  assert.equal(ok, true);
  assert.ok(logged.some((l) => l.includes('"alarm":"rate_limiter_binding_missing"')), 'the log line is kept');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://o1.ingest.sentry.io/api/42/envelope/');
  const e = sent[0].event;
  assert.equal(e.level, 'fatal');
  assert.deepEqual(e.fingerprint, ['alarm', 'rate_limiter_binding_missing', '/api/scan-receipt']);
  assert.equal(e.tags.alarm, 'rate_limiter_binding_missing');
  assert.equal(e.environment, 'production');
  assert.equal(e.extra.effect, 'refused');
});

test('a flood of the same alarm sends one event a minute, not one per request', async () => {
  const { sent } = capture();
  const env = { SENTRY_DSN: DSN, AUDIT_SAMPLER: sampler() };
  for (let i = 0; i < 50; i += 1) {
    await raiseAlarm(env, { alarm: 'rate_limiter_error', key: '/api/scan-receipt' });
  }
  await raiseAlarm(env, { alarm: 'rate_limiter_error', key: '/api/rating-alert' });
  assert.equal(sent.length, 2, 'one per alarm and key');
});

test('without a DSN nothing is sent, and the log line still is', async () => {
  const { sent, logged } = capture();
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  assert.equal(await raiseAlarm({}, { alarm: 'backup_unencrypted' }), false);
  assert.equal(sent.length, 0);
  assert.ok(logged.some((l) => l.includes('backup_unencrypted')));
});

test('a Sentry outage never throws out of an alarm', async () => {
  capture();
  globalThis.fetch = async () => { throw new Error('sentry down'); };
  assert.equal(await raiseAlarm({ SENTRY_DSN: DSN }, { alarm: 'turnstile_unavailable' }), false);
});

test('severity maps to a Sentry level', () => {
  assert.equal(buildAlarmEvent({ alarm: 'a', severity: 'critical' }).level, 'fatal');
  assert.equal(buildAlarmEvent({ alarm: 'a', severity: 'warning' }).level, 'warning');
  assert.equal(buildAlarmEvent({ alarm: 'a' }).level, 'error');
});

test('a missing limiter on a costly path now reaches Sentry', async () => {
  const { sent } = capture();
  const res = await rateLimit(
    new Request('https://billtap.app/api/scan-receipt', { method: 'POST' }),
    { SENTRY_DSN: DSN },
    '/api/scan-receipt',
  );
  assert.equal(res.status, 503);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event.tags.alarm, 'rate_limiter_binding_missing');
});

test('every protection alarm goes through raiseAlarm, not a bare log line', () => {
  const sources = {
    'worker/lib/rate-limit.js': ['rate_limiter_binding_missing', 'rate_limiter_error'],
    'worker/lib/budget.js': ['daily_budget_unavailable', 'daily_budget_exhausted'],
    'worker/lib/turnstile.js': ['turnstile_unavailable'],
    'worker/routes/nightly-backup.js': ['backup_unencrypted'],
    'worker/routes/stripe-webhook.js': ['paid_subscription_not_matched_to_an_account'],
  };
  for (const [file, alarms] of Object.entries(sources)) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    assert.match(src, /import \{ raiseAlarm \} from/, `${file} does not use raiseAlarm`);
    for (const a of alarms) {
      assert.ok(src.includes(`'${a}'`), `${file} lost the ${a} alarm`);
      assert.ok(!new RegExp(`console\\.error\\(JSON\\.stringify\\(\\{[^}]*alarm: '${a}'`).test(src),
        `${file} still logs ${a} without alerting`);
    }
  }
});
