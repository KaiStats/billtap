/**
 * Ask Stripe, nightly, what it thinks each subscription is doing.
 *
 * ── Now the pass behind the webhook ─────────────────────────────────────────
 *
 * The section below was written before routes/stripe-webhook.js existed, and
 * its first sentence is no longer true. The webhook now applies events as they
 * arrive, and this job is the reconciliation pass it recommends keeping: it
 * repairs what a dropped delivery got wrong, for restaurants and, since
 * November 2026, for consumer Pro profiles too (reconcilePro below).
 *
 * ── Why pull and not a webhook ──────────────────────────────────────────────
 *
 * This app has no Stripe webhook, and `plan` could therefore only ever move
 * forward. verify-checkout set it to 'active' when a browser came back from
 * Checkout, and nothing on earth set it to anything else. A restaurant that
 * cancelled in Stripe, or whose card stopped working, stayed 'active' in this
 * database permanently — so the enforcement in shared/entitlement.js would have
 * had nothing true to enforce against.
 *
 * A webhook is the textbook answer and it is the wrong one at this size. It
 * means a public unauthenticated endpoint, signature verification, replay
 * handling, and an outage window during which events are missed and must be
 * backfilled by hand. This is a handful of restaurants on a monthly plan.
 *
 * Polling once a day is a dozen API calls, needs no new endpoint and no new
 * secret, and is self-healing: a night that fails changes nothing, because the
 * next night asks the same question again. There is no state to miss, because
 * nothing is being delivered — the truth is in Stripe and we go and read it.
 *
 * If this ever runs to hundreds of restaurants, swap it for a webhook and keep
 * this as the reconciliation pass behind it. Do not delete it: a webhook with
 * no reconciliation is a system that is confidently wrong the first time an
 * event is dropped.
 *
 * ── What it will not do ─────────────────────────────────────────────────────
 *
 * It never touches a restaurant with no `stripe_subscription_id`. Those are on
 * trial, their clock is `trial_ends_at`, and Stripe has never heard of them.
 *
 * It never writes 'active' onto a row Stripe does not say is active. The only
 * direction this job is allowed to invent is the one that stops service, and
 * even that comes from Stripe's own status string rather than from arithmetic
 * here.
 */
import { syncRoomBilling, setRoomQuantity, roomPriceId } from '../lib/rooms.js';
import { serviceRole } from '../lib/data.js';
import { fetchWithTimeout, TIMEOUTS } from '../lib/http.js';
import { audit as recordAudit, ACTIONS } from '../lib/audit.js';
import { subscriptionPeriodEnd } from '../lib/stripe.js';

/**
 * Stripe subscription status to the plan column.
 *
 * `trialing` maps to active because a Stripe-side trial is a subscription that
 * has been set up and is being honoured — the operator handed over a card.
 * `incomplete` maps to nothing: the checkout has not finished and the row
 * should keep whatever it had rather than be knocked off a trial it is still
 * legitimately on.
 */
export const PLAN_FOR = {
  active: 'active',
  trialing: 'active',
  past_due: 'past_due',
  unpaid: 'past_due',
  canceled: 'cancelled',
  incomplete_expired: 'cancelled',
};

/**
 * The rooms a main restaurant has, read fresh for that restaurant rather than
 * counted from the capped nightly page (which can leave rooms out). Null when
 * the read fails, so a failed read never lowers a bill.
 */
async function roomCount(svc, mainId) {
  try {
    const rows = await svc.entity('Restaurant').filter({ parent_restaurant_id: mainId }, { select: 'id,parent_restaurant_id,demo' });
    return rows.filter((x) => x.parent_restaurant_id === mainId && !x.demo).length;
  } catch {
    return null;
  }
}

/** How many restaurants one nightly invocation will reconcile. */
const MAX_PER_RUN = 200;

/**
 * @returns {Promise<object>} a summary for the log line — never throws, because
 *   an exception out of a scheduled handler marks the invocation failed and
 *   loses the summary that says which restaurant it died on.
 */
