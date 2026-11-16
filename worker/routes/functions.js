/**
 * POST /api/fn/<name> — the Base44 functions, running here instead.
 *
 * Base44 blocks backend functions on this app's plan: every invoke answers
 * "Functions are blocked - app owner lacks backend functions capability". That
 * covers creating a split, joining one, verifying a QR, marking paid — so the
 * product could not perform a single core action while the marketing pages
 * rendered perfectly, because those are prerendered and touch no API.
 *
 * The bodies here are ports of base44/functions/<name>/entry.ts. Those files
 * stay in the repo: they are the reference, they still describe the intended
 * behaviour, and if the plan ever gains the capability they are what would run.
 * When you change behaviour, change both, or the next person will read the one
 * that is not executing.
 *
 * src/api/base44Client.js rewrites functions.invoke() to point at this route,
 * so every call site is unchanged and the SDK's { data } response shape is
 * preserved.
 */
import { ACTIONS, audit as recordAudit } from '../lib/audit.js';
import { currentUser, dataMisconfiguration, serviceRole } from '../lib/data.js';
import { json } from '../lib/email.js';
import { AppError, errorResponse, requestId } from '../lib/errors.js';
import { roomPriceId, roomStats, setRoomQuantity } from '../lib/rooms.js';
import { financeHandlers } from './finance.js';
import { MAX_ROOMS, demoName, demoRooms, demoSlug, demoTtlHours, demoView, isDemoOperator } from './fn/demo-model.js';
import { DEFAULT_RATING_THRESHOLD, DEFAULT_SERVICE_STYLE, findOrAdoptRestaurant, mainFor, ownerView, reserveSlug, serviceStyle } from './fn/restaurant-model.js';
import { RESTAURANT_HANDLERS } from './fn/restaurants.js';
import { NO_AUDIT, clean, readAll, recentRows } from './fn/shared.js';
import { SPLIT_HANDLERS } from './fn/splits.js';
import { deleteRestaurant } from './retention.js';

