/**
 * Guest Recovery notes and history (migration 0042).
 *
 * What must hold: a note is never shown as saved unless it was stored; a
 * status still changes when the history table is missing (code deployed before
 * the SQL); only the owner writes; every change reaches the audit log, and a
 * note's text never does.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { HANDLERS } from './routes/functions.js';
import { NOTE_MAX, NOTES_PER_RATING, RECOVERY_STATUSES, cleanNote } from '../shared/guest-recovery.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

function stub({ user = 'user_1', ratings = [], events = [], noTable = false } = {}) {
  const original = globalThis.fetch;
  const writes = [];
  const tables = {
    restaurants: [{ id: 'r1', owner_id: 'user_1' }, { id: 'r2', owner_id: 'user_2' }],
    guest_ratings: ratings,
    guest_recovery_events: events,
  };
  let n = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname.includes('/auth/v1/user')) {
      return user ? new Response(JSON.stringify({ id: user }), { status: 200 }) : new Response('{}', { status: 401 });
    }
    const from = u.pathname.replace('/rest/v1/', '').split('?')[0];
    const method = init.method || 'GET';
    if (from === 'guest_recovery_events' && noTable) {
      return new Response(JSON.stringify({ code: '42P01', message: 'relation "guest_recovery_events" does not exist' }), { status: 404 });
    }
    const rows = (tables[from] || []).filter((row) => {
      for (const [key, value] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(key)) continue;
        if (String(value).startsWith('eq.') && String(row[key]) !== String(value).slice(3)) return false;
      }
      return true;
    });
    if (method === 'PATCH') {
      const data = JSON.parse(init.body);
      writes.push({ table: from, op: 'update', id: u.searchParams.get('id')?.slice(3), data });
      return new Response(JSON.stringify(rows.map((r) => ({ ...r, ...data }))), { status: 200 });
    }
    if (method === 'POST') {
      const data = JSON.parse(init.body);
      const row = { id: `ev${(n += 1)}`, ...data };
      tables[from] = [...(tables[from] || []), row];
      writes.push({ table: from, op: 'insert', data });
      return new Response(JSON.stringify([row]), { status: 201 });
    }
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { writes, tables, restore: () => { globalThis.fetch = original; } };
}

const req = () => new Request('https://billtap.app/api/fn/updateGuestRecovery', {
  method: 'POST', headers: { Authorization: 'Bearer token' },
});
function call(body) {
  const audits = [];
  const audit = async (entry) => { audits.push(entry); };
  return HANDLERS.updateGuestRecovery({ env: ENV, request: req(), body, audit })
    .then(async (res) => ({ res, data: await res.json(), audits }));
}
const LOW = () => [{ id: 'g1', restaurant_id: 'r1', stars: 2 }];

test('a note is stored with who and when, returned, and audited without its text', async () => {
  const s = stub({ ratings: LOW() });
  try {
    const { res, data, audits } = await call({ rating_id: 'g1', note: '  Comped dessert, Dana was happy.  ' });
    assert.equal(res.status, 200);
    const [ins] = s.writes.filter((w) => w.table === 'guest_recovery_events');
    assert.equal(ins.data.kind, 'note');
    assert.equal(ins.data.note, 'Comped dessert, Dana was happy.');
    assert.equal(ins.data.restaurant_id, 'r1');
    assert.equal(ins.data.actor_user_id, 'user_1');
    assert.ok(ins.data.created_at > 0);
    assert.equal(data.events.length, 1);
    assert.equal(data.events[0].note, 'Comped dessert, Dana was happy.');
    assert.equal(data.events[0].actor_user_id, undefined, 'the actor id does not travel to the browser');
    // A note alone leaves the rating untouched.
    assert.equal(s.writes.filter((w) => w.table === 'guest_ratings').length, 0);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'recovery.note_added');
    assert.deepEqual(audits[0].detail, { rating_id: 'g1', note_length: 31 });
    assert.ok(!JSON.stringify(audits).includes('Dana'), 'the note text never reaches the audit log');
  } finally { s.restore(); }
});

test('a status change is recorded in the history and the audit log, with what it was before', async () => {
  const s = stub({ ratings: [{ id: 'g1', restaurant_id: 'r1', stars: 2, recovery_status: 'handling', recovery_claimed_at: 111 }] });
  try {
    const { res, data, audits } = await call({ rating_id: 'g1', status: 'recovered' });
    assert.equal(res.status, 200);
    assert.equal(data.recovery_status, 'recovered');
    assert.equal(data.recovery_claimed_at, 111);
    const ins = s.writes.filter((w) => w.table === 'guest_recovery_events');
    assert.deepEqual(ins.map((w) => [w.data.kind, w.data.status]), [['status', 'recovered']]);
    assert.deepEqual(audits.map((a) => [a.action, a.detail]), [['recovery.updated', { rating_id: 'g1', status: 'recovered', previous: 'handling' }]]);
  } finally { s.restore(); }
});

test('a note and a status together: the note first, then the status', async () => {
  const s = stub({ ratings: LOW() });
  try {
    const { res, data } = await call({ rating_id: 'g1', status: 'follow_up', note: 'Call her Monday.' });
    assert.equal(res.status, 200);
    assert.deepEqual(data.events.map((e) => e.kind), ['note', 'status']);
    assert.deepEqual(s.writes.map((w) => `${w.table}:${w.op}`), ['guest_recovery_events:insert', 'guest_ratings:update', 'guest_recovery_events:insert']);
  } finally { s.restore(); }
});

test('before 0042 is applied: a status still changes, and a note is refused with nothing changed', async () => {
  const s = stub({ ratings: LOW(), noTable: true });
  try {
    const st = await call({ rating_id: 'g1', status: 'handling' });
    assert.equal(st.res.status, 200);
    assert.equal(st.data.recovery_status, 'handling');
    assert.deepEqual(st.data.events, []);
    assert.equal(s.writes.filter((w) => w.table === 'guest_ratings').length, 1);

    const before = s.writes.length;
    const nt = await call({ rating_id: 'g1', status: 'recovered', note: 'Comped dessert.' });
    assert.equal(nt.res.status, 503);
    assert.match(nt.data.error, /Nothing was changed/);
    assert.equal(s.writes.length, before, 'the status did not change when the note failed');
    assert.deepEqual(nt.audits, []);
  } finally { s.restore(); }
});

test("another restaurant's rating answers like a missing one, and nothing is written", async () => {
  const s = stub({ ratings: [{ id: 'g9', restaurant_id: 'r2', stars: 1 }] });
  try {
    const { res, audits } = await call({ rating_id: 'g9', note: 'hello' });
    assert.equal(res.status, 404);
    assert.equal(s.writes.length, 0);
    assert.deepEqual(audits, []);
  } finally { s.restore(); }
});

test('refused without a write: signed out, empty, blank, too long, nothing to change, unknown status', async () => {
  for (const [body, status, user] of [
    [{ rating_id: 'g1', note: 'x' }, 401, null],
    [{ rating_id: 'g1', note: '   ' }, 400],
    [{ rating_id: 'g1', note: 42 }, 400],
    [{ rating_id: 'g1', note: 'x'.repeat(NOTE_MAX + 1) }, 400],
    [{ rating_id: 'g1' }, 400],
    [{ rating_id: 'g1', status: 'done', note: 'ok' }, 400],
  ]) {
    const s = stub({ ratings: LOW(), user: user === undefined ? 'user_1' : user });
    try {
      const { res } = await call(body);
      assert.equal(res.status, status, JSON.stringify(body).slice(0, 60));
      assert.equal(s.writes.length, 0);
    } finally { s.restore(); }
  }
});

test('a note at exactly the limit is kept whole', async () => {
  const s = stub({ ratings: LOW() });
  try {
    const { res } = await call({ rating_id: 'g1', note: 'y'.repeat(NOTE_MAX) });
    assert.equal(res.status, 200);
    assert.equal(s.writes[0].data.note.length, NOTE_MAX);
  } finally { s.restore(); }
});

test('a rating holds a bounded number of notes', async () => {
  const events = Array.from({ length: NOTES_PER_RATING }, (_, i) => ({ id: `n${i}`, rating_id: 'g1', restaurant_id: 'r1', kind: 'note', note: 'n', created_at: i }));
  const s = stub({ ratings: LOW(), events });
  try {
    const { res } = await call({ rating_id: 'g1', note: 'one more' });
    assert.equal(res.status, 409);
    assert.equal(s.writes.length, 0);
  } finally { s.restore(); }
});

test('cleanNote drops control characters, keeps line breaks, and treats blank as nothing', () => {
  assert.equal(cleanNote('a\u0000b\nc\u0007'), 'ab\nc');
  assert.equal(cleanNote(' \n\t '), null);
  assert.equal(cleanNote(undefined), null);
  assert.equal(cleanNote('x'.repeat(NOTE_MAX + 5)).length, NOTE_MAX + 5, 'not cut short: too long is refused, not trimmed');
});

test('the dashboard carries each low rating\'s history, oldest first, without restaurant or actor ids', async () => {
  const s = stub({
    ratings: LOW(),
    events: [
      { id: 'e2', restaurant_id: 'r1', rating_id: 'g1', kind: 'note', note: 'Comped.', actor_user_id: 'user_1', created_at: 200 },
      { id: 'e1', restaurant_id: 'r1', rating_id: 'g1', kind: 'status', status: 'handling', actor_user_id: 'user_1', created_at: 100 },
      { id: 'x1', restaurant_id: 'r2', rating_id: 'g9', kind: 'note', note: 'Not yours', actor_user_id: 'user_2', created_at: 150 },
    ],
  });
  try {
    const res = await HANDLERS.getRestaurantDashboardData({ env: ENV, request: req(), body: {} });
    const data = await res.json();
    assert.deepEqual(data.recovery_events, {
      g1: [
        { id: 'e1', kind: 'status', status: 'handling', created_at: 100 },
        { id: 'e2', kind: 'note', note: 'Comped.', created_at: 200 },
      ],
    });
  } finally { s.restore(); }
});

test('the dashboard loads as before when there is no history, or no table yet', async () => {
  for (const opts of [{}, { noTable: true }]) {
    const s = stub({ ratings: LOW(), ...opts });
    try {
      const res = await HANDLERS.getRestaurantDashboardData({ env: ENV, request: req(), body: {} });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal('recovery_events' in data, false);
      assert.equal(data.ratings.length, 1);
    } finally { s.restore(); }
  }
});

test('migration 0042 allows exactly the statuses and note length the code uses', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0042_recovery_notes.sql', import.meta.url), 'utf8');
  const allowed = sql.match(/status in\s*\(([^)]*)\)/)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(allowed.sort(), [...RECOVERY_STATUSES].sort());
  assert.match(sql, new RegExp(`char_length\\(note\\) between 1 and ${NOTE_MAX}`));
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table guest_recovery_events from public, anon, authenticated/);
  assert.match(sql, /references guest_ratings\(id\) on delete cascade/);
  assert.match(sql, /created_date/, 'readAll orders by created_date');
});
