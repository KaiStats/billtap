/**
 * Demo restaurant functions: create, extend and list demo pages.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { ACTIONS } from '../../lib/audit.js';
import { currentUser, serviceRole } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { deleteRestaurant } from '../retention.js';
import { demoName, demoRooms, demoSlug, demoTtlHours, demoView, isDemoOperator } from './demo-model.js';
import { serviceStyle } from './restaurant-model.js';
import { NO_AUDIT } from './shared.js';

export const DEMO_HANDLERS = {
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
