/**
 * Multi-room owners: the room header can only pick among the caller's own
 * restaurants, the switcher lists main-then-rooms, and billing written to the
 * main restaurant is copied to its rooms.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { syncRoomBilling } from './lib/rooms.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

function stub(restaurants) {
  const original = globalThis.fetch;
  const writes = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: 'owner', email: 'owner@example.com' }), { status: 200 });
    }
    const table = u.pathname.replace('/rest/v1/', '');
    const method = init.method || 'GET';
    if (method === 'PATCH') {
      writes.push({ table, id: u.searchParams.get('id')?.slice(3), data: JSON.parse(init.body) });
      return new Response('[]', { status: 200 });
    }
    const rows = (table === 'restaurants' ? restaurants : []).filter((row) => {
      for (const [k, v] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
        if (String(v).startsWith('eq.') && String(row[k]) !== String(v).slice(3)) return false;
      }
      return true;
    });
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { writes, restore: () => { globalThis.fetch = original; } };
}

const ROWS = [
  { id: 'main', owner_id: 'owner', name: "Winchell's", slug: 'w', created_date: '1', plan: 'active' },
  { id: 'room2', owner_id: 'owner', name: "Winchell's – Summerlin", slug: 'w2', created_date: '2', parent_restaurant_id: 'main', plan: 'active' },
  { id: 'demo', owner_id: 'owner', name: 'Demo', slug: 'd', created_date: '3', demo: true },
  { id: 'theirs', owner_id: 'someone', name: 'Not yours', slug: 'x', created_date: '0', plan: 'active' },
];

const req = (name, room) => new Request(`https://billtap.app/api/fn/${name}`, {
  method: 'POST',
  headers: { Authorization: 'Bearer t', ...(room ? { 'X-BillTap-Room': room } : {}) },
});

async function summaryFor(room) {
  const res = await HANDLERS.getMyRestaurantSummary({ env: ENV, request: req('getMyRestaurantSummary', room), body: {} });
  return res.json();
}

test('the room header picks one of the owner\'s rooms, and nothing else', async () => {
  const s = stub(ROWS);
  try {
    const pickedRoom = JSON.stringify(await summaryFor('room2'));
    assert.match(pickedRoom, /Summerlin/);
    const defaulted = JSON.stringify(await summaryFor());
    assert.match(defaulted, /Winchell's"/);
    assert.doesNotMatch(JSON.stringify(await summaryFor('theirs')), /Not yours/, 'another owner\'s id falls back');
    assert.doesNotMatch(JSON.stringify(await summaryFor('demo')), /"Demo"/, 'a demo is never picked');
  } finally { s.restore(); }
});

test('listMyRooms lists the main restaurant first and leaves out demos', async () => {
  const s = stub(ROWS);
  try {
    const res = await HANDLERS.listMyRooms({ env: ENV, request: req('listMyRooms') });
    const { rooms } = await res.json();
    assert.deepEqual(rooms.map((r) => [r.id, r.main]), [['main', true], ['room2', false]]);
  } finally { s.restore(); }
});

test('billing written to the main restaurant is copied to its rooms only', async () => {
  const s = stub(ROWS);
  try {
    const { serviceRole } = await import('./lib/data.js');
    const n = await syncRoomBilling(serviceRole(ENV), 'main', { plan: 'past_due', current_period_end: 5, billing_address: { state: 'NV' } });
    assert.equal(n, 1);
    assert.deepEqual(s.writes, [{ table: 'restaurants', id: 'room2', data: { plan: 'past_due', current_period_end: 5 } }]);
  } finally { s.restore(); }
});