/**
 * Consumer Pro, the same question asked of every profile with a subscription.
 *
 * Pro was kept in step by the webhook alone. resolvePartyLimit honours Pro only
 * while plan_expires_at is in the future, so a renewal event that never arrived
 * dropped a paying subscriber to the free ten-person limit when their period
 * ended, and nothing read Stripe again to put it right.
 *
 * Reads and writes through the webhook's own readSubscription and
 * applySubscription, so a night here lands on exactly the row a delivery would
 * have. A row is rewritten only when it differs from what Stripe says.
 *
 * Applied only when the subscription names this profile in its metadata.
 * Anything else is reported, never applied: awarding or removing a paid plan on
 * a guess is the failure the webhook's subjectOf is written to refuse.
 */
async function reconcilePro(env, svc) {
  const { readSubscription, applySubscription, proPlanFor } = await import('./stripe-webhook.js');
  const profiles = (await svc.entity('Profile').filter(
    { stripe_subscription_id: { not: 'is.null' } },
    { select: 'id,plan,plan_expires_at,stripe_subscription_id', order: 'created_date', limit: MAX_PER_RUN },
  )).filter((p) => p.stripe_subscription_id);

  let checked = 0;
  let changed = 0;
  const failures = [];
  for (const p of profiles) {
    checked += 1;
    try {
      const sub = await readSubscription(env, p.stripe_subscription_id);
      if (!sub) { failures.push({ profile_id: p.id, reason: 'not_found' }); continue; }
      if (String(sub.metadata?.user_id || '') !== String(p.id)) {
        failures.push({ profile_id: p.id, reason: 'user_mismatch' });
        continue;
      }
      const want = proPlanFor(sub);
      if (!want) continue;
      if (want.plan === p.plan && Number(want.plan_expires_at) === Number(p.plan_expires_at)) continue;
      await applySubscription(env, { kind: 'pro', id: String(p.id) }, sub);
      changed += 1;
    } catch (error) {
      failures.push({ profile_id: p.id, error: error.message });
    }
  }
  return { checked, changed, failures, truncated: profiles.length === MAX_PER_RUN };
}

