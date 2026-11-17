/**
 * Operational alarms that reach a person, not just a log.
 *
 * The protections added after the November 2026 audits (rate limiting that
 * fails closed, the daily spend budget, Turnstile, backup encryption) each
 * logged a JSON line when they were down: `rate_limiter_binding_missing`,
 * `daily_budget_unavailable` and so on. A log line in Cloudflare is only seen
 * by someone already looking. The independent audit asked for "an immediate
 * operational alert" when protection is missing, so raiseAlarm also sends a
 * Sentry event, where the existing alert rules notify.
 *
 * - The log line is unchanged, so `wrangler tail` and log searches still work.
 * - Throttled to one Sentry event per alarm key per minute through the
 *   AUDIT_SAMPLER binding (a fail-closed endpoint under attack would otherwise
 *   send one event per refused request). Without the binding, every alarm is sent.
 * - Each alarm groups into its own Sentry issue (fingerprint = alarm name +
 *   key), so a missing limiter on /api/scan-receipt is one issue, not thousands.
 * - Awaited with a short deadline: a Worker may cancel an un-awaited fetch once
 *   the response is sent, and these fire on paths that are already failing.
 * - Never throws. An alarm must not become the outage.
 */
import { parseDsn, buildEnvelope } from './report.js';
import { fetchWithTimeout } from './http.js';

const SEND_TIMEOUT_MS = 3_000;

const LEVELS = { critical: 'fatal', error: 'error', warning: 'warning', info: 'info' };

function eventId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** True the first time this key is seen in the current minute. */
async function firstThisMinute(env, key) {
  const sampler = env?.AUDIT_SAMPLER;
  if (!sampler) return true;
  try {
    const { success } = await sampler.limit({ key });
    return success;
  } catch {
    return true;
  }
}

export function buildAlarmEvent({ alarm, severity = 'error', key = '', fields = {}, environment, release }) {
  return {
    event_id: eventId(),
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: LEVELS[severity] || 'error',
    logger: 'worker.alarm',
    environment: environment || 'unknown',
    ...(release ? { release } : {}),
    message: { formatted: key ? `${alarm} (${key})` : alarm },
    fingerprint: ['alarm', alarm, key || '-'],
    tags: { alarm, severity, ...(key ? { alarm_key: String(key).slice(0, 200) } : {}) },
    extra: fields,
  };
}

/**
 * Logs the alarm and, at most once a minute per alarm and key, sends it to
 * Sentry. Resolves to true when an event was sent.
 *
 * @param {any} env
 * @param {{ alarm: string, severity?: 'critical'|'error'|'warning'|'info', key?: string, [field: string]: any }} details
 */
export async function raiseAlarm(env, { alarm, severity = 'error', key = '', ...fields }) {
  console.error(JSON.stringify({ at: new Date().toISOString(), alarm, severity, ...(key ? { key } : {}), ...fields }));

  const parsed = parseDsn(env?.SENTRY_DSN);
  if (!parsed) return false;
  try {
    if (!(await firstThisMinute(env, `alarm:${alarm}:${key}`))) return false;
    const event = buildAlarmEvent({
      alarm, severity, key, fields, environment: env.ENVIRONMENT, release: env.SENTRY_RELEASE,
    });
    const res = await fetchWithTimeout(parsed.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=billtap-worker/1.0, sentry_key=${parsed.key}`,
      },
      body: buildEnvelope({ dsn: env.SENTRY_DSN, event }),
    }, SEND_TIMEOUT_MS);
    return res.ok;
  } catch {
    return false;
  }
}
