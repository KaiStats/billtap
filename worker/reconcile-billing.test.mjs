/**
 * The job that lets `plan` move backwards.
 *
 * Without it `plan` only ever moved forward: verify-checkout wrote 'active'
 * when a browser returned from Stripe Checkout, and nothing wrote anything
 * else, ever. A restaurant that cancelled stayed 'active' in this database
 * permanently — so the enforcement in shared/entitlement.js would have had
 * nothing truthful to enforce against.
 *
 * There is no webhook. This polls instead, which is the right shape at this
 * size: no public endpoint, no signature verification, and a night that fails
 * costs nothing because the next night asks the same question.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { scheduled as reconcile } from './routes/reconcile-billing.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  STRIPE_SECRET_KEY: 'sk_test_123',
};

const SUBSCRIBED = () => ({
  id: 'r1', name: 'Test Kitchen', plan: 'active',
  stripe_subscription_id: 'sub_live_1',
  current_period_end: Date.UTC(2026, 7, 20),
});

/** Stubs Supabase and Stripe; `subs` maps subscription id to what Stripe says. */
function stub({ restaurants = [], profiles = [], subs = {}, stripeStatus = 200 } = {}) {
  const original = globalThis.fetch;
  const tables = { restaurants: structuredClone(restaurants), profiles: structuredClone(profiles), audit_log: [] };
  const asked = [];

  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'api.stripe.com') {
      const id = u.pathname.split('/').pop();
      asked.push(id);
      if (stripeStatus !== 200) return new Response(JSON.stringify({ error: {} }), { status: stripeStatus });
      if (typeof subs[id] === 'number') return new Response(JSON.stringify({ error: {} }), { status: subs[id] });
      return new Response(JSON.stringify(subs[id] || {}), { status: 200 });
    }
    const from = u.pathname.replace('/rest/v1/', '').split('?')[0];
    const rows = tables[from] || (tables[from] = []);
    const method = init.method || 'GET';
    if (method === 'PATCH') {
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      const hit = rows.filter((r) => String(r.id) === id);
      for (const r of hit) Object.assign(r, JSON.parse(init.body));
      return new Response(JSON.stringify(hit), { status: 200 });
    }
    if (method === 'POST') {
      rows.push(JSON.parse(init.body));
      return new Response(JSON.stringify([{}]), { status: 201 });
    }
    return new Response(JSON.stringify(rows), { status: 200 });
  };

  return { tables, asked, restore: () => { globalThis.fetch = original; } };
}

async function withStub(opts, fn) {
  const s = stub(opts);
  try { return await fn(s); } finally { s.restore(); }
}

test('a cancelled subscription stops being active here too', async () => {
  // The whole reason this job exists.
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'canceled', current_period_end: 1780000000 } },
  }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.equal(tables.restaurants[0].plan, 'cancelled');
    assert.equal(summary.changed, 1);
  });
});

test('a failed card becomes past_due, which still serves during grace', async () => {
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'past_due', current_period_end: 1780000000 } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants[0].plan, 'past_due');
  });
});

test('a healthy subscription has its period end moved forward', async () => {
  // What keeps a paying restaurant from ever reaching the staleness backstop.
  const renewed = Math.floor(Date.UTC(2026, 8, 20) / 1000);
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'active', current_period_end: renewed } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants[0].current_period_end, renewed * 1000);
    assert.equal(tables.restaurants[0].plan, 'active');
  });
});

test('a Stripe trial counts as active — they handed over a card', async () => {
  await withStub({
    restaurants: [{ ...SUBSCRIBED(), plan: 'trial' }],
    subs: { sub_live_1: { status: 'trialing', current_period_end: 1790000000 } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants[0].plan, 'active');
  });
});

test('a restaurant with no subscription is never touched', async () => {
  // On trial, clock is trial_ends_at, Stripe has never heard of them.
  const onTrial = { id: 'r2', plan: 'trial', trial_ends_at: 1790000000000, stripe_subscription_id: null };
  await withStub({ restaurants: [onTrial] }, async ({ tables, asked }) => {
    const summary = await reconcile(ENV);
    assert.deepEqual(asked, [], 'no API call for a restaurant Stripe does not know');
    assert.equal(summary.checked, 0);
    assert.equal(tables.restaurants[0].plan, 'trial');
  });
});

test('an unknown Stripe status changes nothing', async () => {
  // `incomplete` is a checkout that never finished. Knocking a restaurant off
  // a trial it is legitimately on, because of a status this build has not been
  // taught, is exactly the wrong direction to guess in.
  await withStub({
    restaurants: [{ ...SUBSCRIBED(), plan: 'trial' }],
    subs: { sub_live_1: { status: 'incomplete' } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants[0].plan, 'trial');
  });
});

