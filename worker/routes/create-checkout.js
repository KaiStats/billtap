/**
 * POST /api/create-checkout
 *
 * Opens a Stripe Checkout session for the $149/mo subscription and returns its
 * URL. The browser redirects there; Stripe handles the card, so no payment
 * details ever touch this app.
 *
 * Bindings:
 *   STRIPE_SECRET_KEY   required
 *   STRIPE_PRICE_ID     required — the recurring $149/mo price
 *   PUBLIC_BASE_URL     optional, defaults to the request's own origin
 */
import { json, clean, EMAIL_RE } from '../lib/email.js';
import { currentUser, serviceRole } from '../lib/data.js';

import { fetchWithTimeout, TIMEOUTS } from '../lib/http.js';
import { tierById } from '../../shared/finance.js';
import { roomPriceId } from '../lib/rooms.js';

/** The "30 days free, no credit card" every page, flyer and script promises. */
export const TRIAL_DAYS = 30;

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  let restaurantId = clean(body.restaurant_id, 64);
  const email = clean(body.email, 200).toLowerCase();
  if (!restaurantId) return json({ error: 'restaurant_id is required' }, 400);

  /**
   * Who this checkout is for, answered by the session and never by the body.
   *
   * ── What taking it from the body allowed ────────────────────────────────
   *
   * This route accepted any restaurant_id from anyone, and verify-checkout
   * writes the resulting plan onto whatever Stripe's client_reference_id names.
   * That was described here as merely loose — "the worst a stranger can do is
   * pay for somebody else's subscription" — and that reading was wrong, because
   * the write does not only set `plan`. It overwrites stripe_subscription_id
   * and billing_address too.
   *
   * So: find a restaurant's id, which is in URLs and API responses, start a
   * checkout naming it, pay the $149. That restaurant's row now points at *your*
   * subscription. Theirs is orphaned — still billing them, and no longer
   * reachable from anything in this app. Then cancel yours, and the webhook
   * writes `cancelled` onto their row and takes their QR codes off the tables.
   * $149 to cut a competitor off and leave them paying for it.
   *
   * The fix is the one create-pro-checkout was built with from the start and
   * whose header already explains why: a paid plan attaches to somebody, so the
   * question "who is this for" has to be answered by a verified session.
   *
   * Ownership is re-read here rather than trusted from the client, and the
   * refusal is deliberately the same shape for "no such restaurant" and "not
   * yours" — telling a stranger which ids exist is its own small leak.
   */
  const user = await currentUser(env, request);
  if (!user) return json({ error: 'Sign in first.', code: 'unauthorized' }, 401);

  let owned = await serviceRole(env).entity('Restaurant')
    .filter({ id: restaurantId }, { select: 'id,owner_id,plan,stripe_subscription_id,parent_restaurant_id' });
  if (!owned.length || String(owned[0].owner_id || '') !== String(user.id)) {
    console.error(`create-checkout: ${user.id} tried to pay for restaurant ${restaurantId}`);
    return json({ error: 'That restaurant is not on your account.', code: 'not_yours' }, 403);
  }
  // A room is billed on its main restaurant, so a checkout started while the
  // dashboard shows a room pays for the main restaurant instead; its rooms
  // then follow it (worker/lib/rooms.js). Ownership is checked again on the
  // main row.
  if (owned[0].parent_restaurant_id) {
    const parentId = String(owned[0].parent_restaurant_id);
    const main = await serviceRole(env).entity('Restaurant')
      .filter({ id: parentId }, { select: 'id,owner_id,plan,stripe_subscription_id,parent_restaurant_id' });
    if (!main.length || String(main[0].owner_id || '') !== String(user.id)) {
      return json({ error: 'That restaurant is not on your account.', code: 'not_yours' }, 403);
    }
    owned = main;
    restaurantId = parentId;
  }

  // A restaurant already paying must not open a second subscription: Stripe
  // would bill both, and the webhook would overwrite stripe_subscription_id so
  // the first one keeps charging with nothing pointing at it. Plan changes for
  // a live subscriber go through us until self-serve upgrades exist.
  if (['active', 'past_due'].includes(owned[0].plan) && owned[0].stripe_subscription_id) {
    return json({ error: 'This restaurant already has a plan. Email hello@billtap.app to change it.', code: 'already_subscribed' }, 409);
  }

  // Which plan. Absent means the original $149 Guest Recovery plan, so every
  // existing caller behaves exactly as before.
  const tier = tierById(body.tier ?? 'guest_recovery');
  if (!tier) return json({ error: 'Unknown plan' }, 400);

  const key = env.STRIPE_SECRET_KEY;
  const price = env[tier.env];
  if (!key || !price) {
    /**
     * Name the one that is missing.
     *
     * "or" was accurate and useless: a secret can exist with an empty value,
     * so the dashboard shows both bindings present while one of them is a
     * blank string, and this message sent whoever was debugging it to check
     * two things that both looked fine. worker/lib/data.js already argues this
     * — a log saying only "misconfigured" costs an operator the evening it
     * takes to work out which one.
     *
     * The names go to the log, never to the response: which of our bindings is
     * unset is not a caller's business.
     */
    const missing = [!key && 'STRIPE_SECRET_KEY', !price && tier.env].filter(Boolean);
    console.error(`create-checkout: not configured — ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} empty or unset`);
    return json({ error: 'Billing is not configured yet.' }, 503);
  }

  const origin = env.PUBLIC_BASE_URL || new URL(request.url).origin;

  // Stripe's API is form-encoded, so this is a plain fetch — no SDK needed,
  // which keeps the Worker bundle small and avoids Node-only dependencies.
  const params = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': price,
    'line_items[0][quantity]': '1',
    client_reference_id: restaurantId,
    success_url: `${origin}/restaurant-dashboard?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/restaurant-dashboard?checkout=cancelled`,
    'subscription_data[metadata][restaurant_id]': restaurantId,
    // Read back by the webhook and verify-checkout to switch on the modules
    // this plan pays for.
    'subscription_data[metadata][tier]': tier.id,
    'metadata[tier]': tier.id,
    allow_promotion_codes: 'true',

    // Collect the billing address.
    //
    // Not cosmetic. Economic nexus is measured per state, and until this line
    // existed the state was captured nowhere — not on the Restaurant row, not
    // on the lead, and not in Stripe, because Checkout only asks for what the
    // card network requires. The customer list could not be broken down by
    // state at all, so the question "where do we have nexus" had no answer that
    // could be computed from anything.
    //
    // Retroactive only from here. Every subscription created before this ships
    // has no address on it, and Stripe cannot invent one — see
    // scripts/nexus-report.mjs, which reports those separately rather than
    // treating an unknown state as no exposure.
    billing_address_collection: 'required',

    /**
     * ── Why customer_update is NOT here ─────────────────────────────────────
     *
     * It used to be: `customer_update[address]` and `customer_update[name]`,
     * both 'auto', to keep the address on the Customer rather than only on the
     * expiring session. Stripe refuses that combination outright —
     *
     *   400  `customer_update` can only be used with `customer`.
     *
     * — because customer_update tells Stripe how to update an *existing*
     * customer, and this route never passes one: it hands over
     * `customer_email` and lets Checkout create the customer itself.
     *
     * So every restaurant checkout has been a 400 since that line was added.
     * The route answered "Could not start checkout" and nothing said why,
     * because the response body was logged but the log was never read — the
     * same shape of silent failure the header of worker/lib/base44.js
     * describes.
     *
     * Nothing is lost by removing it. In subscription mode Stripe creates the
     * Customer and saves the collected address onto it; customer_update was
     * only ever needed for a customer that already existed. The nexus report
     * reads it back through verify-checkout, which takes it from
     * `customer.address` or `customer_details.address` — both still populated
     * by billing_address_collection above.
     */
  });
  if (EMAIL_RE.test(email)) params.set('customer_email', email);

  /**
   * The free trial, and no card for it.
   *
   * Checkout grants a trial only when the session asks for one; a trial set up
   * on the price in the Dashboard is not applied. This route never asked, so
   * every restaurant checkout charged $149 on the spot and demanded a card
   * while everything we print says 30 days free, no credit card.
   *
   * Once per restaurant: one that has had a subscription before (stripe_
   * subscription_id survives cancelling) pays from day one, so cancel and
   * re-subscribe cannot farm free months. Without a card, the subscription
   * cancels at trial end unless one is added — the webhook already maps that
   * to cancelled, and `trialing` to active.
   */
  if (!owned[0].stripe_subscription_id) {
    params.set('subscription_data[trial_period_days]', String(TRIAL_DAYS));
    params.set('payment_method_collection', 'if_required');
    params.set('subscription_data[trial_settings][end_behavior][missing_payment_method]', 'cancel');
  }

  // Rooms added during the trial are billed from the first invoice: one $99
  // line per room, on the same subscription (worker/lib/rooms.js).
  const rooms = (await serviceRole(env).entity('Restaurant')
    .filter({ parent_restaurant_id: restaurantId }, { select: 'id,owner_id,parent_restaurant_id,demo' }))
    .filter((r) => r.parent_restaurant_id === restaurantId && !r.demo && String(r.owner_id || '') === String(user.id));
  if (rooms.length) {
    const roomPrice = roomPriceId(env);
    if (!roomPrice) {
      console.error('create-checkout: restaurant has rooms but STRIPE_ROOM_PRICE_ID is unset');
      return json({ error: 'Billing is not configured yet.' }, 503);
    }
    params.set('line_items[1][price]', roomPrice);
    params.set('line_items[1][quantity]', String(rooms.length));
  }

  try {
    const res = await fetchWithTimeout('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        // A double tap must not open two checkouts for one restaurant. Keyed
        // on the restaurant, the plan and the hour, as create-pro-checkout is:
        // a random key would be a new key every time and protect nothing.
        'Idempotency-Key': `rest-${restaurantId}-${tier.id}-${rooms.length}-${Math.floor(Date.now() / 3_600_000)}`,
      },
      body: params,
    }, TIMEOUTS.payment);

    const data = await res.json();
    if (!res.ok) {
      console.error('create-checkout: Stripe rejected', res.status, JSON.stringify(data));
      return json({ error: 'Could not start checkout.' }, 502);
    }
    return json({ ok: true, url: data.url });
  } catch (err) {
    console.error('create-checkout: Stripe request threw', err?.message);
    return json({ error: 'Could not start checkout.' }, 502);
  }
}