const HANDLERS = {
  ...SPLIT_HANDLERS,
  ...RESTAURANT_HANDLERS,
  /**
   * A live page with a prospect's restaurant name on it, in one call.
   *
   * ── What this replaces ────────────────────────────────────────────────────
   *
   * A row typed into the SQL editor the night before, which caps a day's
   * selling at the prospects somebody planned for and dies fourteen days later
   * without saying so — see supabase/migrations/0013 for the whole of that.
   *
   * ── Authorization is the part of this to get right ────────────────────────
   *
   * Creating one of these publishes a page bearing a real business's name, on
   * our domain, for a business that has agreed to nothing. A signed-in session
   * is not enough on its own: anyone can sign up. The allowlist is the actual
   * control — see demoOperators(), including why it is the one thing here that
   * fails closed.
   *
   * Rate limiting is by path, in worker/lib/rate-limit.js, where every other
   * metered endpoint in this app is listed. It is registered as a costly path:
   * ten a minute, which is generous for somebody typing a name at a table and
   * useless to anybody else.
   */
  async createDemoRestaurant({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!isDemoOperator(env, user)) {
      // Deliberately the same answer for "not on the list" and "there is no
      // list". Distinguishing them tells a caller which of the two he is
      // looking at, and neither is his business.
      return json({ error: 'Not allowed' }, 403);
    }

    const parsed = demoName(body?.name);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const roomList = demoRooms(body?.rooms);
    if (roomList.error) return json({ error: roomList.error }, 400);
    // A multi-room operator gets one page per room, each named
    // "<restaurant> – <room>", so every QR shows the prospect his own room.
    const names = [];
    for (const room of roomList.rooms) {
      const checked = demoName(`${parsed.name} – ${room}`);
      if (checked.error) return json({ error: checked.error }, 400);
      names.push(checked.name);
    }
    if (!names.length) names.push(parsed.name);
    // Table or counter, so the demo shows the flow that room actually has.
    const style = serviceStyle(body?.service_style);

    const svc = serviceRole(env);
    const origin = env.PUBLIC_BASE_URL || new URL(request.url).origin;
    const now = Date.now();
    const expiresAt = now + demoTtlHours(env) * 60 * 60 * 1000;
    const made = [];
    const createdIds = [];
    // All or nothing: if a later room fails, the rooms already made are
    // removed, so a retry never leaves duplicate live pages behind.
    const undo = async () => {
      for (const id of createdIds) {
        // Demo-only delete: the row must still be a demo for Postgres to remove it.
        await deleteRestaurant(env, id).catch(() => {});
      }
    };
    try {
      for (const demoNameValue of names) {
        const slug = await demoSlug(svc, demoNameValue);
        if (!slug) {
          await undo();
          return json({ error: 'Could not reserve an address for that demo. Try again.' }, 409);
        }

        const row = await svc.entity('Restaurant').create({
          name: demoNameValue,
          slug,
          service_style: style,
          owner_id: user.id,
          /**
           * The operator's own address, never the prospect's.
           *
           * If a real guest ever finds this page — a demo left on a table, a QR
           * photographed and scanned later — the alert has to land on the person
           * who created the demo. Sending it to the restaurant means emailing a
           * business that never signed up, about a rating system it has never
           * heard of, from a domain it does not recognise. That is the first
           * contact they would have with us and it is indistinguishable from spam.
           */
          //
          // Lowercased, because every other write to this column is: restaurantPatch
          // folds it and migration 0010 folded the rows that predate that. The
          // lookups elsewhere compare it as an exact match on the strength of that
          // invariant, and one endpoint writing mixed case is how such an invariant
          // stops being one.
          alert_email: (user.email || '').trim().toLowerCase() || null,
          // Nothing to page. A demo is watched, not monitored, and an SMS costs
          // money against an account with no spend cap.
          alert_phone: null,
          /**
           * Null, always, and this is the line worth arguing about.
           *
           * Since migration 0012 the Google handoff is shown to every guest
           * regardless of rating — that was the entire point of it. On a demo for
           * a business the operator does not represent, a real passer-by tapping
           * that button means we have solicited a review on that business's behalf
           * without their knowledge, on their real listing. The FTC's rule on
           * consumer reviews is next door to that and Google's own policy is
           * closer still.
           *
           * Null costs the demo nothing. What is being sold is the rating flow and
           * the alert; the Google button is the half that touches a third party's
           * property, and it is the half a prospect is not being shown anyway.
           */
          google_review_url: null,
          // Left to the column default, which 0012 put back to three. The demo
          // wants whatever a real restaurant would get, because that is what is
          // being demonstrated.
          plan: 'trial',
          // Explicitly null, against the default 0011 gave this column. A demo has
          // its own clock and must not also be on a fourteen-day one — though the
          // demo arm in shared/entitlement.js answers first regardless, so this is
          // the row telling the truth rather than the thing that makes it work.
          trial_ends_at: null,
          demo: true,
          demo_expires_at: expiresAt,
          created_at: now,
        });

        await audit({
          action: ACTIONS.DEMO_CREATED,
          restaurantId: row.id,
          actorUserId: user.id,
          detail: { slug, name: demoNameValue, expires_at: expiresAt },
        });
        createdIds.push(row.id);
        made.push(demoView({ ...row, slug, name: demoNameValue, demo_expires_at: row.demo_expires_at ?? expiresAt }, origin));
      }
    } catch (error) {
      await undo();
      throw error;
    }

    // One room keeps the original response shape; several come back as a list.
    return json(made.length === 1 ? made[0] : { demos: made });
  },
  /**
   * Push a demo's clock back out, without moving its slug.
   *
   * The prospect wrote the URL down, or scanned a QR that is still on his
   * phone. Extending has to be the same page staying alive, not a new one —
   * regenerating the slug here would silently 404 the exact link that was
   * handed over.
   *
   * Available any time a demo is up, not just when it is nearly dead: the
   * operator learns he needs this the moment a prospect says "come back
   * Tuesday", which can be day one of a demo's life.
   *
   * ── Same allowlist, same failure shape as create ────────────────────────
   *
   * This moves a clock on a page bearing a real business's name, so it gets
   * the same authorization as creating one: the DEMO_OPERATOR_EMAILS allowlist,
   * failing closed. On top of that it requires the row to be the caller's own
   * demo — `demo === true` and `owner_id === user.id` — so this can never be
   * used to move a paying restaurant's billing clock, and never to touch
   * somebody else's demo. Every way that check can fail answers with the same
   * 404, so the reply never tells a caller which slugs exist, whether one is a
   * demo, or whether it belongs to somebody else.
   */
  async extendDemoRestaurant({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!isDemoOperator(env, user)) return json({ error: 'Not allowed' }, 403);

    const slug = typeof body?.slug === 'string' ? body.slug.trim() : '';
    if (!slug) return json({ error: 'Missing slug' }, 400);

    const svc = serviceRole(env);
    const rows = await svc.entity('Restaurant').filter(
      { slug },
      { select: 'id,slug,name,owner_id,demo,demo_expires_at' },
    );
    const row = rows[0];

    // One answer for "no such slug", "not a demo" and "not yours" — see the
    // header above for why.
    const NOT_FOUND = json({ error: 'No such demo' }, 404);
    if (!row || row.demo !== true || row.owner_id !== user.id) return NOT_FOUND;

    const expiresAt = Date.now() + demoTtlHours(env) * 60 * 60 * 1000;
    const updated = await svc.entity('Restaurant').update(row.id, {
      demo_expires_at: expiresAt,
    });

    const origin = env.PUBLIC_BASE_URL || new URL(request.url).origin;

    await audit({
      action: ACTIONS.DEMO_CREATED,
      restaurantId: row.id,
      actorUserId: user.id,
      detail: { slug, extended: true, expires_at: expiresAt },
    });

    return json(demoView(updated ?? { ...row, demo_expires_at: expiresAt }, origin));
  },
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
  async listMyDemoRestaurants({ env, request }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    if (!isDemoOperator(env, user)) return json({ error: 'Not allowed' }, 403);

    const svc = serviceRole(env);
    const rows = await svc.entity('Restaurant').filter({ owner_id: user.id });
    const origin = env.PUBLIC_BASE_URL || new URL(request.url).origin;
    const now = Date.now();

    const demos = rows
      .filter((r) => r.demo)
      .filter((r) => !r.demo_expires_at || now < Number(r.demo_expires_at))
      // Soonest to expire first: the one about to disappear is the one worth
      // seeing at the top of a screen used standing up.
      .sort((a, b) => Number(a.demo_expires_at ?? 0) - Number(b.demo_expires_at ?? 0))
      .map((r) => demoView(r, origin));

    return json({ demos });
  },
};


