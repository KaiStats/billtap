/**
 * Daily global budget for actions that spend money at a provider.
 *
 * The rate limiter bounds each caller. It cannot bound the total: a caller
 * rotating addresses gets a fresh per-address budget each time. This module
 * bounds the total per UTC day, across every caller, by counting in Postgres
 * (migration 0032, `consume_daily_budget`), where the increment is atomic.
 *
 * Fails CLOSED. If the database cannot be reached, the function is missing,
 * or the answer is anything but `true`, the action is refused. The callers
 * all have a cheap way forward for the diner (split evenly; the alert still
 * goes by email), so refusing costs a convenience, not a bill.
 *
 * Caps come from Worker vars so they can be changed without a deploy of code:
 *
 *   DAILY_SCAN_BUDGET         Gemini receipt reads per day      (default 500)
 *   DAILY_SCAN_BACKUP_BUDGET  Claude fallback reads per day     (default 200)
 *   DAILY_SMS_BUDGET          Twilio low-rating texts per day   (default 100)
 *   DAILY_FINANCE_AI_BUDGET   Claude finance reads per day      (default 100)
 *
 * When Supabase is not configured at all (unit tests, a bare local run) there
 * is nothing to count against, and the check is skipped with a log line.
 * Production always has Supabase configured.
 */
import { fetchWithTimeout, TIMEOUTS } from './http.js';
import { raiseAlarm } from './alarm.js';

export const BUDGETS = {
  scan: { envVar: 'DAILY_SCAN_BUDGET', fallback: 500 },
  scan_backup: { envVar: 'DAILY_SCAN_BACKUP_BUDGET', fallback: 200 },
  // Push messages to phones (worker/routes/fn/group-push.js). Free to send,
  // but bounded so a loop cannot flood anyone's phone or the push services.
  push: { envVar: 'DAILY_PUSH_BUDGET', fallback: 5000 },
  sms: { envVar: 'DAILY_SMS_BUDGET', fallback: 100 },
  // Document reads and combined insights, across every restaurant. An owner
  // uses a handful a month (one P&L, one payroll, one insight); 100 a day is
  // room for dozens of restaurants onboarding at once.
  finance_ai: { envVar: 'DAILY_FINANCE_AI_BUDGET', fallback: 100 },
  // Group reminder emails: confirmations plus the weekly sends, across every
  // group. Each group member gets at most one a week, so 500 a day is a few
  // thousand opted-in people before it binds.
  group_reminders: { envVar: 'DAILY_GROUP_REMINDER_BUDGET', fallback: 500 },
};

/** The cap for a bucket: the Worker var when it is a whole number >= 0, else the default. */
export function capFor(env, bucket) {
  const spec = BUDGETS[bucket];
  if (!spec) throw new Error(`unknown budget bucket: ${bucket}`);
  const raw = env?.[spec.envVar];
  if (raw === undefined || raw === null || raw === '') return spec.fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : spec.fallback;
}

/** Logged, and sent to Sentry once a minute per bucket (worker/lib/alarm.js). */
function alarm(env, fields) {
  return raiseAlarm(env, { key: fields.bucket, ...fields });
}

/**
 * Takes one unit from today's budget. Resolves to true when the action may
 * proceed, false when it must not. Never throws.
 */
export async function consumeDailyBudget(env, bucket) {
  const cap = capFor(env, bucket);

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) {
    console.error(JSON.stringify({ at: new Date().toISOString(), alarm: 'daily_budget_not_configured', bucket, effect: 'not counted' }));
    return true;
  }

  try {
    const res = await fetchWithTimeout(
      `${env.SUPABASE_URL}/rest/v1/rpc/consume_daily_budget`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({ p_bucket: bucket, p_cap: cap }),
      },
      TIMEOUTS.database,
    );
    if (!res.ok) {
      await alarm(env, {
        alarm: 'daily_budget_unavailable',
        severity: 'critical',
        bucket,
        status: res.status,
        effect: 'refused (fail closed) — is migration 0032 applied?',
      });
      return false;
    }
    const allowed = (await res.json()) === true;
    if (!allowed) {
      await alarm(env, { alarm: 'daily_budget_exhausted', severity: 'warning', bucket, cap });
    }
    return allowed;
  } catch (error) {
    await alarm(env, {
      alarm: 'daily_budget_unavailable',
      severity: 'critical',
      bucket,
      message: error?.message,
      effect: 'refused (fail closed)',
    });
    return false;
  }
}
