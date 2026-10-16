/**
 * Multi-room billing: a room's plan follows its main restaurant.
 *
 * Billing (Stripe checkout, the webhook, the nightly reconcile) only ever
 * writes the main row. Each room is its own restaurants row so that every
 * per-row check (entitlement, alerts, the guest page) keeps working without
 * knowing rooms exist; this copies the billing fields down after each write.
 *
 * Never throws: a failure here must not undo or block the main restaurant's
 * own billing update. It is logged instead, and the next billing event or the
 * nightly reconcile tries again.
 */
const BILLING_FIELDS = ['plan', 'current_period_end', 'stripe_subscription_id', 'modules', 'trial_ends_at'];

export async function syncRoomBilling(svc, parentId, patch) {
  if (!parentId || !patch) return 0;
  const fields = Object.fromEntries(BILLING_FIELDS.filter((f) => f in patch).map((f) => [f, patch[f]]));
  if (!Object.keys(fields).length) return 0;
  try {
    // Re-checked here as well as in the query: a billing write must only ever
    // reach this restaurant's own rooms, never the restaurant itself or another.
    const rooms = (await svc.entity('Restaurant').filter({ parent_restaurant_id: parentId }, { select: 'id,parent_restaurant_id' }))
      .filter((row) => row.parent_restaurant_id === parentId && row.id !== parentId);
    for (const room of rooms) await svc.entity('Restaurant').update(room.id, fields);
    return rooms.length;
  } catch (error) {
    console.error('rooms: could not copy billing to rooms of', parentId, error?.message);
    return 0;
  }
}

/**
 * The $99/month "BillTap Additional Room" price. STRIPE_ROOM_PRICE_ID wins when
 * set; otherwise the live price is used only with a live key, so a test-mode
 * key never sends a live price id to Stripe.
 */
export const LIVE_ROOM_PRICE = 'price_1UPrUKRiJY0jzqFsu53LL4Gp';

export function roomPriceId(env) {
  if (env.STRIPE_ROOM_PRICE_ID) return env.STRIPE_ROOM_PRICE_ID;
  return String(env.STRIPE_SECRET_KEY || '').startsWith('sk_live_') ? LIVE_ROOM_PRICE : null;
}

/**
 * Sets the room line on a subscription to exactly `count` rooms, prorated.
 * An absolute count rather than "+1", so a retry can never bill a room twice.
 * Returns { ok } or { ok: false, reason }; never throws.
 */
export async function setRoomQuantity(env, subscriptionId, count, fetcher = fetch) {
  const key = env.STRIPE_SECRET_KEY;
  const price = roomPriceId(env);
  if (!key || !price || !subscriptionId) return { ok: false, reason: 'not_configured' };
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' };
  try {
    const subRes = await fetcher(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, { headers });
    const sub = await subRes.json();
    if (!subRes.ok) return { ok: false, reason: 'subscription_lookup' };
    const item = (sub?.items?.data || []).find((i) => i?.price?.id === price);
    let res;
    if (item && count <= 0) {
      res = await fetcher(`https://api.stripe.com/v1/subscription_items/${encodeURIComponent(item.id)}?proration_behavior=create_prorations`, { method: 'DELETE', headers });
    } else if (item) {
      res = await fetcher(`https://api.stripe.com/v1/subscription_items/${encodeURIComponent(item.id)}`, {
        method: 'POST', headers,
        body: new URLSearchParams({ quantity: String(count), proration_behavior: 'create_prorations' }),
      });
    } else if (count > 0) {
      res = await fetcher('https://api.stripe.com/v1/subscription_items', {
        method: 'POST', headers,
        body: new URLSearchParams({ subscription: subscriptionId, price, quantity: String(count), proration_behavior: 'create_prorations' }),
      });
    } else {
      return { ok: true };
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      console.error('rooms: Stripe refused the room quantity', res.status, JSON.stringify(data?.error || {}));
      return { ok: false, reason: 'stripe_rejected' };
    }
    return { ok: true };
  } catch (error) {
    console.error('rooms: Stripe request threw', error?.message);
    return { ok: false, reason: 'stripe_unreachable' };
  }
}

/**
 * Last-30-day numbers for one room, for the dashboard's all-rooms view. Pure.
 */
export function roomStats(restaurant, ratings, now = Date.now()) {
  const since = now - 30 * 24 * 60 * 60 * 1000;
  const recent = ratings.filter((g) => Number(g.created_at) >= since);
  const threshold = Number(restaurant.rating_threshold ?? 3);
  const avg = recent.length ? recent.reduce((n, g) => n + Number(g.stars || 0), 0) / recent.length : null;
  return {
    ratings: recent.length,
    stars: recent.reduce((n, g) => n + Number(g.stars || 0), 0),
    average: avg === null ? null : Math.round(avg * 10) / 10,
    low: recent.filter((g) => Number(g.stars) <= threshold).length,
    google: recent.filter((g) => g.routed_to_google).length,
  };
}
