/**
 * Fixes from the October audit: operator injection through request bodies,
 * adoption by an unconfirmed email, prototype names reaching the handler
 * table, and rooms resolving to the main restaurant the owner is looking at.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS, onRequestPost } from './routes/functions.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

function stub(restaurants, user = { id: 'owner', email: 'owner@example.com' }) {
  const original = globalThis.fetch;
  const queries = [];
  const created = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify(user), { status: 200 });
    queries.push(u.search);
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'POST') {
      const row = { id: `new${created.length}`, ...JSON.parse(init.body) };
      created.push(row);
      return new Response(JSON.stringify([row]), { status: 201 });
    }
    if (method === 'PATCH') return new Response('[]', { status: 200 });
    const rows = restaurants.filter((row) => {
      for (const [k, v] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
        if (String(v).startsWith('eq.') && String(row[k]) !== String(v).slice(3)) return false;
      }
      return true;
    });
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { queries, created, restore: () => { globalThis.fetch = original; } };
}

const req = (headers = {}) => new Request('https://billtap.app/api/fn/x', { method: 'POST', headers: { Authorization: 'Bearer t', ...headers } });

test('getPublicRestaurant refuses an object slug instead of passing an operator through', async () => {
  const s = stub([{ id: 'r', slug: 'hidden', demo: true }]);
  try {
    const res = await HANDLERS.getPublicRestaurant({ env: ENV, body: { id: 'x', slug: { like: 'h*' } } });
    assert.equal(res.status, 400);
    assert.ok(!s.queries.some((q) => q.includes('like')), 'nothing reached the database');
  } finally { s.restore(); }
});

test('createSession refuses an object restaurant_slug', async () => {
  const s = stub([]);
  try {
    const res = await HANDLERS.createSession({ env: ENV, request: new Request('https://billtap.app/api/fn/createSession', { method: 'POST' }), body: { restaurant_slug: { neq: 'zz' }, items: [] } });
    assert.equal(res.status, 400);
  } finally { s.restore(); }
});

test('filter() refuses pattern operators outright', async () => {
  const { serviceRole } = await import('./lib/data.js');
  const s = stub([]);
  try {
    await assert.rejects(serviceRole(ENV).entity('Restaurant').filter({ slug: { like: 'a*' } }), /not allowed/);
    await serviceRole(ENV).entity('Restaurant').filter({ created_at: { gte: 1 } });
  } finally { s.restore(); }
});

test("prototype names are not handlers: /api/fn/constructor is a 404", async () => {
  const res = await onRequestPost({ env: ENV, request: new Request('https://billtap.app/api/fn/constructor', { method: 'POST', body: '{}' }), name: 'constructor' });
  assert.equal(res.status, 404);
});

test('an unconfirmed email does not adopt an unclaimed restaurant', async () => {
  const orphan = { id: 'o', slug: 'o', alert_email: 'owner@example.com', owner_id: null };
  const s = stub([orphan], { id: 'newcomer', email: 'owner@example.com', email_confirmed_at: null });
  try {
    const res = await HANDLERS.getMyRestaurantSummary({ env: ENV, request: req(), body: {} });
    const body = await res.json();
    assert.ok(!body.restaurant, 'the orphan was not handed over');
  } finally { s.restore(); }
});

test('addRoom attaches to the main restaurant picked in the switcher, not the first one', async () => {
  const a = { id: 'A', owner_id: 'owner', name: 'A', slug: 'a', created_date: '1', plan: 'trial' };
  const b = { id: 'B', owner_id: 'owner', name: 'B', slug: 'b', created_date: '2', plan: 'trial' };
  const s = stub([a, b]);
  try {
    const res = await HANDLERS.addRoom({ env: ENV, request: req({ 'X-BillTap-Room': 'B' }), body: { name: 'Patio' } });
    assert.equal(res.status, 200);
    assert.equal(s.created[0].parent_restaurant_id, 'B');
  } finally { s.restore(); }
});

// ── November audit ──────────────────────────────────────────────────────────

test('adoption is refused when the confirmation field is absent, not just null', async () => {
  // GoTrue omits email_confirmed_at for an unconfirmed user (omitempty), so the
  // earlier `'email_confirmed_at' in user` test let exactly these through.
  const orphan = { id: 'r1', slug: 'harrys', alert_email: 'owner@example.com', owner_id: null };
  const s = stub([orphan], { id: 'newcomer', email: 'owner@example.com' });
  try {
    const res = await HANDLERS.getMyRestaurantSummary({
      env: ENV,
      request: new Request('https://billtap.app/api/fn/getMyRestaurantSummary', { method: 'POST', headers: { authorization: 'Bearer x' } }),
      body: {},
    });
    assert.equal((await res.json()).restaurant, null);
  } finally { s.restore(); }
});

test('a payment handle cannot carry URL syntax into the diner\'s payment link', async () => {
  const session = { id: 's1', created_by_id: 'owner', participants: [], status: 'waiting', version: 1 };
  for (const handle of ['kai&amount=500', 'kai/../x?y=1', 'kai#frag', 'a%26b', 'javascript:alert(1)']) {
    const original = globalThis.fetch;
    let wrote = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'owner', email: 'o@example.com' }), { status: 200 });
      if ((init.method || 'GET') !== 'GET') wrote = true;
      return new Response(JSON.stringify([session]), { status: 200 });
    };
    try {
      const res = await HANDLERS.updateSplitSettings({
        env: ENV,
        request: new Request('https://billtap.app/api/fn/updateSplitSettings', { method: 'POST', headers: { authorization: 'Bearer x' } }),
        body: { session_id: 's1', host_payment_info: { method: 'venmo', handle } },
      });
      assert.equal(res.status, 400, handle);
      assert.equal(wrote, false, `${handle} must not be stored`);
    } finally { globalThis.fetch = original; }
  }
});

test('ordinary handles are still accepted', async () => {
  const session = { id: 's1', created_by_id: 'owner', participants: [], status: 'waiting', version: 1 };
  // Each with the app it belongs to: a $cashtag is not a Venmo handle, and a
  // phone number cannot be put in a Venmo or Cash App link.
  for (const [method, handle, stored] of [
    ['venmo', '@kai-stats', '@kai-stats'],
    ['venmo', 'kai_stats', '@kai_stats'],
    ['cashapp', '$KaiStats', '$KaiStats'],
    ['cashapp', 'KaiStats', '$KaiStats'],
    ['zelle', 'kai.s+tips@example.com', 'kai.s+tips@example.com'],
    ['zelle', '(702) 555-0100', '(702) 555-0100'],
  ]) {
    let written;
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'owner', email: 'o@example.com' }), { status: 200 });
      if ((init.method || 'GET') === 'PATCH') {
        const patch = JSON.parse(init.body);
        written = patch.host_payment_info;
        return new Response(JSON.stringify([{ ...session, ...patch }]), { status: 200 });
      }
      return new Response(JSON.stringify([session]), { status: 200 });
    };
    try {
      const res = await HANDLERS.updateSplitSettings({
        env: ENV,
        request: new Request('https://billtap.app/api/fn/updateSplitSettings', { method: 'POST', headers: { authorization: 'Bearer x' } }),
        body: { session_id: 's1', host_payment_info: { method, handle } },
      });
      assert.equal(res.status, 200, `${method} ${handle}`);
      assert.deepEqual(written, { method, handle: stored }, `${method} ${handle}`);
    } finally { globalThis.fetch = original; }
  }
});

test('a handle that belongs to a different app is refused, with a sentence the host can act on', async () => {
  const session = { id: 's1', created_by_id: 'owner', participants: [], status: 'waiting', version: 1 };
  for (const [method, handle, says] of [
    ['venmo', '(702) 555-0100', /Venmo needs your username/],
    ['cashapp', 'kai@example.com', /Cash App needs your \$Cashtag/],
    ['zelle', '@kai', /Zelle needs the email or US phone/],
  ]) {
    const original = globalThis.fetch;
    let wrote = false;
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'owner', email: 'o@example.com' }), { status: 200 });
      if ((init.method || 'GET') !== 'GET') wrote = true;
      return new Response(JSON.stringify([session]), { status: 200 });
    };
    try {
      const res = await HANDLERS.updateSplitSettings({
        env: ENV,
        request: new Request('https://billtap.app/api/fn/updateSplitSettings', { method: 'POST', headers: { authorization: 'Bearer x' } }),
        body: { session_id: 's1', host_payment_info: { method, handle } },
      });
      assert.equal(res.status, 400, `${method} ${handle}`);
      assert.match((await res.json()).error, says);
      assert.equal(wrote, false);
    } finally { globalThis.fetch = original; }
  }
});

test('createSession keeps a receipt image only from this project\'s own storage', async () => {
  const cases = [
    ['https://evil.example/pixel.gif', null],
    ['javascript:alert(1)', null],
    ['https://stub.supabase.co/storage/v1/object/public/other/x.jpg', null],
    ['https://stub.supabase.co/storage/v1/object/public/receipts/abc.jpg', 'https://stub.supabase.co/storage/v1/object/public/receipts/abc.jpg'],
  ];
  for (const [image_url, expected] of cases) {
    const s = stub([]);
    try {
      const res = await HANDLERS.createSession({
        env: ENV,
        request: new Request('https://billtap.app/api/fn/createSession', { method: 'POST' }),
        body: { title: 'Dinner', image_url, items: [{ name: 'Soup', price: 5 }] },
      });
      assert.equal(res.status, 200);
      assert.equal(s.created[0].image_url, expected, String(image_url));
    } finally { s.restore(); }
  }
});

test('the public restaurant list leaves out reference accounts and lapsed rooms', async () => {
  const day = 24 * 60 * 60 * 1000;
  const s = stub([
    { id: 'a', name: 'Paying', slug: 'paying', plan: 'active', current_period_end: Date.now() + 10 * day },
    { id: 'b', name: 'Prospect', slug: 'prospect', plan: 'trial', reference_account: true },
    { id: 'c', name: 'Lapsed', slug: 'lapsed', plan: 'trial', trial_ends_at: Date.now() - 90 * day },
    { id: 'd', name: 'Demo', slug: 'demo', demo: true, demo_expires_at: Date.now() + day },
  ]);
  try {
    const res = await HANDLERS.listRestaurants({ env: ENV });
    const names = (await res.json()).restaurants.map((r) => r.name);
    assert.deepEqual(names, ['Paying']);
  } finally { s.restore(); }
});
