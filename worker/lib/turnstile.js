/**
 * Cloudflare Turnstile verification for public endpoints that spend money.
 *
 * Turnstile proves a request came from a real browser that ran the challenge,
 * which per-address rate limits cannot: a script rotating addresses passes
 * every limit and fails here. Diners normally see nothing; the widget runs
 * invisibly and only asks for a tap when Cloudflare is unsure.
 *
 * Off until configured. With no TURNSTILE_SECRET_KEY the check passes, so this
 * can be deployed before the widget exists. Once the secret is set, the
 * browser build also needs VITE_TURNSTILE_SITE_KEY or every guarded request is
 * refused — set both together.
 *
 * The browser sends the token in the X-Turnstile-Token header (the scanner's
 * body is the raw image, so a header is the one place both callers share).
 *
 * Fails closed: an unreachable siteverify counts as a failed challenge.
 */
import { fetchWithTimeout } from './http.js';
import { raiseAlarm } from './alarm.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5_000;
export const TURNSTILE_HEADER = 'X-Turnstile-Token';
/**
 * Sent by a browser build that has no VITE_TURNSTILE_SITE_KEY, so the Worker
 * can tell "this build cannot get a token" from "this caller did not send
 * one". Only ever used to raise an alarm; it never admits a request.
 */
export const TURNSTILE_STATUS_HEADER = 'X-Turnstile-Status';

export function turnstileEnabled(env) {
  return Boolean(env?.TURNSTILE_SECRET_KEY);
}

/**
 * Resolves to null when the request may proceed, or to a short reason string
 * when it may not. Never throws.
 */
export async function checkTurnstile(request, env) {
  if (!turnstileEnabled(env)) return null;

  const token = request.headers.get(TURNSTILE_HEADER) || '';
  if (!token && request.headers.get(TURNSTILE_STATUS_HEADER) === 'no-site-key') {
    // The secret is set here and the site key is not set in the build, so
    // every scan and lead is being refused. Without this it looked like an
    // ordinary scan failure and the diner was offered "split evenly".
    await raiseAlarm(env, {
      alarm: 'turnstile_site_key_missing',
      severity: 'critical',
      effect: 'every guarded request refused — set VITE_TURNSTILE_SITE_KEY in the build, or unset TURNSTILE_SECRET_KEY',
    });
  }
  // Real tokens are well under 2,048 characters; anything longer is not one.
  if (!token || token.length > 2048) return 'missing_token';

  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);

  try {
    const res = await fetchWithTimeout(SITEVERIFY, { method: 'POST', body: form }, TIMEOUT_MS);
    if (!res.ok) {
      await raiseAlarm(env, { alarm: 'turnstile_unavailable', severity: 'critical', status: res.status, effect: 'refused' });
      return 'unavailable';
    }
    const outcome = await res.json();
    if (outcome?.success === true) return null;
    return 'rejected';
  } catch (error) {
    await raiseAlarm(env, { alarm: 'turnstile_unavailable', severity: 'critical', message: error?.message, effect: 'refused' });
    return 'unavailable';
  }
}

/** The refusal both guarded routes send. */
export function challengeFailed(json, reason) {
  return json({
    error: 'We could not confirm this request came from a browser. Please try again.',
    code: 'challenge_failed',
    reason,
  }, 403);
}