test('a Stripe error leaves the row alone and is reported, not thrown', async () => {
  // A 404 means the id in our column does not resolve. Cutting service over
  // that would be destroying a subscription because of our own bad data.
  await withStub({ restaurants: [SUBSCRIBED()], stripeStatus: 404 }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.equal(tables.restaurants[0].plan, 'active', 'untouched');
    assert.equal(summary.failures.length, 1);
    assert.equal(summary.failures[0].status, 404);
  });
});

test('one restaurant failing does not stop the others', async () => {
  const second = { ...SUBSCRIBED(), id: 'r2', stripe_subscription_id: 'sub_live_2' };
  await withStub({
    restaurants: [SUBSCRIBED(), second],
    subs: { sub_live_2: { status: 'canceled' } },  // sub_live_1 answers {}
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants.find((r) => r.id === 'r2').plan, 'cancelled');
  });
});

test('a plan change is audited; a period sliding forward is not', async () => {
  // "Why did our service stop" is a dispute. A renewal date advancing every
  // month is not, and a row per restaurant per month would bury the ones that
  // matter.
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'canceled' } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.audit_log.length, 1);
    assert.equal(tables.audit_log[0].action, 'billing.reconciled');
  });

  const renewed = Math.floor(Date.UTC(2026, 8, 20) / 1000);
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'active', current_period_end: renewed } },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.deepEqual(tables.audit_log, [], 'a renewal is not a dispute');
  });
});

test('no Stripe key is a skip, not a failure', async () => {
  // A deployment where nobody has subscribed has nothing to reconcile.
  const summary = await reconcile({ ...ENV, STRIPE_SECRET_KEY: '' });
  assert.equal(summary.skipped, 'no_stripe_key');
});

test('the room line is set to the rooms that exist, and rooms are not checked as subscribers', async () => {
  const env = { ...ENV, STRIPE_ROOM_PRICE_ID: 'price_room' };
  const main = SUBSCRIBED();
  const room = (id) => ({ id, parent_restaurant_id: 'r1', plan: 'active', stripe_subscription_id: 'sub_live_1' });
  const sub = {
    status: 'active',
    current_period_end: Math.floor(Date.UTC(2026, 7, 20) / 1000),
    items: { data: [{ id: 'si_room', price: { id: 'price_room' }, quantity: 1 }] },
  };
  await withStub({ restaurants: [main, room('a'), room('b')], subs: { sub_live_1: sub } }, async ({ asked }) => {
    const sent = [];
    const inner = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('/v1/subscription_items/') && init.method === 'POST') sent.push(String(init.body));
      return inner(url, init);
    };
    try {
      const out = await reconcile(env);
      assert.equal(asked.filter((id) => id === 'sub_live_1').length, 2, 'the main once, plus the quantity lookup — not once per room');
      assert.equal(sent.length, 1);
      assert.match(sent[0], /quantity=2/);
      assert.equal(out.room_lines_fixed, 1);
    } finally { globalThis.fetch = inner; }
  });
});

test('rooms of a main with no subscription follow its plan and trial end', async () => {
  const main = { id: 'm', plan: 'trial', trial_ends_at: 999 };
  const room = { id: 'x', parent_restaurant_id: 'm', plan: 'trial', trial_ends_at: 1 };
  await withStub({ restaurants: [main, room] }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.restaurants.find((r) => r.id === 'x').trial_ends_at, 999);
  });
});

test('a room added while the nightly fix runs is billed: the job settles on the newer count', async () => {
  const env = { ...ENV, STRIPE_ROOM_PRICE_ID: 'price_room' };
  const sub = {
    status: 'active',
    current_period_end: Math.floor(Date.UTC(2026, 7, 20) / 1000),
    items: { data: [{ id: 'si_room', price: { id: 'price_room' }, quantity: 0 }] },
  };
  const room = (id) => ({ id, parent_restaurant_id: 'r1', plan: 'active' });
  await withStub({ restaurants: [SUBSCRIBED(), room('a')], subs: { sub_live_1: sub } }, async ({ tables }) => {
    const sent = [];
    const inner = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('/v1/subscription_items/') && init.method === 'POST') {
        sent.push(String(init.body));
        // addRoom lands right after our first write.
        if (sent.length === 1) tables.restaurants.push(room('b'));
      }
      return inner(url, init);
    };
    try {
      await reconcile(env);
      assert.equal(sent.length, 2);
      assert.match(sent[0], /quantity=1/);
      assert.match(sent[1], /quantity=2/, 'the newer count wins');
    } finally { globalThis.fetch = inner; }
  });
});

// ── Consumer Pro ────────────────────────────────────────────────────────────
//
// Pro used to be kept in step by the webhook alone. resolvePartyLimit honours
// Pro only while plan_expires_at is in the future, so a renewal event that
// never arrived dropped a paying subscriber to the free 10-person limit at the
// end of their period, and nothing re-read Stripe to repair it. The nightly
// pass now does, through the webhook's own read and apply.

