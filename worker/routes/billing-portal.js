/**
 * POST /api/billing-portal
 *
 * Opens a Stripe customer portal session for the signed-in owner's restaurant
 * and returns its URL, so an owner can cancel, change card or download
 * invoices without emailing us. Stripe hosts the page; cancellation comes back
 * through the existing webhook (customer.subscription.updated / .deleted).
 *
 * The customer is read from the subscription at Stripe rather than from the
 * restaurants row: restaurant checkouts never wrote stripe_customer_id there,
 * but every paying row has stripe_subscription_id.
 *
 * `{ scope: "pro" }` opens the same portal for the caller's own diner Pro
 * subscription instead. Pro could be bought in two taps and cancelled only by
 * emailing us or deleting the account. The customer comes from the caller's
 * own profile row, never from the body, so there is no id to tamper with.
 *
 * Bindings:
 *   STRIPE_SECRET_KEY   required
 *   PUBLIC_BASE_URL     optional, defaults to the request's own origin
 */
import { json } from '../lib/email.js';
import { currentUser, serviceRole } from '../lib/data.js';
import { fetchWithTimeout, TIMEOUTS } from '../lib/http.js';

const SELECT = 'id,owner_id,stripe_subscription_id,parent_restaurant_id';

export async function onRequestPost({ request, env }) {
  const user = await currentUser(env, request);
  if (!user) return json({ error: 'Sign in first.', code: 'unauthorized' }, 401);

  let body = {};
  try { body = await request.json(); } catch { /* empty body is fine */ }
  if (body.scope === 'pro') return proPortal({ request, env, user });

  const restaurantId = typeof body.restaurant_id === 'string' ? body.restaurant_id.slice(0, 64) : '';
  if (!restaurantId) return json({ error: 'restaurant_id is required' }, 400);

  const svc = serviceRole(env).entity('Restaurant');
  let rows = await svc.filter({ id: restaurantId }, { select: SELECT });
  const mine = (r) => r && String(r.owner_id || '') === String(user.id);
  if (!mine(rows[0])) return json({ error: 'That restaurant is not on your account.', code: 'not_yours' }, 403);

  // A room is billed on its main restaurant (see create-checkout).
  if (rows[0].parent_restaurant_id) {
    rows = await svc.filter({ id: String(rows[0].parent_restaurant_id) }, { select: SELECT });
    if (!mine(rows[0])) return json({ error: 'That restaurant is not on your account.', code: 'not_yours' }, 403);
  }

  const subId = rows[0].stripe_subscription_id;
  if (!subId) return json({ error: 'No subscription to manage yet.', code: 'no_subscription' }, 409);

  const key = env.STRIPE_SECRET_KEY;
  if (!key) {
    console.error('billing-portal: not configured — STRIPE_SECRET_KEY is empty or unset');
    return json({ error: 'Billing is not configured yet.' }, 503);
  }
  const auth = { Authorization: `Bearer ${key}` };

  try {
    const subRes = await fetchWithTimeout(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
      { headers: auth }, TIMEOUTS.payment);
    const sub = await subRes.json();
    const customer = typeof sub?.customer === 'string' ? sub.customer : sub?.customer?.id;
    if (!subRes.ok || !customer) {
      console.error('billing-portal: subscription lookup failed', subRes.status, JSON.stringify(sub?.error || {}));
      return json({ error: 'Could not open billing.' }, 502);
    }

    return await openPortal({ request, env, auth, customer, returnPath: '/restaurant-dashboard' });
  } catch (err) {
    console.error('billing-portal: Stripe request threw', err?.message);
    return json({ error: 'Could not open billing.' }, 502);
  }
}

/** Creates the portal session and answers with its URL. Throws on a network failure. */
async function openPortal({ request, env, auth, customer, returnPath }) {
  const origin = env.PUBLIC_BASE_URL || new URL(request.url).origin;
  const res = await fetchWithTimeout('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ customer, return_url: `${origin}${returnPath}` }),
  }, TIMEOUTS.payment);
  const data = await res.json();
  if (!res.ok || !data.url) {
    console.error('billing-portal: Stripe rejected', res.status, JSON.stringify(data?.error || {}));
    return json({ error: 'Could not open billing.' }, 502);
  }
  return json({ ok: true, url: data.url });
}

/** The caller's own Pro subscription. create-pro-checkout writes stripe_customer_id. */
async function proPortal({ request, env, user }) {
  let profile;
  try {
    const rows = await serviceRole(env).entity('Profile')
      .filter({ id: user.id }, { select: 'id,stripe_customer_id' });
    profile = rows.find((r) => String(r.id) === String(user.id));
  } catch (err) {
    console.error('billing-portal: profile read failed', err?.message);
    return json({ error: 'Could not open billing.' }, 502);
  }
  const customer = typeof profile?.stripe_customer_id === 'string' ? profile.stripe_customer_id : '';
  if (!customer) return json({ error: 'No subscription to manage yet.', code: 'no_subscription' }, 409);

  const key = env.STRIPE_SECRET_KEY;
  if (!key) {
    console.error('billing-portal: not configured — STRIPE_SECRET_KEY is empty or unset');
    return json({ error: 'Billing is not configured yet.' }, 503);
  }
  try {
    return await openPortal({ request, env, auth: { Authorization: `Bearer ${key}` }, customer, returnPath: '/profile' });
  } catch (err) {
    console.error('billing-portal: Stripe request threw', err?.message);
    return json({ error: 'Could not open billing.' }, 502);
  }
}
