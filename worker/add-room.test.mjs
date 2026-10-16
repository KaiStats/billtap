/**
 * Self-serve rooms: "Add a room" bills the $99 room line before it creates the
 * room (and creates nothing when Stripe refuses), the all-rooms summary only
 * covers the owner's own rows, and the monthly email folds rooms into one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { roomStats, setRoomQuantity, roomPriceId, LIVE_ROOM_PRICE } from './lib/rooms.js';
import { combineRooms } from './routes/monthly-report.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
  STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_ROOM_PRICE_ID: 'price_room',
};

function stub(restaurants, { stripeOk = true, items = [], ratings = [], createFails = false } = {}) {
  const original = globalThis.fetch;
  const created = [];
  const stripe = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    if (u.pathname.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: 'owner', email: 'owner@example.com' }), { status: 200 });
    }
    if (u.hostname === 'api.stripe.com') {
      stripe.push({ method, path: u.pathname, body: init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : null });
      if (method === 'GET') return new Response(JSON.stringify({ id: 'sub_1', items: { data: items } }), { status: 200 });
      return new Response(JSON.stringify(stripeOk ? { id: 'si_1' } : { error: { message: 'no' } }), { status: stripeOk ? 200 : 402 });
    }
    const table = u.pathname.replace('/rest/v1/', '');
    if (method === 'POST') {
      if (createFails) return new Response('{"message":"boom"}', { status: 500 });
      const row = { id: `new${created.length}`, ...JSON.parse(init.body) };
      created.push(row);
      restaurants.push(row);
      return new Response(JSON.stringify([row]), { status: 201 });
    }
    const source = table === 'restaurants' ? restaurants : table === 'guest_ratings' ? ratings : [];
    const rows = source.filter((row) => {
      for (const [k, v] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
        if (String(v).startsWith('eq.') && String(row[k]) !== String(v).slice(3)) return false;
      }
      return true;
    });
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { created, stripe, restore: () => { globalThis.fetch = original; } };
}

const req = () => new Request('https://billtap.app/api/fn/x', { method: 'POST', headers: { Authorization: 'Bearer t' } });
const addRoom = (env, name) => HANDLERS.addRoom({ env, request: req(), body: { name } });

const TRIAL = { id: 'main', owner_id: 'owner', name: "Winchell's", slug: 'w', created_date: '1', plan: 'trial', trial_ends_at: 99, alert_email: 'a@x.com' };
const PAID = { ...TRIAL, plan: 'active', stripe_subscription_id: 'sub_1', current_period_end: 5 };

test('on the trial, a room is created with the main restaurant\'s plan and nothing is charged', async () => {
  const s = stub([TRIAL]);
  try {
    const res = await addRoom(ENV, 'Patio');
    assert.equal(res.status, 200);
    assert.equal(s.stripe.length, 0);
    assert.equal(s.created.length, 1);
    const room = s.created[0];
    assert.equal(room.parent_restaurant_id, 'main');
    assert.equal(room.owner_id, 'owner');
    assert.equal(room.plan, 'trial');
    assert.equal(room.trial_ends_at, 99);
    assert.equal(room.name, "Winchell's – Patio");
  } finally { s.restore(); }
});

test('on a paid plan, the $99 line is set before the room is created, then settled on the real count', async () => {
  const s = stub([PAID, { id: 'r1', owner_id: 'owner', parent_restaurant_id: 'main', slug: 'w-1' }], { items: [{ id: 'si_room', price: { id: 'price_room' } }] });
  try {
    const res = await addRoom(ENV, 'Bar');
    assert.equal(res.status, 200);
    const updates = s.stripe.filter((x) => x.path === '/v1/subscription_items/si_room');
    assert.deepEqual(updates.map((u) => u.body.quantity), ['2', '2'], 'charged for 2, then confirmed at the 2 that exist');
    assert.equal(updates[0].body.proration_behavior, 'create_prorations');
    assert.equal(s.created[0].stripe_subscription_id, 'sub_1');
  } finally { s.restore(); }
});

test('a room another request added meanwhile is billed too: the line ends at the real count', async () => {
  const rows = [PAID, { id: 'r1', owner_id: 'owner', parent_restaurant_id: 'main', slug: 'w-1' }];
  const s = stub(rows, { items: [{ id: 'si_room', price: { id: 'price_room' } }] });
  // A concurrent add lands between this request's count and its recount.
  const original = globalThis.fetch;
  let once = false;
  globalThis.fetch = async (url, init) => {
    if (!once && String(url).includes('/v1/subscription_items/si_room')) {
      once = true;
      rows.push({ id: 'r_other', owner_id: 'owner', parent_restaurant_id: 'main', slug: 'w-x' });
    }
    return original(url, init);
  };
  try {
    assert.equal((await addRoom(ENV, 'Bar')).status, 200);
    const updates = s.stripe.filter((x) => x.path === '/v1/subscription_items/si_room');
    assert.equal(updates.at(-1).body.quantity, '3');
  } finally { globalThis.fetch = original; s.restore(); }
});

test('when the room cannot be created, the charge is put back to the rooms that exist', async () => {
  const s = stub([PAID, { id: 'r1', owner_id: 'owner', parent_restaurant_id: 'main', slug: 'w-1' }],
    { items: [{ id: 'si_room', price: { id: 'price_room' } }], createFails: true });
  try {
    const res = await addRoom(ENV, 'Bar');
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /Nothing was charged/);
    const updates = s.stripe.filter((x) => x.path === '/v1/subscription_items/si_room');
    assert.deepEqual(updates.map((u) => u.body.quantity), ['2', '1']);
  } finally { s.restore(); }
});

test('when Stripe refuses, no room is created', async () => {
  const s = stub([PAID], { stripeOk: false });
  try {
    const res = await addRoom(ENV, 'Bar');
    assert.equal(res.status, 502);
    assert.equal(s.created.length, 0);
  } finally { s.restore(); }
});

test('a name is required, and an owner with no restaurant cannot add a room', async () => {
  let s = stub([TRIAL]);
  try { assert.equal((await addRoom(ENV, '  ')).status, 400); } finally { s.restore(); }
  s = stub([{ ...TRIAL, owner_id: 'someone' }]);
  try { assert.equal((await addRoom(ENV, 'Patio')).status, 409); } finally { s.restore(); }
});

test('setRoomQuantity adds a new line when there is none, and a live key falls back to the live price', async () => {
  const s = stub([]);
  try {
    assert.deepEqual(await setRoomQuantity(ENV, 'sub_1', 1), { ok: true });
    const add = s.stripe.find((x) => x.path === '/v1/subscription_items' && x.method === 'POST');
    assert.deepEqual([add.body.subscription, add.body.price, add.body.quantity], ['sub_1', 'price_room', '1']);
  } finally { s.restore(); }
  assert.equal(roomPriceId({ STRIPE_SECRET_KEY: 'sk_live_x' }), LIVE_ROOM_PRICE);
  assert.equal(roomPriceId({ STRIPE_SECRET_KEY: 'sk_test_x' }), null);
});

test('getRoomsSummary covers the main restaurant and its rooms, with totals', async () => {
  const now = Date.now();
  const rows = [PAID, { id: 'r1', owner_id: 'owner', name: 'Room', parent_restaurant_id: 'main' },
    { id: 'theirs', owner_id: 'someone', name: 'Nope' }];
  const ratings = [
    { restaurant_id: 'main', stars: 5, created_at: now, routed_to_google: true },
    { restaurant_id: 'r1', stars: 2, created_at: now },
    { restaurant_id: 'r1', stars: 4, created_at: now - 40 * 864e5 },
  ];
  const s = stub(rows, { ratings });
  try {
    const { rooms, totals } = await (await HANDLERS.getRoomsSummary({ env: ENV, request: req() })).json();
    assert.deepEqual(rooms.map((r) => [r.id, r.ratings]), [['main', 1], ['r1', 1]]);
    assert.deepEqual(totals, { ratings: 2, average: 3.5, low: 1, google: 1 });
  } finally { s.restore(); }
});

test('roomStats counts only the last 30 days', () => {
  const now = 1e12;
  const stats = roomStats({ rating_threshold: 3 }, [{ stars: 3, created_at: now }, { stars: 5, created_at: now - 31 * 864e5 }], now);
  assert.equal(stats.ratings, 1);
  assert.equal(stats.low, 1);
});

test('combineRooms gives the main report an exact All rooms table and keeps every room\'s own report', () => {
  const restaurants = [{ id: 'm' }, { id: 'r1', parent_restaurant_id: 'm' }, { id: 'r2', parent_restaurant_id: 'm' }];
  const reports = [
    // [1,1,2] and [1]: averages round to 1.3 and 1, but the true total is 1.3 (5/4 = 1.25).
    { restaurant_id: 'm', restaurant_name: 'Main', to: 'a@x.com', ratings: 3, average: 1.3, stars_total: 4, caught: 3, routed: 1 },
    { restaurant_id: 'r1', restaurant_name: 'Patio', to: 'a@x.com', ratings: 1, average: 1, stars_total: 1, caught: 1, routed: 0, finance: { rows: [] } },
    { restaurant_id: 'r2', restaurant_name: 'Downtown', to: 'mgr@x.com', ratings: 0, average: null, stars_total: 0, caught: 0, routed: 0 },
  ];
  const out = combineRooms(restaurants, reports);
  assert.deepEqual(out.map((r) => r.restaurant_id), ['m', 'r1', 'r2'], 'every room keeps its own full report');
  assert.ok(out[1].finance, 'a room\'s finance section is untouched');
  assert.equal(out[0].rooms.length, 3);
  assert.deepEqual(out[0].rooms_total, { ratings: 4, average: 1.3, caught: 4, routed: 1 });
});
