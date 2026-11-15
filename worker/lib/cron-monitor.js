/**
 * Sentry Cron Monitors for the scheduled jobs.
 *
 * Before this, a scheduled job that failed was visible only if someone looked
 * at Cloudflare's logs, and a job that never ran at all (a trigger removed, a
 * deploy that dropped the schedule) was not visible anywhere. A cron monitor
 * catches both: Sentry expects a check-in on schedule, and alerts on an
 * "error" check-in or on a missed one.
 *
 * Each run sends "in_progress" when it starts and "ok" or "error" when it
 * ends. The first check-in carries monitor_config, so Sentry creates the
 * monitor itself; there is nothing to set up by hand beyond alert rules.
 *
 * Uses SENTRY_DSN, the same secret error reporting uses. With no DSN this
 * does nothing. A failed check-in never affects the job.
 */
import { parseDsn } from './report.js';
import { fetchWithTimeout } from './http.js';

/** A check-in must never hold a job open. */
const CHECKIN_TIMEOUT_MS = 5_000;

/** Margin before a late check-in counts as missed, and the longest a run may take, in minutes. */
const CHECKIN_MARGIN_MIN = 10;
const MAX_RUNTIME_MIN = 15;

function checkInId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether a job's own summary says it failed. Some jobs report failure in
 * their return value rather than by throwing, so that one bad row does not
 * abort the rest; the monitor still has to hear about it.
 */
export function summaryFailed(summary) {
  if (!summary || typeof summary !== 'object') return false;
  const { failed } = summary;
  if (typeof failed === 'string') return failed.length > 0;
  if (typeof failed === 'number') return failed > 0;
  if (Array.isArray(failed)) return failed.length > 0;
  return false;
}

export function buildCheckInEnvelope({ dsn, id, slug, status, schedule, environment, durationSec }) {
  const header = JSON.stringify({ sent_at: new Date().toISOString(), dsn });
  const item = JSON.stringify({ type: 'check_in' });
  const payload = {
    check_in_id: id,
    monitor_slug: slug,
    status,
    environment: environment || 'production',
    ...(durationSec !== undefined ? { duration: durationSec } : {}),
    monitor_config: {
      schedule: { type: 'crontab', value: schedule },
      checkin_margin: CHECKIN_MARGIN_MIN,
      max_runtime: MAX_RUNTIME_MIN,
      timezone: 'Etc/UTC',
    },
  };
  return `${header}\n${item}\n${JSON.stringify(payload)}`;
}

async function send(env, fields) {
  const parsed = parseDsn(env?.SENTRY_DSN);
  if (!parsed) return false;
  try {
    const res = await fetchWithTimeout(parsed.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=billtap-worker/1.0, sentry_key=${parsed.key}`,
      },
      body: buildCheckInEnvelope({ dsn: env.SENTRY_DSN, environment: env.ENVIRONMENT, ...fields }),
    }, CHECKIN_TIMEOUT_MS);
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Runs `job` between an in_progress and a final check-in. Resolves or rejects
 * exactly as `job` does, so existing logging and error reporting are unchanged.
 *
 * @template T
 * @param {any} env
 * @param {{ slug: string, schedule: string }} monitor
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
export async function withCheckIn(env, { slug, schedule }, job) {
  const id = checkInId();
  const started = Date.now();
  await send(env, { id, slug, schedule, status: 'in_progress' });
  try {
    const summary = await job();
    await send(env, {
      id, slug, schedule,
      status: summaryFailed(summary) ? 'error' : 'ok',
      durationSec: (Date.now() - started) / 1000,
    });
    return summary;
  } catch (error) {
    await send(env, { id, slug, schedule, status: 'error', durationSec: (Date.now() - started) / 1000 });
    throw error;
  }
}
