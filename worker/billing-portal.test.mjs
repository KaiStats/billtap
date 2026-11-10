/**
 * Self-serve billing: /api/billing-portal opens Stripe's customer portal only
 * for the signed-in owner, and a room opens its main restaurant's billing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { onRequestPost as billingPortal } from './routes/billing-portal.js';

const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_x',
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  SUPABASE_ANON_KEY: 'anon',
};

function stub({ user = { id: 'user_owner' }, restaurants = [], profiles = [] } = {}) {
  const original = globalThis.fetch;
  const stripe = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/auth/v1/user') {
      return user ? new Response(JSON.stringify(user), { status: 200 }) : new Response('{}', { status: 401 });
    }
    if (u.hostname === 'api.stripe.com') {
      stripe.push({ path: u.pathname, body: init.body ? new URLSearchParams(String(init.body)) : null });
      if (u.pathname.startsWith('/v1/subscriptions/')) {
        return new Response(JSON.stringify({ id: u.pathname.split('/').pop(), customer: 'cus_1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/x' }), { status: 200 });
    }
    const id = (u.searchParams.get('id') || '').replace('eq.', '');
    if (u.pathname.endsWith('/profiles')) {
      return new Response(JSON.stringify(profiles.filter((p) => p.id === id)), { status: 200 });
    }
    return new Response(JSON.stringify(restaurants.filter((r) => !id || r.id === id)), { status: 200 });
  };
  return { stripe, restore: () => { globalThis.fetch = original; } };
}

const call = (restaurantId) => billingPortal({
  env: ENV,
  request: new Request('https://billtap.app/api/billing-portal', {
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    body: JSON.stringify({ restaurant_id: restaurantId }),
  }),
});

const MAIN = { id: 'r_main', owner_id: 'user_owner', stripe_subscription_id: 'sub_main' };
const ROOM = { id: 'r_room', owner_id: 'user_owner', parent_restaurant_id: 'r_main' };

test('owner gets a portal URL for their customer, returning to the dashboard', async () => {
  const s = stub({ restaurants: [MAIN] });
  try {
    const res = await call('r_main');
    assert.equal(res.status, 200);
    assert.equal((await res.json()).url, 'https://billing.stripe.com/p/session/x');
    const portal = s.stripe.find((r) => r.path === '/v1/billing_portal/sessions');
    assert.equal(portal.body.get('customer'), 'cus_1');
    assert.equal(portal.body.get('return_url'), 'https://billtap.app/restaurant-dashboard');
  } finally { s.restore(); }
});

test('a room opens its main restaurant subscription', async () => {
  const s = stub({ restaurants: [MAIN, ROOM] });
  try {
    assert.equal((await call('r_room')).status, 200);
    assert.ok(s.stripe.some((r) => r.path === '/v1/subscriptions/sub_main'));
  } finally { s.restore(); }
});

test('someone else\'s restaurant is refused before Stripe is asked', async () => {
  const s = stub({ user: { id: 'user_attacker' }, restaurants: [MAIN] });
  try {
    assert.equal((await call('r_main')).status, 403);
    assert.equal(s.stripe.length, 0);
  } finally { s.restore(); }
});

test('signed out is 401; no subscription is 409', async () => {
  let s = stub({ user: null, restaurants: [MAIN] });
  try { assert.equal((await call('r_main')).status, 401); } finally { s.restore(); }
  s = stub({ restaurants: [{ id: 'r_trial', owner_id: 'user_owner' }] });
  try { assert.equal((await call('r_trial')).status, 409); } finally { s.restore(); }
});

const callPro = () => billingPortal({
  env: ENV,
  request: new Request('https://billtap.app/api/billing-portal', {
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    // A customer id in the body must be ignored: the caller's own row decides.
    body: JSON.stringify({ scope: 'pro', customer: 'cus_someone_else', restaurant_id: 'r_main' }),
  }),
});

test('a Pro subscriber opens the portal for their own customer, returning to the profile', async () => {
  const s = stub({ profiles: [{ id: 'user_owner', stripe_customer_id: 'cus_pro' }, { id: 'other', stripe_customer_id: 'cus_someone_else' }] });
  try {
    const res = await callPro();
    assert.equal(res.status, 200);
    assert.deepEqual(s.stripe.map((r) => r.path), ['/v1/billing_portal/sessions']);
    assert.equal(s.stripe[0].body.get('customer'), 'cus_pro');
    assert.equal(s.stripe[0].body.get('return_url'), 'https://billtap.app/profile');
  } finally { s.restore(); }
});

test('Pro portal: signed out is 401, never subscribed is 409, and Stripe is not asked', async () => {
  let s = stub({ user: null });
  try { assert.equal((await callPro()).status, 401); assert.equal(s.stripe.length, 0); } finally { s.restore(); }
  s = stub({ profiles: [{ id: 'user_owner', stripe_customer_id: null }] });
  try { assert.equal((await callPro()).status, 409); assert.equal(s.stripe.length, 0); } finally { s.restore(); }
});
