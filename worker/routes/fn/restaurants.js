/**
 * Restaurant functions: settings, the public page, ratings, the dashboard,
 * plan and alerts.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { isEntitled } from '../../../shared/entitlement.js';
import { NOTES_PER_RATING, NOTE_MAX, cleanNote, isIssue, isRecoveryStatus } from '../../../shared/guest-recovery.js';
import { buildRestaurantReport } from '../../../shared/restaurant-report.js';
import { ACTIONS } from '../../lib/audit.js';
import { consumeDailyBudget } from '../../lib/budget.js';
import { currentUser, serviceRole } from '../../lib/data.js';
import { json, sendEmail, sendSms } from '../../lib/email.js';
import { verifyAnnualPrice } from '../../lib/pro-annual-price.js';
import { DEFAULT_RATING_THRESHOLD, TRIAL_DAYS, findOrAdoptRestaurant, ownerView, ratingThreshold, reserveSlug, restaurantPatch, serviceStyle } from './restaurant-model.js';
import { DASHBOARD_MAX, EMAIL_RE, NO_AUDIT, clean, escHtml, readAll, recentRows } from './shared.js';

export const RESTAURANT_HANDLERS = {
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
    // Bound is not enough: the price must be the one the page advertises.
    // See worker/lib/pro-annual-price.js for the day that mattered.
    if (!env?.STRIPE_PRO_ANNUAL_PRICE_ID) return json({ annual_available: false });
    const { ok } = await verifyAnnualPrice(env);
    return json({ annual_available: ok });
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

    const tickets = await ticketsForUnhappyGuests(svc, restaurant, ratings.rows);
    const recoveryEvents = await recoveryHistory(svc, restaurant.id);

    return json({
      restaurant_id: restaurant.id,
      // Where each unhappy guest sat, keyed by rating id — see
      // ticketsForUnhappyGuests below. Added for the BillTap 2.0 issue view;
      // every field that was here before is unchanged.
      tickets,
      // The read half the settings form never had. Without it the form had
      // nothing to populate from and no way to show an operator what is
      // currently set — which is the other half of why the pane was inert.
      //
      // Allow-listed by ownerView, not spread: the Stripe ids and owner_id do
      // not travel to a browser just because the caller owns the row.
      restaurant: ownerView(restaurant),
      ratings: ratings.rows,
      contacts: contacts.rows,
      // What happened to each low rating, oldest first, keyed by rating id
      // (migration 0042). Only present when there is some, so a restaurant
      // with none, or a database without 0042, gets the response it got before.
      ...(recoveryEvents ? { recovery_events: recoveryEvents } : {}),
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
   * The owner's report: the last 30 days against the 30 before (plan step 4.2).
   *
   * Computed here, from that 60-day window only, with
   * shared/restaurant-report.js. It answers with counts and rates and never a
   * guest's row, so it carries no contact data and needs no export audit row.
   * The owner's time zone comes from their browser so "dinner" means their
   * dinner; anything that is not a real zone falls back to the default.
   */
  async getRestaurantReport({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const svc = serviceRole(env);
    const restaurant = await findOrAdoptRestaurant(svc, user, audit, request);
    if (!restaurant) return json({ report: null });

    const days = 30;
    const now = Date.now();
    const since = now - 2 * days * 24 * 60 * 60 * 1000;
    const rows = svc.queryOperators
      ? await recentRows(svc, 'GuestRating', restaurant.id, since)
      : (await readAll(svc, 'GuestRating', restaurant.id)).rows;

    const report = buildRestaurantReport(rows, {
      now,
      days,
      threshold: ratingThreshold(restaurant.rating_threshold),
      timeZone: body?.time_zone,
    });
    return json({ restaurant_id: restaurant.id, report });
  },

  /**
   * The manager's side of a low rating: "I'm handling it", what happened, and
   * notes about it.
   *
   * Owner-only, and the restaurant comes from the signed-in user, never the
   * caller — a rating id alone must not let anyone mark another restaurant's
   * guests as recovered. The claim time is kept from the first tap, so moving
   * from 'handling' to an outcome does not rewrite when somebody picked it up.
   *
   * Body: { rating_id, status?, note? }, at least one of the two. Since 0042
   * each change is also appended to guest_recovery_events, so the card can show
   * what happened when, and each goes in the audit log.
   *
   * A note is written first and must land: if it cannot be stored, nothing is
   * changed and the manager is told, because a note that looked saved and was
   * not is the one a covering manager acts on. The status's history row is the
   * other way round — if migration 0042 has not been applied it fails, is
   * logged, and the status still changes exactly as it did before 0042.
   */
  async updateGuestRecovery({ env, request, body, audit = NO_AUDIT }) {
    const user = await currentUser(env, request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const { rating_id, status } = body || {};
    if (!rating_id || typeof rating_id !== 'string') {
      return json({ error: 'rating_id is required' }, 400);
    }
    const hasStatus = status !== undefined && status !== null;
    if (hasStatus && !isRecoveryStatus(status)) return json({ error: 'Unknown recovery status' }, 400);
    const rawNote = body?.note;
    const hasNote = rawNote !== undefined && rawNote !== null;
    const note = hasNote ? cleanNote(rawNote) : null;
    if (hasNote && !note) return json({ error: 'Write something in the note first.' }, 400);
    if (note && note.length > NOTE_MAX) {
      return json({ error: `Notes can be up to ${NOTE_MAX} characters. This one is ${note.length}.` }, 400);
    }
    if (!hasStatus && !note) return json({ error: 'Nothing to change' }, 400);

    const svc = serviceRole(env);
    const restaurant = await findOrAdoptRestaurant(svc, user, NO_AUDIT, request);
    if (!restaurant) return json({ error: 'No restaurant' }, 404);
    const rating = (await svc.entity('GuestRating').filter({ id: rating_id }))[0];
    // Not found and not yours answer the same, so ids cannot be probed.
    if (!rating || rating.restaurant_id !== restaurant.id) {
      return json({ error: 'Rating not found' }, 404);
    }

    const now = Date.now();
    const events = [];
    const base = { restaurant_id: restaurant.id, rating_id, actor_user_id: user.id, created_at: now };

    if (note) {
      let stored;
      try {
        const existing = await svc.entity('GuestRecoveryEvent')
          .filter({ rating_id, kind: 'note' }, { select: 'id', limit: NOTES_PER_RATING });
        if (existing.length >= NOTES_PER_RATING) {
          return json({ error: `This guest already has ${NOTES_PER_RATING} notes, the most one can hold.` }, 409);
        }
        stored = await svc.entity('GuestRecoveryEvent').create({ ...base, kind: 'note', status: null, note });
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', job: 'guest-recovery', step: 'note', rating_id, message: error?.message }));
        return json({ error: "Couldn't save the note. Nothing was changed. Try again in a moment." }, 503);
      }
      events.push(eventView(stored, { ...base, kind: 'note', note }));
      await audit({
        action: ACTIONS.RECOVERY_NOTE_ADDED,
        restaurantId: restaurant.id,
        actorUserId: user.id,
        detail: { rating_id, note_length: note.length },
      });
    }

    let patch = null;
    if (hasStatus) {
      patch = /** @type {{ recovery_status: string, recovery_updated_at: number, recovery_claimed_at?: number }} */ ({ recovery_status: status, recovery_updated_at: now });
      // The pick-up time is the "I'm handling it" tap and nothing else. An
      // outcome recorded straight away (say "Guest had left" an hour later) is not
      // a pick-up, and stamping it would turn into an hour-long pick-up time in
      // the median on the dashboard and in the monthly email.
      if (status === 'handling' && !rating.recovery_claimed_at) patch.recovery_claimed_at = now;
      await svc.entity('GuestRating').update(rating_id, patch);
      try {
        const stored = await svc.entity('GuestRecoveryEvent').create({ ...base, kind: 'status', status, note: null });
        events.push(eventView(stored, { ...base, kind: 'status', status }));
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', job: 'guest-recovery', step: 'status-event', rating_id, message: error?.message }));
      }
      await audit({
        action: ACTIONS.RECOVERY_UPDATED,
        restaurantId: restaurant.id,
        actorUserId: user.id,
        detail: { rating_id, status, previous: rating.recovery_status || null },
      });
    }

    return json({
      ok: true,
      rating_id,
      ...(patch
        ? { ...patch, recovery_claimed_at: rating.recovery_claimed_at || patch.recovery_claimed_at || null }
        : {
          recovery_status: rating.recovery_status || null,
          recovery_claimed_at: rating.recovery_claimed_at || null,
          recovery_updated_at: rating.recovery_updated_at || null,
        }),
      events,
    });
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
    // The same daily SMS cap a real alert draws on (worker/lib/budget.js).
    // Any signed-in account can create a restaurant and put any number in
    // alert_phone, so without it this button was an uncapped SMS relay. Fails
    // closed; the email still goes.
    const smsAllowed = phone ? await consumeDailyBudget(env, 'sms') : false;
    const [email, sms] = await Promise.all([
      to ? sendEmail(env, {
        to,
        subject: `✅ Test alert for ${name} — BillTap`,
        text,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px">
          <p style="margin:0 0 6px;color:#16a34a;font-size:12px;letter-spacing:.12em;text-transform:uppercase">Test alert</p>
          <p style="font-size:15px;line-height:1.55">${escHtml(text)}</p></div>`,
      }) : { ok: false, reason: 'no_alert_email' },
      !phone ? { ok: false, reason: 'no_alert_phone' }
        : smsAllowed ? sendSms(env, { to: phone, body: text })
          : { ok: false, reason: 'daily_budget' },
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

/** How many unhappy guests get their table looked up per dashboard load. */
const TICKET_MAX = 50;

/**
 * Table, server, ticket number and total for the newest unhappy guests.
 *
 * The alert a manager receives already says where the guest sat (rating-alert
 * reads it off the split the rating came from; migration 0015). The dashboard
 * never did, so the manager who opened the alert's link found the comment but
 * not the table. BillTap 2.0's issue view shows both, from this.
 *
 * Only ratings at or under the restaurant's threshold, newest first, at most
 * TICKET_MAX, read in ONE query — not a request per guest. The ids go into an
 * `in` list, so anything that is not a plain id is dropped rather than quoted.
 *
 * Fails open: if the read fails the dashboard still loads, the cards simply
 * show no table. The table is a convenience on top of the rating, and losing
 * the whole dashboard over it would be the wrong trade.
 *
 * @returns {Promise<Record<string, { table: string|null, server: string|null, number: string|null, total: string|null }>>}
 */
async function ticketsForUnhappyGuests(svc, restaurant, ratings) {
  const raw = Number(restaurant?.rating_threshold);
  const threshold = Number.isFinite(raw) ? raw : 3;
  const when = (r) => String(r.created_date || r.created_at || '');
  const low = (ratings || [])
    .filter((r) => r.session_id && Number(r.stars) <= threshold)
    .sort((a, b) => when(b).localeCompare(when(a)))
    .slice(0, TICKET_MAX);
  const ids = [...new Set(low.map((r) => String(r.session_id)))].filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
  if (!ids.length) return {};

  let sessions;
  try {
    sessions = await svc.entity('Session').filter(
      { id: { in: `(${ids.join(',')})` } },
      { select: 'id,ticket_table,ticket_server,ticket_number,total_amount' },
    );
  } catch (error) {
    console.error('dashboard: ticket lookup failed:', error?.message);
    return {};
  }
  const byId = new Map((sessions || []).map((s) => [String(s.id), s]));
  /** @type {Record<string, any>} */
  const out = {};
  for (const r of low) {
    const s = byId.get(String(r.session_id));
    if (!s) continue;
    const total = Number(s.total_amount);
    out[r.id] = {
      table: s.ticket_table || null,
      server: s.ticket_server || null,
      number: s.ticket_number || null,
      total: Number.isFinite(total) && total > 0 ? total.toFixed(2) : null,
    };
  }
  return out;
}

/**
 * A history row as the dashboard sees it: no restaurant id, no actor id.
 * `stored` is what the database answered; `fallback` is what was sent, for a
 * backend that answers a create with nothing.
 * @param {any} stored
 * @param {any} fallback
 */
function eventView(stored, fallback) {
  const row = stored && typeof stored === 'object' && stored.kind ? stored : fallback;
  return {
    id: row.id || null,
    kind: row.kind,
    ...(row.kind === 'status' ? { status: row.status } : { note: row.note }),
    created_at: Number(row.created_at) || null,
  };
}

/**
 * Every recovery event this restaurant has, grouped by rating, oldest first.
 * Null when there are none or the table is not there yet (before 0042): the
 * dashboard then loads exactly as it did.
 * @param {any} svc
 * @param {string} restaurantId
 */
async function recoveryHistory(svc, restaurantId) {
  let rows;
  try {
    rows = (await readAll(svc, 'GuestRecoveryEvent', restaurantId)).rows;
  } catch (error) {
    console.error(JSON.stringify({ level: 'warn', job: 'guest-recovery', step: 'history', message: error?.message }));
    return null;
  }
  if (!rows.length) return null;
  /** @type {Record<string, any[]>} */
  const out = {};
  for (const row of rows) {
    if (!row?.rating_id) continue;
    (out[row.rating_id] ||= []).push(eventView(row, row));
  }
  for (const list of Object.values(out)) {
    list.sort((a, b) => (a.created_at || 0) - (b.created_at || 0) || String(a.id).localeCompare(String(b.id)));
  }
  return out;
}
