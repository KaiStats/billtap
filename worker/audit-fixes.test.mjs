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
