/**
 * Rooms: list, add (with billing) and summarise the rooms of a restaurant.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { ACTIONS } from '../../lib/audit.js';
import { currentUser, serviceRole } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { roomPriceId, roomStats, setRoomQuantity } from '../../lib/rooms.js';
import { MAX_ROOMS } from './demo-model.js';
import { DEFAULT_RATING_THRESHOLD, DEFAULT_SERVICE_STYLE, mainFor, reserveSlug } from './restaurant-model.js';
import { NO_AUDIT, clean, readAll, recentRows } from './shared.js';

export const ROOM_HANDLERS = {
  /**
   * The demos this operator has up right now.
   *
   * So that a second call at the same restaurant, or a prospect who asks to see
   * it again an hour later, does not mean creating a second page. Filtered to
   * unexpired here rather than trusting the cleanup job to have run: the job is
   * nightly, and a demo that expired at lunchtime should stop being offered at
   * lunchtime rather than at 09:30 tomorrow.
   */
  /**
   * The signed-in owner's rooms, for the dashboard's room switcher: the main
   * restaurant first, then its rooms. Demos are left out, as everywhere an
   * owner's own restaurant is resolved.
   */
  async listMyRooms({ env, request }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const svc = serviceRole(env);
    const owned = (await svc.entity('Restaurant').filter({ owner_id: user.id }, { order: 'created_date' }))
      .filter((row) => !row.demo);
    const rooms = [
      ...owned.filter((row) => !row.parent_restaurant_id),
      ...owned.filter((row) => row.parent_restaurant_id),
    ].map((row) => ({ id: row.id, name: row.name ?? '', slug: row.slug, main: !row.parent_restaurant_id }));
    return json({ rooms });
  },

  /**
   * Self-serve "Add a room". The room is a new restaurants row under the
   * owner's main restaurant, with its own slug and QR codes, and copies the
   * main restaurant's billing. On a paid subscription the $99/month room line
   * is set in Stripe first; if Stripe refuses, no room is created, so a room
   * is never free service. During the trial nothing is charged; checkout adds
   * the room lines when the owner subscribes (create-checkout).
   */
  async addRoom({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const roomName = clean(body?.name, 60);
    if (!roomName) return json({ error: 'Give the room a name, like "Patio" or "Downtown".' }, 400);

    const svc = serviceRole(env);
    const owned = (await svc.entity('Restaurant').filter({ owner_id: user.id }, { order: 'created_date' }))
      .filter((row) => !row.demo);
    const main = mainFor(owned, request);
    if (!main) return json({ error: 'Set up your restaurant first.', code: 'no_restaurant' }, 409);
    const countRooms = async () => (await svc.entity('Restaurant')
      .filter({ parent_restaurant_id: main.id }, { select: 'id,owner_id,parent_restaurant_id,demo' }))
      .filter((row) => row.parent_restaurant_id === main.id && !row.demo && String(row.owner_id || '') === String(user.id))
      .length;
    const rooms = await countRooms();
    if (rooms >= MAX_ROOMS) {
      return json({ error: `That's the most rooms we set up online. Email hello@billtap.app for more.`, code: 'too_many' }, 409);
    }

    // The web address first: nothing has been charged yet if it fails.
    const name = `${main.name || 'Restaurant'} – ${roomName}`.slice(0, 120);
    const slug = await reserveSlug(svc, name);
    if (!slug) return json({ error: 'Could not reserve a web address for that room. Try a different name.' }, 409);

    const paying = ['active', 'past_due'].includes(main.plan) && main.stripe_subscription_id;
    if (paying) {
      if (!roomPriceId(env)) {
        console.error('addRoom: STRIPE_ROOM_PRICE_ID is unset');
        return json({ error: 'Adding rooms is not switched on yet. Email hello@billtap.app.' }, 503);
      }
      const billed = await setRoomQuantity(env, main.stripe_subscription_id, rooms + 1);
      if (!billed.ok) return json({ error: 'Could not add the room to your billing. Nothing was charged.', code: 'billing_failed' }, 502);
    }

    let row = null;
    try {
      row = await svc.entity('Restaurant').create({
        name,
        slug,
        owner_id: user.id,
        parent_restaurant_id: main.id,
        alert_email: main.alert_email ?? null,
        service_style: main.service_style ?? DEFAULT_SERVICE_STYLE,
        rating_threshold: main.rating_threshold ?? DEFAULT_RATING_THRESHOLD,
        google_review_url: main.google_review_url ?? null,
        plan: main.plan ?? 'trial',
        trial_ends_at: main.trial_ends_at ?? null,
        current_period_end: main.current_period_end ?? null,
        stripe_subscription_id: main.stripe_subscription_id ?? null,
        modules: main.modules ?? null,
        created_at: Date.now(),
      });
    } catch (error) {
      console.error('addRoom: create failed', error?.message);
    }

    /**
     * Settle the bill on the rooms that actually exist, counted after this
     * request's own write. Two requests racing each set the line to the count
     * they read before creating; each then recounts after its create, and the
     * later recount sees both rooms, so the line ends at the true number. The
     * same recount undoes this request's charge when its room was not created.
     */
    let settled = { ok: true };
    if (paying) {
      const actual = await countRooms().catch(() => null);
      settled = actual === null ? { ok: false } : await setRoomQuantity(env, main.stripe_subscription_id, actual);
      if (!settled.ok) {
        console.error(`addRoom: room line on ${main.stripe_subscription_id} may not match the rooms of ${main.id}; fix it in Stripe`);
      }
    }

    if (!row) {
      return json({
        error: settled.ok
          ? 'Could not create the room. Nothing was charged.'
          : 'Could not create the room, and we could not confirm your bill was put back. Email hello@billtap.app and we will correct it.',
      }, 500);
    }

    await audit({
      action: ACTIONS.RESTAURANT_CREATED,
      restaurantId: row.id,
      actorUserId: user.id,
      detail: { slug, room_of: main.id },
    });
    return json({ room: { id: row.id, name: row.name, slug: row.slug }, billed: Boolean(paying) });
  },

  /**
   * The all-rooms view: last 30 days for the main restaurant and each room,
   * plus totals. Only the signed-in owner's own non-demo rows.
   */
  async getRoomsSummary({ env, request }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const svc = serviceRole(env);
    const owned = (await svc.entity('Restaurant').filter({ owner_id: user.id }, { order: 'created_date' }))
      .filter((row) => !row.demo);
    const main = mainFor(owned, request);
    if (!main) return json({ rooms: [], totals: null, paying: false });
    const family = [main, ...owned.filter((row) => row.parent_restaurant_id === main.id)];
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const rooms = [];
    for (const r of family) {
      // The window is applied in the database, so a restaurant with a long
      // history never pushes its recent ratings past the page limit.
      const rows = svc.queryOperators
        ? await recentRows(svc, 'GuestRating', r.id, since)
        : (await readAll(svc, 'GuestRating', r.id)).rows;
      rooms.push({ id: r.id, name: r.name ?? '', main: r.id === main.id, ...roomStats(r, rows) });
    }
    const n = rooms.reduce((t, r) => t + r.ratings, 0);
    const stars = rooms.reduce((t, r) => t + r.stars, 0);
    const totals = {
      ratings: n,
      average: n ? Math.round((stars / n) * 10) / 10 : null,
      low: rooms.reduce((t, r) => t + r.low, 0),
      google: rooms.reduce((t, r) => t + r.google, 0),
    };
    // Whether adding a room charges now, decided the same way addRoom decides it,
    // so the panel's warning always matches what the server will do.
    const paying = ['active', 'past_due'].includes(main.plan) && Boolean(main.stripe_subscription_id);
    return json({ rooms, totals, paying });
  },
};
