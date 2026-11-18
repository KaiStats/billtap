/**
 * Is the yearly Pro price really a yearly Pro price?
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * STRIPE_PRO_ANNUAL_PRICE_ID is pasted by hand into a Worker secret, and on the
 * day yearly Pro launched it was set three times before it was right: first to
 * a price that billed $29.99 every MONTH, then to a one-time $29.99 that never
 * renews, and only then to the real $29.99-a-year price. Nothing checked. The
 * pricing card shows "$29.99 / year" whenever the secret is set, and checkout
 * sends whatever id the secret holds straight to Stripe, so the first mistake
 * would have signed somebody up at twelve times the price they were shown.
 *
 * So the price is asked about before it is offered. The pricing card shows the
 * yearly toggle, and create-pro-checkout sells yearly, only when Stripe says the
 * configured price is active, recurring, every one year, in US dollars, and
 * exactly the amount the page prints. Anything else, including Stripe being
 * unreachable, hides yearly rather than risk it: monthly Pro is unaffected, and
 * a missing toggle costs one sale where a wrong price costs a refund, a
 * chargeback and somebody's trust.
 *
 * A misconfigured price raises an alarm (worker/lib/alarm.js) so it is noticed
 * by a person and not only by its absence from the page.
 */
import { raiseAlarm } from './alarm.js';
import { fetchWithTimeout } from './http.js';

/** What the pricing page promises. Change this and src/pages/Landing.jsx together. */
export const ANNUAL_PRICE = Object.freeze({ unit_amount: 2999, currency: 'usd', interval: 'year', interval_count: 1 });

/**
 * Why `price` is not the yearly Pro price, or null when it is.
 * @param {any} price a Stripe Price object
 * @returns {string|null}
 */
export function annualPriceProblem(price) {
  if (!price || price.object !== 'price') return 'not a Stripe price';
  if (!price.active) return 'price is archived';
  if (price.type !== 'recurring' || !price.recurring) return 'price is one-time, not recurring';
  if (price.recurring.interval !== ANNUAL_PRICE.interval || Number(price.recurring.interval_count || 1) !== ANNUAL_PRICE.interval_count) {
    return `price bills every ${price.recurring.interval_count || 1} ${price.recurring.interval}, not every year`;
  }
  if (price.recurring.usage_type && price.recurring.usage_type !== 'licensed') return 'price is metered';
  if (price.currency !== ANNUAL_PRICE.currency) return `price is in ${price.currency}, not usd`;
  if (price.billing_scheme && price.billing_scheme !== 'per_unit') return 'price is tiered';
  if (Number(price.unit_amount) !== ANNUAL_PRICE.unit_amount) {
    return `price is ${(Number(price.unit_amount) / 100).toFixed(2)}, not ${(ANNUAL_PRICE.unit_amount / 100).toFixed(2)}`;
  }
  return null;
}

/** Answers are cached per isolate: a good one for ten minutes, a bad one for one. */
const OK_TTL_MS = 10 * 60 * 1000;
const BAD_TTL_MS = 60 * 1000;
const cache = new Map();

/** Only for tests. */
export function clearAnnualPriceCache() {
  cache.clear();
}

/**
 * Whether yearly Pro may be offered and sold right now.
 * @returns {Promise<{ ok: boolean, reason?: string }>}
 */
export async function verifyAnnualPrice(env, now = Date.now()) {
  const id = String(env?.STRIPE_PRO_ANNUAL_PRICE_ID || '').trim();
  const key = env?.STRIPE_SECRET_KEY;
  if (!id) return { ok: false, reason: 'STRIPE_PRO_ANNUAL_PRICE_ID is not set' };
  if (!key) return { ok: false, reason: 'STRIPE_SECRET_KEY is not set' };
  if (!/^price_[A-Za-z0-9]{8,64}$/.test(id)) return report(env, id, 'the secret is not a price id', now);

  const hit = cache.get(id);
  if (hit && now - hit.at < (hit.value.ok ? OK_TTL_MS : BAD_TTL_MS)) return hit.value;

  let price;
  try {
    const res = await fetchWithTimeout(`https://api.stripe.com/v1/prices/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${key}` },
    }, 5000);
    price = await res.json().catch(() => null);
    if (!res.ok) return remember(id, await report(env, id, `Stripe answered ${res.status}: ${price?.error?.message || 'no detail'}`, now), now);
  } catch (error) {
    // Unreachable is not misconfigured: no alarm, just hidden for a minute.
    console.error(JSON.stringify({ level: 'warn', check: 'pro_annual_price', id, message: error?.message }));
    return remember(id, { ok: false, reason: 'Stripe unreachable' }, now);
  }

  const problem = annualPriceProblem(price);
  if (problem) return remember(id, await report(env, id, problem, now), now);
  return remember(id, { ok: true }, now);
}

function remember(id, value, now) {
  cache.set(id, { at: now, value });
  return value;
}

async function report(env, id, reason, _now) {
  console.error(JSON.stringify({ level: 'error', check: 'pro_annual_price', id, reason }));
  try {
    await raiseAlarm(env, {
      alarm: 'pro_annual_price_invalid',
      severity: 'error',
      key: id,
      price_id: id,
      reason,
      effect: 'yearly Pro hidden and not sold until STRIPE_PRO_ANNUAL_PRICE_ID names an active $29.99/year price',
    });
  } catch { /* the log line above is the record */ }
  return { ok: false, reason };
}
