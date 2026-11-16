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
import { isEntitled } from '../../shared/entitlement.js';
import { isIssue, isRecoveryStatus } from '../../shared/guest-recovery.js';
import { ACTIONS, audit as recordAudit } from '../lib/audit.js';
import { currentUser, dataMisconfiguration, serviceRole } from '../lib/data.js';
import { json, sendEmail, sendSms } from '../lib/email.js';
import { AppError, errorResponse, requestId } from '../lib/errors.js';
import { roomPriceId, roomStats, setRoomQuantity } from '../lib/rooms.js';
import { financeHandlers } from './finance.js';
import { MAX_ROOMS, demoName, demoRooms, demoSlug, demoTtlHours, demoView, isDemoOperator } from './fn/demo-model.js';
import { DEFAULT_RATING_THRESHOLD, DEFAULT_SERVICE_STYLE, TRIAL_DAYS, findOrAdoptRestaurant, mainFor, ownerView, ratingThreshold, reserveSlug, restaurantPatch, serviceStyle } from './fn/restaurant-model.js';
import { DASHBOARD_MAX, EMAIL_RE, NO_AUDIT, clean, escHtml, readAll, recentRows } from './fn/shared.js';
import { SPLIT_HANDLERS } from './fn/splits.js';
import { deleteRestaurant } from './retention.js';