export async function scheduled(env) {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) {
    // Not an error. A deployment with no Stripe key is one where nobody has
    // subscribed, and there is nothing to reconcile.
    return { job: 'reconcile-billing', skipped: 'no_stripe_key' };
  }

  let svc;
  try {
    svc = serviceRole(env);
  } catch (error) {
    return { job: 'reconcile-billing', failed: error.message };
  }

  const restaurants = await svc.entity('Restaurant').list('created_date', MAX_PER_RUN);
  // `!r.demo` is redundant today and stated anyway. A demo row has no
  // stripe_subscription_id, so the existing filter already skips it — but that
  // is an accident of how demos are created, not a rule anyone wrote down, and
  // the day somebody copies a real row to make a demo it stops holding. Asking
  // Stripe about a page we stood up for a stranger is one wasted call at best
  // and, if the id came from a real restaurant, this job writing that
  // restaurant's plan onto a row that is deleted tonight.
  // Rooms carry a copy of the main restaurant's subscription id, but the main's
  // own sync below covers them; checking each room separately would repeat the
  // same Stripe call and write duplicate audit rows.
  const subscribed = restaurants.filter((r) => r.stripe_subscription_id && !r.demo && !r.parent_restaurant_id);

  let checked = 0;
  let changed = 0;
  let roomLinesFixed = 0;
  const failures = [];

  for (const r of subscribed) {
    checked += 1;
    try {
      const res = await fetchWithTimeout(
        `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(r.stripe_subscription_id)}`,
        { headers: { Authorization: `Bearer ${key}` } },
        TIMEOUTS.payment,
      );
      const sub = await res.json();

      if (!res.ok) {
        // A 404 means the subscription id on this row does not exist in Stripe
        // at all. That is worth surfacing rather than acting on: deleting
        // someone's service because of a bad id in our own column is precisely
        // the failure entitlement.js is written to avoid.
        failures.push({ restaurant_id: r.id, status: res.status });
        continue;
      }

      const plan = PLAN_FOR[sub.status];
      if (!plan) continue;

      const periodEnd = subscriptionPeriodEnd(sub);
      const planChanged = plan !== r.plan;
      const periodChanged = periodEnd && periodEnd !== Number(r.current_period_end);

      // Every night, changed or not, a main restaurant's full billing state is
      // copied to its rooms. This is the repair for a copy that failed at
      // checkout or in the webhook (those log and carry on rather than fail
      // the payment), including modules and the subscription id.
      if (!r.parent_restaurant_id) {
        await syncRoomBilling(svc, r.id, {
          plan,
          current_period_end: periodEnd || r.current_period_end || null,
          stripe_subscription_id: r.stripe_subscription_id,
          modules: r.modules,
          trial_ends_at: r.trial_ends_at ?? null,
        });
      }
      // The $99 room line must match the rooms that exist. It can drift: a
      // room added while a checkout was open, a failed recount in addRoom, a
      // row removed by hand. Repaired here, nightly, from the real count.
      if (!r.parent_restaurant_id && (plan === 'active' || plan === 'past_due') && roomPriceId(env)) {
        const line = (sub.items?.data || []).find((i) => i?.price?.id === roomPriceId(env));
        const billed = Number(line?.quantity || 0);
        const rooms = await roomCount(svc, r.id);
        if (rooms !== null && billed !== rooms) {
          const fixed = await setRoomQuantity(env, r.stripe_subscription_id, rooms);
          // An addRoom that landed between our count and our write has already
          // set the line to its own, newer count; we must not leave ours on
          // top. Recount after writing and settle on the latest number.
          const after = fixed.ok ? await roomCount(svc, r.id) : null;
          const settled = after !== null && after !== rooms
            ? await setRoomQuantity(env, r.stripe_subscription_id, after)
            : fixed;
          if (settled.ok) roomLinesFixed += 1;
          else failures.push({ restaurant_id: r.id, room_quantity: { billed, rooms, reason: settled.reason } });
        }
      }
      if (!planChanged && !periodChanged) continue;

      const billing = { plan, ...(periodEnd ? { current_period_end: periodEnd } : {}) };
      await svc.entity('Restaurant').update(r.id, billing);
      changed += 1;

      // Only when the plan itself moved. A period end sliding forward on a
      // healthy subscription every month is not a dispute anybody will ever
      // ask about; service stopping is.
      if (planChanged) {
        await recordAudit(env, null, {
          action: ACTIONS.BILLING_RECONCILED,
          restaurantId: r.id,
          detail: { plan, previous_plan: r.plan || 'trial', reason: sub.status },
        });
      }
    } catch (error) {
      failures.push({ restaurant_id: r.id, error: error.message });
    }
  }

  // Mains with no subscription (trial, or an operator-extended trial) still
  // have rooms whose plan and trial end must follow them; only the subscribed
  // loop above used to repair rooms, so these could drift and lose service.
  const unsubscribedMains = restaurants.filter((r) => !r.stripe_subscription_id && !r.demo && !r.parent_restaurant_id
    && restaurants.some((x) => x.parent_restaurant_id === r.id));
  for (const r of unsubscribedMains) {
    await syncRoomBilling(svc, r.id, { plan: r.plan ?? 'trial', trial_ends_at: r.trial_ends_at ?? null });
  }

  // After the restaurants, and isolated: a failure here must not undo or
  // hide the night's restaurant work above.
  let pro = { checked: 0, changed: 0, failures: [], truncated: false };
  try {
    pro = await reconcilePro(env, svc);
  } catch (error) {
    pro.failures.push({ pro: 'read_failed', error: error.message });
  }
  failures.push(...pro.failures);

  return {
    job: 'reconcile-billing',
    checked,
    changed,
    pro_checked: pro.checked,
    pro_changed: pro.changed,
    /**
     * The count the Sentry cron check reads (summaryFailed in
     * worker/lib/cron-monitor.js looks at `failed`, not `failures`). Without it
     * a night on which Stripe no longer knew a subscription, or a read broke,
     * checked in as healthy and nobody heard. Any failure now makes the
     * check-in `error`; the details stay in `failures` and the log line.
     */
    failed: failures.length,
    ...(pro.truncated ? { pro_truncated: MAX_PER_RUN } : {}),
    ...(roomLinesFixed ? { room_lines_fixed: roomLinesFixed } : {}),
    ...(failures.length ? { failures } : {}),
    ...(subscribed.length === MAX_PER_RUN ? { truncated: MAX_PER_RUN } : {}),
  };
}
