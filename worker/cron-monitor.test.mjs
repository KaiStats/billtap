/**
 * Every scheduled job checks in with Sentry, so a failed or missed run alerts.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withCheckIn, summaryFailed, buildCheckInEnvelope } from './lib/cron-monitor.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const ENV = { SENTRY_DSN: 'https://pubkey@o1.ingest.sentry.io/42', ENVIRONMENT: 'production' };

function capture() {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const [, item, payload] = String(init.body).split('\n');
    sent.push({ url: String(url), item: JSON.parse(item), payload: JSON.parse(payload) });
    return new Response('{}', { status: 200 });
  };
  return sent;
}

test('a run that succeeds checks in twice with the same id: in_progress then ok', async () => {
  const sent = capture();
  const out = await withCheckIn(ENV, { slug: 'retention', schedule: '30 9 * * *' }, async () => ({ redacted: 3 }));
  assert.deepEqual(out, { redacted: 3 });
  assert.deepEqual(sent.map((s) => s.payload.status), ['in_progress', 'ok']);
  assert.equal(sent[0].payload.check_in_id, sent[1].payload.check_in_id);
  assert.equal(sent[0].url, 'https://o1.ingest.sentry.io/api/42/envelope/');
  assert.equal(sent[0].item.type, 'check_in');
  assert.deepEqual(sent[0].payload.monitor_config.schedule, { type: 'crontab', value: '30 9 * * *' });
  assert.equal(sent[1].payload.environment, 'production');
  assert.equal(typeof sent[1].payload.duration, 'number');
});

test('a run that throws checks in as error and still throws', async () => {
  const sent = capture();
  await assert.rejects(
    withCheckIn(ENV, { slug: 'nightly-backup', schedule: '0 9 * * *' }, async () => { throw new Error('boom'); }),
    /boom/,
  );
  assert.deepEqual(sent.map((s) => s.payload.status), ['in_progress', 'error']);
});

test('a run whose summary reports failure checks in as error', async () => {
  const sent = capture();
  await withCheckIn(ENV, { slug: 'reconcile-billing', schedule: '0 10 * * *' }, async () => ({ failed: 'stripe 500' }));
  assert.equal(sent[1].payload.status, 'error');
});

test('summary failure shapes used by the jobs', () => {
  assert.equal(summaryFailed({ failed: 'stripe down' }), true); // reconcile-billing
  assert.equal(summaryFailed({ ok: true, sent: 4, failed: 1 }), true); // monthly-report
  assert.equal(summaryFailed({ ok: true, sent: 4, failed: 0 }), false);
  assert.equal(summaryFailed({ failed: [] }), false);
  assert.equal(summaryFailed({ failed: ['Session'] }), true);
  assert.equal(summaryFailed(undefined), false); // nightly-backup returns nothing on success
});

test('with no DSN nothing is sent and the job still runs', async () => {
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  assert.equal(await withCheckIn({}, { slug: 'x', schedule: '0 9 * * *' }, async () => 7), 7);
});

test('a Sentry outage never fails the job', async () => {
  globalThis.fetch = async () => { throw new Error('sentry down'); };
  assert.equal(await withCheckIn(ENV, { slug: 'x', schedule: '0 9 * * *' }, async () => 'done'), 'done');
});

test('the envelope is three newline-separated JSON lines', () => {
  const body = buildCheckInEnvelope({ dsn: ENV.SENTRY_DSN, id: 'a'.repeat(32), slug: 's', status: 'ok', schedule: '0 9 * * *' });
  const lines = body.split('\n');
  assert.equal(lines.length, 3);
  for (const line of lines) JSON.parse(line);
});

test('every scheduled job is monitored, each on a schedule that is really in wrangler.jsonc', async () => {
  const index = readFileSync(join(ROOT, 'worker/index.js'), 'utf8');
  const wrangler = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');
  const mod = await import('./index.js');
  for (const [slug, constant] of [
    ['nightly-backup', 'BACKUP_CRON'],
    ['retention', 'RETENTION_CRON'],
    ['reconcile-billing', 'RECONCILE_CRON'],
    ['monthly-report', 'MONTHLY_REPORT_CRON'],
    ['group-reminders', 'GROUP_REMINDER_CRON'],
  ]) {
    assert.match(index, new RegExp(`withCheckIn\\(env, \\{ slug: '${slug}', schedule: ${constant} \\}`), `${slug} is not monitored`);
    assert.ok(wrangler.includes(`"${mod[constant]}"`), `${constant} (${mod[constant]}) is not in wrangler.jsonc`);
  }
});