// Financial Intelligence (worker/routes/finance.js). Merged in rather than
// written inline so this file does not grow another thousand lines, and handed
// the ownership lookup so both modules resolve "whose restaurant" identically.
Object.assign(HANDLERS, financeHandlers({ findOrAdoptRestaurant, ownerView }));

export async function onRequestPost({ request, env, ctx, name }) {
  // Minted before anything can fail, so even a rejected body carries one. The
  // caller is shown this and the log line and the audit row both carry it, so
  // "it said error, request 4f2a91" is one query rather than a conversation.
  const id = requestId();
  const route = `fn/${name}`;

  // Own properties only: 'constructor' and friends are not handlers.
  const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : undefined;
  if (!handler) {
    return errorResponse(new AppError('unknown_function', `Unknown function: ${name}`, 404), { id, route, env, ctx, request });
  }

  // Which database this Worker talks to is a binding, not an import — see
  // worker/lib/data.js. An unrecognised value throws here rather than falling
  // back, so a typo in the cutover surfaces on the first request instead of
  // quietly leaving the app on the old database.
  let missing;
  try {
    missing = dataMisconfiguration(env);
  } catch (error) {
    return errorResponse(
      new AppError('misconfigured', 'Service misconfigured', 500, { detail: error.message }),
      { id, route, env, ctx, request },
    );
  }
  if (missing) {
    return errorResponse(
      new AppError('misconfigured', 'Service misconfigured', 500, { detail: missing }),
      { id, route, env, ctx, request },
    );
  }

  /**
   * A ceiling on the body, before anything reads it.
   *
   * `request.text()` was unbounded. Nothing here needs a large body — the
   * biggest legitimate one is a 50-item receipt with participants, a few tens
   * of kilobytes — but an anonymous caller could hand this endpoint tens of
   * megabytes and the Worker would buffer all of it and then JSON.parse it,
   * inside a 128 MB isolate, before a single validation ran. That is a cheap
   * way to burn CPU and memory on an endpoint that takes no credentials, and
   * three of the fourteen functions here are reachable without any.
   *
   * 256 KB is roughly ten times the largest real payload. Checked against the
   * declared length first so an oversized request is refused without reading
   * it, and against the actual text too, because Content-Length is the
   * client's claim and a chunked body carries none at all.
   */
  //
  // The one exception is a financial document upload: an 8 MB PDF is ~11 MB
  // once base64'd into JSON. It is signed-in only and on the costly rate limit,
  // and the handler re-checks the decoded size against MAX_UPLOAD_BYTES.
  const MAX_BODY_BYTES = name === 'uploadFinancialDocument' ? 12 * 1024 * 1024 : 256 * 1024;
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return errorResponse(
      new AppError('body_too_large', 'That request is too large.', 413),
      { id, route, env, ctx, request },
    );
  }

  let body = {};
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return errorResponse(
        new AppError('body_too_large', 'That request is too large.', 413),
        { id, route, env, ctx, request, requestBody: body },
      );
    }
    if (raw) body = JSON.parse(raw);
  } catch {
    return errorResponse(new AppError('invalid_json', 'Invalid JSON', 400), { id, route, env, ctx, request, requestBody: body });
  }

  // A JSON body that is not an object indexes nothing. Every handler destructures
  // fields off `body`, and `null` — valid JSON — makes each of them throw a
  // TypeError that surfaces as a 500 for what is plainly a bad request.
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse(
      new AppError('invalid_json', 'Expected a JSON object', 400),
      { id, route, env, ctx, request, requestBody: body },
    );
  }

  /**
   * Recording an action, bound to this request.
   *
   * Handed to handlers rather than imported by them so the request id and the
   * request itself cannot be forgotten at a call site — the two fields that
   * make a row traceable are the two most easily left out.
   */
  const record = (entry) => recordAudit(env, ctx, { ...entry, request, requestId: id });

  try {
    const response = await handler({ request, env, body, audit: record, requestId: id });
    // On every response, not just failures. A support conversation usually
    // starts with something that succeeded and should not have.
    const headers = new Headers(response.headers);
    headers.set('X-Request-Id', id);
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    // The function name is in `route`, because these all answer on one path and
    // an unlabelled stack says nothing about which of the thirteen failed.
    return errorResponse(error, { id, route, env, ctx, request, requestBody: body });
  }
}

export { HANDLERS };

// Moved to worker/routes/fn/ (plan step 4.1); still exported from here so
// every existing import keeps working.
export { resolvePartyLimit, PATCH_ATTEMPTS } from './fn/session-model.js';
export { DEFAULT_RATING_THRESHOLD, ratingThreshold, SERVICE_STYLES, DEFAULT_SERVICE_STYLE, serviceStyle, slugify, isGoogleReviewUrl, restaurantPatch, ownerView, ROOM_HEADER } from './fn/restaurant-model.js';
export { demoTtlHours, demoRooms, demoOperators, isDemoOperator, demoName } from './fn/demo-model.js';