const HANDLERS = {
  ...SPLIT_HANDLERS,
  /** Guest-visible restaurant fields, and nothing else. */
  async getPublicRestaurant({ env, body }) {
    const { slug, id } = body;
    // Each must be a string when present: an object here would reach filter()
    // as an operator, e.g. { like: 'a*' } to enumerate hidden slugs.
    if ((slug != null && typeof slug !== 'string') || (id != null && typeof id !== 'string')
      || (!slug && !id)) {
      return json({ error: 'slug or id is required' }, 400);
    }
    const svc = serviceRole(env);
    const rows = await svc.entity('Restaurant').filter(slug ? { slug } : { id });
    const r = rows[0];
    if (!r) return json({ error: 'Not found' }, 404);

    // Allow-list, never a spread: Restaurant also holds alert_email,
    // alert_phone, owner_id and the Stripe ids.
    return json({
      restaurant: {
        id: r.id,
        name: r.name,
        slug: r.slug,
        /**
         * Withheld when the restaurant is not entitled — and withheld here
         * rather than blocked in the client.
         *
         * RatingCapture already disables the Google button when this is null,
         * because a restaurant that never set a review link has nothing to
         * hand a guest. An unpaid one is the same situation from the guest's
         * side, so it needs no new branch, no new copy, and nothing on the
         * screen that reads as an error. The guest is still thanked, still
         * asked for their rating, still able to split the bill: they are not
         * the party who did not pay.
         *
         * The stored value is untouched. Paying turns the button back on.
         */
        google_review_url: isEntitled(r) ? r.google_review_url : null,
        // The second reading of this column, and the one a guest actually
        // meets: RatingCapture asks what went wrong at or below it. Through the
        // same function as ownerView, so the number the operator set on the
        // settings screen is the number that decides whether their phone rings.
        rating_threshold: ratingThreshold(r.rating_threshold),
        /**
         * Which screen a bare scan of /r/<slug> should open on.
         *
         * Guest-visible because the guest's phone is what renders it, and the
         * SPA has no other way to know: the Worker serves the same shell for
         * every slug. It discloses nothing an operator has not printed on
         * their own furniture — whether you pay at a counter is visible from
         * the doorway.
         *
         * Only the default. /r/<slug>/rate opens rating-first at every
         * restaurant regardless, because a table-service dining room with a
         * takeout window needs both codes and neither style describes the whole
         * building. See migration 0026.
         */
        service_style: serviceStyle(r.service_style),
        /**
         * Whether this page is a sales demo, so the client can tell a crawler
         * not to index it.
         *
         * A guest-visible flag on purpose. The alternative is deciding
         * indexability at the edge, and /r/:slug is rendered by the SPA from
         * this very response — the Worker serves the same shell for every slug
         * and has no idea which rows are demos without asking the database on
         * a page request. This is the answer it would have had to fetch.
         *
         * It discloses nothing: the person looking at the page is either the
         * prospect being shown it, standing next to the operator, or a guest
         * for whom the honest label is the better outcome.
         */
        demo: Boolean(r.demo),
        /**
         * Whether a crawler should index this page, decided here rather than
         * inferred on the client.
         *
         * A demo is one reason. A reference account is the other, and it is
         * the one that nearly got a page published: `reference_account` keeps
         * a row off the billing clock (migration 0023) and says nothing about
         * whether that business agreed to appear in search results. The only
         * row carrying it is described in src/pages/Restaurants.jsx as "not a
         * customer... a prospect who has not said yes", and a fabricated claim
         * that they were a customer was deleted from that page once already.
         *
         * Sent as a computed boolean rather than as the flag itself, so the
         * page never has to tell a guest which kind of row it is. The client
         * only needs to know whether to write the tag; why is our business.
         */
        noindex: Boolean(r.demo || r.reference_account),
      },
    });
  },
  /** The guest's rating, and then their email and comment. */
  async submitGuestRating({ env, body, audit = NO_AUDIT }) {
    const svc = serviceRole(env);
    const action = body?.action;

    if (action === 'rate') {
      const { session_id } = body;
      if (!session_id || typeof session_id !== 'string') {
        return json({ error: 'session_id is required' }, 400);
      }
      const stars = Number(body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
        return json({ error: 'stars must be an integer 1-5' }, 400);
      }

      // restaurant_id off the stored session, never from the caller — the whole
      // reason this write is server-side.
      const sessions = await svc.entity('Session').filter({ id: session_id });
      const session = sessions[0];
      if (!session) return json({ error: 'Session not found' }, 404);
      if (!session.restaurant_id) return json({ error: 'Session has no restaurant' }, 400);

      // One rating per session, or the endpoint is an unbounded row factory and
      // every extra row is another alert that can be fired at the operator.
      const existing = await svc.entity('GuestRating').filter({ session_id });
      if (existing.length) return json({ rating_id: existing[0].id, existing: true });

      /**
       * False at creation for every rating, including the five-star ones.
       *
       * This column used to be written here as `stars > threshold`, which was
       * not a record of anything that happened — it was a record of permission,
       * decided before the guest had done a thing. Under it, "sent to Google"
       * on the dashboard counted guests the app had *allowed* to leave, and the
       * complement counted guests it had talked out of it.
       *
       * Nobody is talked out of it now: every guest is offered the link, so
       * permission is not a fact worth storing. What is worth storing is
       * whether they took it, which only the guest's tap can say — see the
       * 'routed' action below. Rows written before this change still hold the
       * old meaning, and there is no way to tell them apart, so leave them.
       */
      const row = await svc.entity('GuestRating').create({
        restaurant_id: session.restaurant_id,
        session_id,
        stars,
        routed_to_google: false,
        created_at: Date.now(),
      });
      return json({ rating_id: row.id });
    }

    /**
     * The guest actually tapped through to the restaurant's Google listing.
     *
     * Separate from 'contact' because it has to fire whether or not they typed
     * an email, and because it is the one thing on this screen that is a fact
     * rather than an intention. Idempotent: the flag only ever goes true, so a
     * double-tap or a retry costs a write and changes nothing.
     */
    if (action === 'routed') {
      const { rating_id } = body;
      if (!rating_id || typeof rating_id !== 'string') {
        return json({ error: 'rating_id is required' }, 400);
      }
      const ratings = await svc.entity('GuestRating').filter({ id: rating_id });
      if (!ratings[0]) return json({ error: 'Rating not found' }, 404);
      if (!ratings[0].routed_to_google) {
        await svc.entity('GuestRating').update(rating_id, { routed_to_google: true });
      }
      return json({ ok: true });
    }

    if (action === 'contact') {
      const { rating_id } = body;
      if (!rating_id || typeof rating_id !== 'string') {
        return json({ error: 'rating_id is required' }, 400);
      }
      const ratings = await svc.entity('GuestRating').filter({ id: rating_id });
      const rating = ratings[0];
      if (!rating) return json({ error: 'Rating not found' }, 404);

      const email = clean(body.email, 200).toLowerCase();
      const comment = clean(body.comment, 1500);
      const validEmail = email && EMAIL_RE.test(email);

      const patch = {};
      if (comment) patch.comment = comment;
      if (validEmail) patch.guest_email = email;
      // The guest's pick on "What went wrong?". Anything off the list is
      // dropped rather than refused: the comment is the record that matters,
      // and a stale client must not lose it over a category name.
      if (isIssue(body.issue)) patch.issue = body.issue;
      if (Object.keys(patch).length) {
        try {
          await svc.entity('GuestRating').update(rating_id, patch);
        } catch (e) {
          // Migrations go out separately from the Worker (src/RUNBOOK.md). If
          // this deploy beats 0027, the issue column does not exist yet and the
          // whole write is refused — so retry without it rather than lose the
          // guest's comment over an optional category.
          if (!('issue' in patch)) throw e;
          delete patch.issue;
          if (Object.keys(patch).length) await svc.entity('GuestRating').update(rating_id, patch);
        }
      }

      /**
       * The guest list is marketing, so only a guest who asked to be on it
       * goes on it. The feedback screen asks for an email "if you'd like a
       * reply" — that stays on the rating for the manager to answer, and is
       * not consent to promotions. Only the separate "send me offers" field
       * sends marketing_opt_in.
       */
      if (validEmail && body.marketing_opt_in === true) {
        const contacts = await svc.entity('GuestContact').filter({
          restaurant_id: rating.restaurant_id, email,
        });
        // One visit per rating (audit L1): if the contact was already touched
        // since this rating was made, this rating has been counted. A failed
        // earlier write leaves last_seen alone, so a retry still counts.
        const ratedAt = Number(rating.created_at) || 0;
        const repeat = ratedAt > 0 && Number(contacts[0]?.last_seen) >= ratedAt;
        if (contacts.length) {
          await svc.entity('GuestContact').update(contacts[0].id, {
            visits: (contacts[0].visits || 1) + (repeat ? 0 : 1),
            last_seen: Date.now(),
          });
        } else {
          await svc.entity('GuestContact').create({
            restaurant_id: rating.restaurant_id,
            email,
            opted_in: true,
            visits: 1,
            first_seen: Date.now(),
            last_seen: Date.now(),
          });
        }
      }
      // A guest handing over their email address, and it being kept. Recorded
      // because "why are you emailing me" deserves an answer with a date on it.
      await audit({
        action: ACTIONS.RATING_SUBMITTED,
        restaurantId: rating.restaurant_id,
        detail: { reason: 'contact_opt_in' },
      });
      return json({ ok: true });
    }

    return json({ error: "action must be 'rate', 'contact' or 'routed'" }, 400);
  },
  /**
   * Create the caller's restaurant, or patch it. The settings pane's write half.
   *
   * ── Why this did not exist ────────────────────────────────────────────────
   *
   * The dashboard used to create and patch Restaurant rows straight from the
   * browser through the Base44 SDK. Deleting Base44 took that path with it and
   * nothing replaced it, so the settings form has been refusing both of its
   * writes and telling operators to send an email. That is not a missing
   * nicety: `google_review_url` lives here, RatingCapture disables the Google
   * handoff without one, and so a new restaurant puts tents on its tables,
   * sends every happy guest to a dead button, and never sees a review. It also
   * holds `alert_email`, so nobody can self-onboard into being paged at all.
   *
   * ── Ownership is never in the body ────────────────────────────────────────
   *
   * This is the question that stopped it being written during the cutover, and
   * the answer is to remove it rather than to check it. There is no id
   * parameter. The row is found by `owner_id` from the signed-in user, so there
   * is nothing to tamper with and no way to address someone else's restaurant —
   * not by guessing an id, not by sending one back that was never yours. An
   * operator has exactly one restaurant reachable from here: their own, or the
   * one they are about to create.
   *
   * Everything server-owned is dropped rather than refused — see
   * restaurantPatch. The slug in particular is assigned once and a rename does
   * not move it: `/r/<slug>` is encoded in printed table tents, and a slug that
   * followed the name would 404 every card already sitting on a table.
   */
  async saveMyRestaurant({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const svc = serviceRole(env);
    // Adopts an unclaimed row that is already this operator's before deciding
    // this is a create — otherwise a hand-made row goes on existing beside the
    // duplicate this would have minted. See findOrAdoptRestaurant.
    const existing = await findOrAdoptRestaurant(svc, user, audit, request);

    const parsed = restaurantPatch(body, { creating: !existing });
    if ('error' in parsed) return json({ error: parsed.error }, 400);
    const { patch, fields } = parsed;

    if (!existing) {
      const slug = await reserveSlug(svc, patch.name);
      if (!slug) {
        return json({ error: 'Could not reserve a web address for that name. Try a different one.' }, 409);
      }

      const row = await svc.entity('Restaurant').create({
        ...patch,
        slug,
        owner_id: user.id,
        // The address the operator signed in with, when they did not give one.
        // It is also what migration 0003 matches a migrated restaurant on, so
        // leaving it empty would quietly cost them the claim as well as the
        // alerts.
        alert_email: patch.alert_email ?? (user.email || null),
        rating_threshold: patch.rating_threshold ?? DEFAULT_RATING_THRESHOLD,
        plan: 'trial',
        trial_ends_at: Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000,
        created_at: Date.now(),
        // A restaurant onboarded with its Google numbers already in hand — the
        // sales call that captured them — baselines from that same reading.
        // The update path does the equivalent; see the note there.
        ...(patch.google_review_count !== undefined
          ? { google_review_count_start: patch.google_review_count }
          : {}),
        ...(patch.google_rating !== undefined
          ? { google_rating_start: patch.google_rating }
          : {}),
        ...(patch.google_review_count !== undefined || patch.google_rating !== undefined
          ? { google_baseline_at: Date.now(), google_reviews_at: Date.now() }
          : {}),
      });

      await audit({
        action: ACTIONS.RESTAURANT_CREATED,
        restaurantId: row.id,
        actorUserId: user.id,
        detail: { slug, fields: fields.join(',') },
      });
      return json({ restaurant: ownerView(row) });
    }

    // Nothing to write. Answering with the current row rather than a 400 keeps
    // a save that changed nothing from reading as a failure on the screen.
    if (!fields.length) return json({ restaurant: ownerView(existing) });

    /**
     * The first Google reading becomes the baseline, and nothing moves it after.
     *
     * The lift is the whole product here — 134 reviews means nothing without
     * knowing it was 89 in August — so the starting point has to be captured
     * once and then be immutable. Doing it from the first reading rather than
     * asking for it separately means an operator types one number and never
     * has to know the word "baseline".
     *
     * Guarded on the stored row rather than the patch: a second save must not
     * re-baseline to today's figure, which would silently erase every review
     * earned so far and reset the lift to zero. That is the failure worth
     * spending a condition on — it would not look like a bug, it would look
     * like the product not working.
     *
     * restaurantPatch deliberately cannot write these, so this is the only
     * place they are ever set.
     */
    const baselining = {};
    if (patch.google_review_count !== undefined && existing.google_review_count_start == null) {
      baselining.google_review_count_start = patch.google_review_count;
    }
    if (patch.google_rating !== undefined && existing.google_rating_start == null) {
      baselining.google_rating_start = patch.google_rating;
    }
    if (Object.keys(baselining).length) baselining.google_baseline_at = Date.now();

    // When the current reading was taken, so the screen can say how old it is
    // rather than implying a hand-typed number is live.
    if (patch.google_review_count !== undefined || patch.google_rating !== undefined) {
      patch.google_reviews_at = Date.now();
    }
    Object.assign(patch, baselining);

    const row = await svc.entity('Restaurant').update(existing.id, patch);
    await audit({
      action: ACTIONS.RESTAURANT_UPDATED,
      restaurantId: existing.id,
      actorUserId: user.id,
      // Which columns moved, never what they moved to: alert_email and the
      // review URL are both in this list.
      detail: { fields: fields.join(',') },
    });
    return json({ restaurant: ownerView(row || { ...existing, ...patch }) });
  },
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
  /**
   * Does the caller own a restaurant, and what is it called.
   *
   * ── Why this is not getRestaurantDashboardData ────────────────────────────
   *
   * The screen asking is /profile, and all it needs is whether to draw a link.
   * getRestaurantDashboardData answers the same question and would be the wrong
   * way to ask it twice over: it pages every rating and every contact the
   * restaurant has, on a screen that shows none of them, and it writes a
   * `guests.exported` audit row every time it runs.
   *
   * That second one is the worse half. That row exists so "did anyone export
   * our guest list" has an answer. Firing it on a profile page load would bury
   * the real exports under navigation noise and quietly destroy the only signal
   * there is.
   *
   * ── Why it adopts ─────────────────────────────────────────────────────────
   *
   * Through findOrAdoptRestaurant, like the other two entry points. A row made
   * by hand has no owner_id until something claims it, and the claim was
   * reachable only from a screen the operator had no way to find — which is the
   * whole reason this endpoint exists. Leaving adoption out would withhold the
   * link from exactly the people who cannot get there without it.
   */
  async getMyRestaurantSummary({ env, request, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    // Not a 401. This is asked in order to decide whether to draw a link, and
    // an anonymous caller is an ordinary diner rather than a failure.
    if (!user) return json({ restaurant: null });

    const restaurant = await findOrAdoptRestaurant(serviceRole(env), user, audit, request);
    // Two fields: what to label the link, and nothing else. A response this
    // cheap to ask for should not carry a row.
    return json({
      restaurant: restaurant ? { slug: restaurant.slug, name: restaurant.name ?? '' } : null,
    });
  },
  /**
   * Whether this person is on consumer Pro, and until when.
   *
   * The client needs an answer to decide what to draw — the running-tab view is
   * Pro, and everything else on that screen is an upsell. resolvePartyLimit
   * already reads exactly this to enforce the party cap server-side; this is the
   * same read, exposed so the UI can match what the server will do rather than
   * guess and then be corrected by a 403 at the worst possible moment.
   *
   * Not a 401 for an anonymous caller. Asking "am I Pro" before signing in is an
   * ordinary thing a screen does on load, and the honest answer is "no", not an
   * error. The expiry is the authority, by the clock, for the reason migration
   * 0017 gives: a lapse happens when plan_expires_at passes, with no webhook
   * needing to arrive on time, and a null expiry is a hand-granted plan that has
   * no end. This is a convenience read, not a security boundary — the cap that
   * actually costs money to bypass is enforced in resolvePartyLimit, server-side,
   * every time a split is created.
   */
  async getMyPlan({ env, request }) {
    const user = await currentUser(env, request);
    if (!user) return json({ plan: 'free', pro: false });

    try {
      const rows = await serviceRole(env).entity('Profile')
        .filter({ id: user.id }, { select: 'id,plan,plan_expires_at' });
      const profile = rows[0];
      const expires = Number(profile?.plan_expires_at) || null;
      const pro = profile?.plan === 'pro' && (!expires || Date.now() < expires);
      return json({ plan: pro ? 'pro' : 'free', pro, plan_expires_at: expires });
    } catch (error) {
      // A read that fails answers free rather than throwing onto a screen
      // somebody opened to look at their own bills. It is the safe direction:
      // the worst case is a Pro user briefly not shown their tab, not a free
      // user handed it — and the server would refuse the party cap regardless.
      console.error('getMyPlan: profile read failed', error?.message);
      return json({ plan: 'free', pro: false });
    }
  },
  /**
   * What the pricing card is allowed to offer.
   *
   * The annual plan is a distinct Stripe price, and it exists only once
   * STRIPE_PRO_ANNUAL_PRICE_ID is bound. The Landing page asks this on mount so
   * it shows the yearly toggle only when a checkout for it would actually
   * succeed — the alternative is a button that looks live and answers
   * 'not_configured', which is a worse thing to ship than no button.
   *
   * Public and unauthenticated: it reveals a boolean about our own pricing, not
   * anything about a person. Returns only the flag — never the price id itself,
   * which the client has no use for and which belongs on the server.
   */
  async getBillingConfig({ env }) {
    return json({ annual_available: Boolean(env?.STRIPE_PRO_ANNUAL_PRICE_ID) });
  },
  /**
   * The operator's own ratings and contacts. Ownership from their identity.
   *
   * See readAll below for why these are paged rather than limited.
   */
  async getRestaurantDashboardData({ env, request, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const svc = serviceRole(env);
    // The same lookup the write path uses, so an operator whose row was made by
    // hand sees their restaurant on the first load rather than a create form
    // offering to make them a second one.
    const restaurant = await findOrAdoptRestaurant(svc, user, audit, request);
    if (!restaurant) return json({ restaurant: null, ratings: [], contacts: [] });

    /**
     * Both lists, read in pages rather than in one unbounded query.
     *
     * These were two `select=*` reads with no limit, growing with the
     * restaurant forever. The obvious fix — put a limit on them — is the wrong
     * one, and worth writing down so nobody applies it later: the client
     * computes the average rating over everything returned, shows
     * `contacts.length` as "Guest emails", and its CSV button exports exactly
     * the array it was given. A limit would not slow anything down; it would
     * quietly make the average wrong, the count wrong, and an operator's export
     * of their own guest list silently short. A truncated export that says
     * nothing is worse than a slow one.
     *
     * So: page it, cap it, and say so when the cap is hit. Every number stays
     * exact up to the ceiling, no single response is unbounded, and past the
     * ceiling the client is told rather than misled.
     */
    const [ratings, contacts] = await Promise.all([
      readAll(svc, 'GuestRating', restaurant.id),
      readAll(svc, 'GuestContact', restaurant.id),
    ]);

    // Every guest email this restaurant holds, in one response. That is the
    // largest disclosure of other people's data the app performs, and "did
    // anyone export our guest list" needs an answer that is not a shrug.
    await audit({
      action: ACTIONS.GUESTS_EXPORTED,
      restaurantId: restaurant.id,
      actorUserId: user.id,
      detail: { row_count: contacts.rows.length },
    });

    return json({
      restaurant_id: restaurant.id,
      // The read half the settings form never had. Without it the form had
      // nothing to populate from and no way to show an operator what is
      // currently set — which is the other half of why the pane was inert.
      //
      // Allow-listed by ownerView, not spread: the Stripe ids and owner_id do
      // not travel to a browser just because the caller owns the row.
      restaurant: ownerView(restaurant),
      ratings: ratings.rows,
      contacts: contacts.rows,
      // Only present when a list actually hit the ceiling, so the ordinary
      // response is byte-for-byte what it was. A client that ignores this is no
      // worse off than before; one that reads it can stop claiming a number is
      // the whole picture when it is not.
      ...(ratings.truncated || contacts.truncated
        ? {
          truncated: {
            ...(ratings.truncated ? { ratings: DASHBOARD_MAX } : {}),
            ...(contacts.truncated ? { contacts: DASHBOARD_MAX } : {}),
          },
        }
        : {}),
    });
  },
  /**
   * The manager's side of a low rating: "I'm handling it", then what happened.
   *
   * Owner-only, and the restaurant comes from the signed-in user, never the
   * caller — a rating id alone must not let anyone mark another restaurant's
   * guests as recovered. The claim time is kept from the first tap, so moving
   * from 'handling' to an outcome does not rewrite when somebody picked it up.
   */
  async updateGuestRecovery({ env, request, body }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const { rating_id, status } = body || {};
    if (!rating_id || typeof rating_id !== 'string') {
      return json({ error: 'rating_id is required' }, 400);
    }
    if (!isRecoveryStatus(status)) return json({ error: 'Unknown recovery status' }, 400);

    const svc = serviceRole(env);
    const restaurant = await findOrAdoptRestaurant(svc, user, NO_AUDIT, request);
    if (!restaurant) return json({ error: 'No restaurant' }, 404);
    const rating = (await svc.entity('GuestRating').filter({ id: rating_id }))[0];
    // Not found and not yours answer the same, so ids cannot be probed.
    if (!rating || rating.restaurant_id !== restaurant.id) {
      return json({ error: 'Rating not found' }, 404);
    }

    const now = Date.now();
    const patch = { recovery_status: status, recovery_updated_at: now };
    // The pick-up time is the "I'm handling it" tap and nothing else. An
    // outcome recorded straight away (say "Guest had left" an hour later) is not
    // a pick-up, and stamping it would turn into an hour-long pick-up time in
    // the median on the dashboard and in the monthly email.
    if (status === 'handling' && !rating.recovery_claimed_at) patch.recovery_claimed_at = now;
    await svc.entity('GuestRating').update(rating_id, patch);
    return json({ ok: true, rating_id, ...patch, recovery_claimed_at: rating.recovery_claimed_at || patch.recovery_claimed_at || null });
  },
  /**
   * "Send test alert" on the dashboard: a real alert to the owner's own alert
   * email and phone, with the provider's answer shown on screen.
   *
   * The guest's phone fires the real alert and never reads the response, so a
   * broken sender looks exactly like a working one until a manager misses a
   * table. This is the one place the answer is read back to a person: during
   * the setup call, before the restaurant relies on it.
   *
   * Owner-only, to the addresses already on the row — never to anything in the
   * request body — so it cannot be turned into a relay. Rate-limited by path.
   */
  async sendTestAlert({ env, request }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const svc = serviceRole(env);
    const restaurant = await findOrAdoptRestaurant(svc, user, NO_AUDIT, request);
    if (!restaurant) return json({ error: 'No restaurant' }, 404);
    const to = String(restaurant.alert_email || '').trim();
    const phone = String(restaurant.alert_phone || '').trim();
    if (!to && !phone) {
      return json({ ok: false, email: { ok: false, reason: 'no_alert_email' }, sms: { ok: false, reason: 'no_alert_phone' } });
    }
    const name = String(restaurant.name || 'Your restaurant').slice(0, 120);
    const text = `TEST from BillTap: this is what a low-rating alert looks like for ${name}. `
      + 'When a real guest rates you low you will get one of these with the table and what went wrong.';
    const [email, sms] = await Promise.all([
      to ? sendEmail(env, {
        to,
        subject: `✅ Test alert for ${name} — BillTap`,
        text,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px">
          <p style="margin:0 0 6px;color:#16a34a;font-size:12px;letter-spacing:.12em;text-transform:uppercase">Test alert</p>
          <p style="font-size:15px;line-height:1.55">${escHtml(text)}</p></div>`,
      }) : { ok: false, reason: 'no_alert_email' },
      phone ? sendSms(env, { to: phone, body: text }) : { ok: false, reason: 'no_alert_phone' },
    ]);
    return json({
      ok: Boolean(email.ok || sms.ok),
      email: { ok: Boolean(email.ok), to: to || null, ...(email.ok ? {} : { reason: email.reason }) },
      sms: { ok: Boolean(sms.ok), to: phone || null, ...(sms.ok ? {} : { reason: sms.reason }) },
    });
  },
  async listRestaurants({ env }) {
    const svc = serviceRole(env);
    try {
      const restaurants = await svc.entity('Restaurant').filter({}, {
        select: 'id,name,slug,demo,demo_expires_at,reference_account,plan,trial_ends_at,current_period_end,parent_restaurant_id',
        limit: 1000,
      });
      return json({
        // Demo rows never appear here. This is a list of restaurant names,
        // answered to anyone who asks, and a demo row's name is a business that
        // has not agreed to be on a list of BillTap's restaurants — publishing
        // it is the claim the unguessable slug exists to avoid making.
        //
        // Reference accounts and lapsed rooms are held back for the same
        // reason the restaurant sitemap holds them back: a reference account
        // is a prospect who has not said yes, and this endpoint answers
        // anybody who asks. It used to publish both.
        restaurants: restaurants.filter((r) => !r.demo && !r.reference_account && isEntitled(r)).map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
        })),
      });
    } catch (e) {
      console.error('listRestaurants failed:', e?.message);
      return json({ restaurants: [] });
    }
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