const NOW_S = Math.floor(Date.now() / 1000);
const PRO = (over = {}) => ({
  id: 'u1', plan: 'pro', plan_expires_at: (NOW_S - 86400) * 1000,
  stripe_subscription_id: 'sub_pro_1', stripe_customer_id: 'cus_1', ...over,
});
const PRO_SUB = (over = {}) => ({
  id: 'sub_pro_1', status: 'active', customer: 'cus_1',
  current_period_end: NOW_S + 30 * 86400, metadata: { user_id: 'u1', kind: 'pro' }, ...over,
});

test('a Pro renewal the webhook missed is repaired from Stripe', async () => {
  await withStub({ profiles: [PRO()], subs: { sub_pro_1: PRO_SUB() } }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.equal(tables.profiles[0].plan, 'pro');
    assert.equal(tables.profiles[0].plan_expires_at, (NOW_S + 30 * 86400) * 1000, 'paid-through date moved forward');
    assert.equal(summary.pro_checked, 1);
    assert.equal(summary.pro_changed, 1);
  });
});

test('a Pro cancellation whose period is over is applied', async () => {
  await withStub({
    profiles: [PRO({ plan_expires_at: (NOW_S + 86400) * 1000 })],
    subs: { sub_pro_1: PRO_SUB({ status: 'canceled', current_period_end: NOW_S - 3600 }) },
  }, async ({ tables }) => {
    await reconcile(ENV);
    assert.equal(tables.profiles[0].plan, 'free');
  });
});

test('a healthy Pro row that already matches Stripe is not rewritten', async () => {
  const end = NOW_S + 30 * 86400;
  await withStub({
    profiles: [PRO({ plan_expires_at: end * 1000 })],
    subs: { sub_pro_1: PRO_SUB({ current_period_end: end }) },
  }, async ({ tables }) => {
    const before = JSON.stringify(tables.profiles[0]);
    const summary = await reconcile(ENV);
    assert.equal(summary.pro_changed, 0);
    assert.equal(JSON.stringify(tables.profiles[0]), before);
  });
});

test('a profile with no subscription is never asked about', async () => {
  await withStub({ profiles: [PRO({ stripe_subscription_id: null })] }, async ({ asked }) => {
    const summary = await reconcile(ENV);
    assert.deepEqual(asked, []);
    assert.equal(summary.pro_checked, 0);
  });
});

test('a subscription that names a different user is reported, not applied', async () => {
  await withStub({
    profiles: [PRO()],
    subs: { sub_pro_1: PRO_SUB({ metadata: { user_id: 'someone_else' } }) },
  }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.equal(tables.profiles[0].plan_expires_at, (NOW_S - 86400) * 1000, 'untouched');
    assert.ok(summary.failures.some((f) => f.profile_id === 'u1' && f.reason === 'user_mismatch'));
  });
});

test('a Pro subscription Stripe does not know is reported and left alone', async () => {
  await withStub({ profiles: [PRO()], subs: { sub_pro_1: 404 } }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.equal(tables.profiles[0].plan, 'pro');
    assert.ok(summary.failures.some((f) => f.profile_id === 'u1' && f.reason === 'not_found'));
  });
});

test('one Pro read failing does not stop the next', async () => {
  await withStub({
    profiles: [PRO({ id: 'u0', stripe_subscription_id: 'sub_broken' }), PRO()],
    subs: { sub_broken: 500, sub_pro_1: PRO_SUB() },
  }, async ({ tables }) => {
    const summary = await reconcile(ENV);
    assert.ok(summary.failures.some((f) => f.profile_id === 'u0'));
    assert.equal(tables.profiles.find((p) => p.id === 'u1').plan_expires_at, (NOW_S + 30 * 86400) * 1000);
  });
});

// ── A night with failures checks in as failed ──────────────────────────────
//
// The summary listed problems under `failures`, but the Sentry cron check
// (summaryFailed in worker/lib/cron-monitor.js) reads `failed`. So a night on
// which Stripe did not know a subscription, or a read broke, checked in as
// healthy and nobody heard about it.

test('a night with failures carries a failed count the cron check reads', async () => {
  const { summaryFailed } = await import('./lib/cron-monitor.js');
  await withStub({ restaurants: [SUBSCRIBED()], stripeStatus: 404 }, async () => {
    const summary = await reconcile(ENV);
    assert.equal(summary.failed, 1);
    assert.equal(summaryFailed(summary), true, 'checks in as error');
  });
  await withStub({ profiles: [PRO()], subs: { sub_pro_1: PRO_SUB({ metadata: { user_id: 'x' } }) } }, async () => {
    const summary = await reconcile(ENV);
    assert.equal(summaryFailed(summary), true, 'a Pro mismatch counts too');
  });
});

test('a clean night checks in as healthy', async () => {
  const { summaryFailed } = await import('./lib/cron-monitor.js');
  await withStub({
    restaurants: [SUBSCRIBED()],
    subs: { sub_live_1: { status: 'active', current_period_end: 1780000000 } },
  }, async () => {
    const summary = await reconcile(ENV);
    assert.equal(summary.failed, 0);
    assert.equal(summaryFailed(summary), false);
  });
});
