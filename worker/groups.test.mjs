/**
 * Groups, through the real handlers, against an in-memory PostgREST.
 *
 * What these hold: anyone with the link can read and only the edit key (or the
 * signed-in creator) can change; the server recomputes every share; repeating
 * rent is added once however many phones open the group; a removed member who
 * was part of the history is kept; and the edit key's hash never leaves.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { balances } from '../shared/group-ledger.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

const req = (name, token) => new Request(`https://billtap.app/api/fn/${name}`, {
  method: 'POST',
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

async function call(name, body, token) {
  const res = await HANDLERS[name]({ env: ENV, request: req(name, token), body });
  return { status: res.status, data: await res.json() };
}

async function newGroup(extra = {}) {
  const { data } = await call('createGroup', { name: 'Lake trip', kind: 'trip', members: ['Ana', 'Ben', 'Cy', 'ben'], ...extra });
  return data;
}

test('createGroup returns the edit key once, stores only its hash, and dedupes names', async () => {
  const db = fakeDb();
  try {
    const data = await newGroup();
    assert.ok(data.edit_key.length >= 30);
    assert.match(data.group.id, /^g_/);
    assert.equal(data.group.edit_key_hash, undefined, 'the hash never leaves the Worker');
    assert.deepEqual(data.group.members.map((m) => m.name), ['Ana', 'Ben', 'Cy']);
    const stored = db.tables.groups.get(data.group.id);
    assert.ok(stored.edit_key_hash && stored.edit_key_hash !== data.edit_key);

    const bad = await call('createGroup', { name: '  ', members: ['A'] });
    assert.equal(bad.status, 400);
  } finally { db.restore(); }
});

test('the link reads, only the edit key writes', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const [ana, ben, cy] = group.members.map((m) => m.id);
    const entry = { description: 'Groceries', amount: '90', paid_by: ana, split: { mode: 'equal', members: [ana, ben, cy] } };

    await assert.rejects(
      HANDLERS.addGroupEntry({ env: ENV, request: req('addGroupEntry'), body: { group_id: group.id, entry } }),
      (e) => e.status === 403,
    );
    await assert.rejects(
      HANDLERS.addGroupEntry({ env: ENV, request: req('addGroupEntry'), body: { group_id: group.id, edit_key: 'nope', entry } }),
      (e) => e.status === 403,
    );
    const ok = await call('addGroupEntry', { group_id: group.id, edit_key, entry });
    assert.equal(ok.status, 200);

    const view = await call('getGroup', { group_id: group.id });
    assert.equal(view.data.can_edit, false);
    assert.equal(view.data.entries.length, 1);
    assert.equal(view.data.group.edit_key_hash, undefined);
    const asEditor = await call('getGroup', { group_id: group.id, edit_key });
    assert.equal(asEditor.data.can_edit, true);
  } finally { db.restore(); }
});

test('a signed-in creator can edit from a device without the key', async () => {
  const db = fakeDb({ user: { id: '11111111-1111-1111-1111-111111111111', email: 'a@example.com' } });
  try {
    const { group } = await (async () => (await call('createGroup', { name: 'Home', kind: 'home', members: ['Me', 'Roomie'] }, 'tok')).data)();
    const view = await call('getGroup', { group_id: group.id }, 'tok');
    assert.equal(view.data.can_edit, true);
    const mine = await call('listMyGroups', {}, 'tok');
    assert.deepEqual(mine.data.groups.map((g) => g.id), [group.id]);
  } finally { db.restore(); }
});

test('the server recomputes shares and ignores what the client claims', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const [ana, ben] = group.members.map((m) => m.id);
    const { data } = await call('addGroupEntry', {
      group_id: group.id, edit_key,
      entry: { description: 'Cabin', amount: '100', paid_by: ana, split: { mode: 'equal', members: [ana, ben] }, owed: { [ben]: 1 } },
    });
    assert.deepEqual(data.entry.owed, { [ana]: 5000, [ben]: 5000 });
    const bad = await call('addGroupEntry', {
      group_id: group.id, edit_key,
      entry: { description: 'Cabin', amount: '100', paid_by: ana, split: { mode: 'exact', amounts: { [ana]: 1 } } },
    });
    assert.equal(bad.status, 400);
    assert.match(bad.data.error, /short of the total/);
  } finally { db.restore(); }
});

test('monthly rent is added once per month, however many times the group is opened', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup({ kind: 'home' });
    const [ana, ben] = group.members.map((m) => m.id);
    // Started three months ago: the first is created now, the next two on read.
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 2);
    const startOn = start.toISOString().slice(0, 10);
    await call('addGroupEntry', {
      group_id: group.id, edit_key,
      entry: { description: 'Rent', amount: '2400', paid_by: ana, split: { mode: 'equal', members: [ana, ben] }, occurred_on: startOn, repeat: 'month' },
    });
    const first = await call('getGroup', { group_id: group.id });
    const [second] = await Promise.all([call('getGroup', { group_id: group.id }), call('getGroup', { group_id: group.id })]);
    const rent = second.data.entries.filter((e) => e.description === 'Rent');
    assert.equal(rent.length, 3, 'one per month, never doubled');
    assert.equal(first.data.entries.length, 3);
    assert.ok(rent.every((e) => e.recurring_id && e.category === 'rent'));
    assert.ok(second.data.group.recurring[0].last_on > startOn);

    const ruleId = second.data.group.recurring[0].id;
    const stopped = await call('stopRecurring', { group_id: group.id, edit_key, rule_id: ruleId });
    assert.deepEqual(stopped.data.group.recurring, []);
  } finally { db.restore(); }
});

test('settling up, deleting with undo, and the balances that follow', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const ids = group.members.map((m) => m.id);
    const [ana, ben, cy] = ids;
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Gas', amount: '60', paid_by: ana, split: { mode: 'equal', members: ids } } });
    const pay = await call('addGroupEntry', { group_id: group.id, edit_key, entry: { type: 'payment', from: ben, to: ana, amount: '20', method: 'venmo' } });
    let view = await call('getGroup', { group_id: group.id });
    assert.deepEqual(balances(ids, view.data.entries), { [ana]: 2000, [ben]: 0, [cy]: -2000 });

    await call('deleteGroupEntry', { group_id: group.id, edit_key, entry_id: pay.data.entry.id });
    view = await call('getGroup', { group_id: group.id });
    assert.deepEqual(balances(ids, view.data.entries), { [ana]: 4000, [ben]: -2000, [cy]: -2000 });

    await call('deleteGroupEntry', { group_id: group.id, edit_key, entry_id: pay.data.entry.id, undo: true });
    view = await call('getGroup', { group_id: group.id });
    assert.equal(view.data.entries.length, 2);
  } finally { db.restore(); }
});

test('removing a member who is in the history keeps them, marked as left', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const [ana, ben, cy] = group.members;
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Pizza', amount: '30', paid_by: ana.id, split: { mode: 'equal', members: [ana.id, ben.id] } } });
    const { data } = await call('updateGroup', {
      group_id: group.id, edit_key, name: 'Lake trip 2026',
      members: [{ id: ana.id, name: 'Ana', payment: { method: 'venmo', handle: 'ana-r' } }, { name: 'Dee' }],
    });
    const byName = Object.fromEntries(data.group.members.map((m) => [m.name, m]));
    assert.equal(data.group.name, 'Lake trip 2026');
    assert.deepEqual(byName.Ana.payment, { method: 'venmo', handle: '@ana-r' });
    assert.equal(byName.Ben.left, true, 'Ben is in an expense, so he stays');
    assert.equal(byName[cy.name], undefined, 'Cy never took part, so Cy is removed');
    assert.ok(byName.Dee.id.startsWith('m_'));
  } finally { db.restore(); }
});

test('deleteGroup removes the group and its entries, and needs the key', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const ana = group.members[0].id;
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'X', amount: '1', paid_by: ana, split: { mode: 'equal', members: [ana] } } });
    await assert.rejects(HANDLERS.deleteGroup({ env: ENV, request: req('deleteGroup'), body: { group_id: group.id } }), (e) => e.status === 403);
    const res = await call('deleteGroup', { group_id: group.id, edit_key });
    assert.equal(res.data.deleted, true);
    assert.equal(db.tables.groups.size, 0);
    assert.equal(db.tables.group_entries.size, 0);
    await assert.rejects(HANDLERS.getGroup({ env: ENV, request: req('getGroup'), body: { group_id: group.id } }), (e) => e.status === 404);
  } finally { db.restore(); }
});

test('a malformed group id is refused before any read', async () => {
  const db = fakeDb();
  try {
    await assert.rejects(HANDLERS.getGroup({ env: ENV, request: req('getGroup'), body: { group_id: '../sessions' } }), (e) => e.status === 400);
  } finally { db.restore(); }
});

test('the retention sweep deletes only groups idle for eighteen months', async () => {
  const db = fakeDb();
  try {
    const { sweepIdleGroups, GROUP_IDLE_DAYS } = await import('./routes/retention.js');
    const { serviceRole } = await import('./lib/data.js');
    const now = Date.parse('2026-11-17T00:00:00Z');
    const day = 86400000;
    db.tables.groups.set('g_old', { id: 'g_old', last_activity_at: new Date(now - (GROUP_IDLE_DAYS + 1) * day).toISOString() });
    db.tables.groups.set('g_new', { id: 'g_new', last_activity_at: new Date(now - 10 * day).toISOString() });
    // The fake understands eq and is.null only, so hand it the filtered read.
    const svc = serviceRole(ENV);
    const realEntity = svc.entity;
    svc.entity = (name) => {
      const api = realEntity(name);
      if (name !== 'Group') return api;
      return { ...api, filter: async (q) => [...db.tables.groups.values()].filter((g) => g.last_activity_at < q.last_activity_at.lt) };
    };
    const summary = await sweepIdleGroups(ENV, svc, { now });
    assert.deepEqual(summary, { considered: 1, deleted: 1, failed: 0 });
    assert.deepEqual([...db.tables.groups.keys()], ['g_new']);
  } finally { db.restore(); }
});

// ── Round two: settlement, currency, saved groups, group Pro ────────────────

test('a payment reported from a view link waits; the bookkeeper confirms or rejects it', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const ids = group.members.map((m) => m.id);
    const [ana, ben] = ids;
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Gas', amount: '60', paid_by: ana, split: { mode: 'equal', members: ids } } });

    // Ben has only the view link.
    const reported = await call('reportGroupPayment', { group_id: group.id, payment: { from: ben, to: ana, amount: '20', method: 'venmo' } });
    assert.equal(reported.data.entry.status, 'reported');
    let view = await call('getGroup', { group_id: group.id });
    assert.equal(balances(ids, view.data.entries)[ben], -2000, 'not counted until confirmed');

    await assert.rejects(
      HANDLERS.confirmGroupPayment({ env: ENV, request: req('confirmGroupPayment'), body: { group_id: group.id, entry_id: reported.data.entry.id, decision: 'confirm' } }),
      (e) => e.status === 403,
      'a view link cannot confirm its own payment',
    );
    await call('confirmGroupPayment', { group_id: group.id, edit_key, entry_id: reported.data.entry.id, decision: 'confirm' });
    view = await call('getGroup', { group_id: group.id });
    assert.equal(balances(ids, view.data.entries)[ben], 0);

    const second = await call('reportGroupPayment', { group_id: group.id, payment: { from: ben, to: ana, amount: '5' } });
    await call('confirmGroupPayment', { group_id: group.id, edit_key, entry_id: second.data.entry.id, decision: 'reject' });
    view = await call('getGroup', { group_id: group.id });
    assert.equal(balances(ids, view.data.entries)[ben], 0, 'a rejected report never counts');

    // Reported by the bookkeeper: confirmed straight away.
    const own = await call('reportGroupPayment', { group_id: group.id, edit_key, payment: { from: ids[2], to: ana, amount: '20', method: 'cash' } });
    assert.equal(own.data.entry.status, 'confirmed');
  } finally { db.restore(); }
});

test('an expense in another currency is converted once and still adds up', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup({ currency: 'USD' });
    const ids = group.members.map((m) => m.id);
    const { data } = await call('addGroupEntry', {
      group_id: group.id, edit_key,
      entry: { description: 'Hotel in Lisbon', orig_currency: 'EUR', orig_amount: '300', fx_rate: 1.0837, paid_by: ids[0], split: { mode: 'equal', members: ids } },
    });
    assert.equal(data.entry.amount_cents, 32511);
    assert.equal(data.entry.orig_amount_cents, 30000);
    assert.equal(data.entry.orig_currency, 'EUR');
    assert.equal(Object.values(data.entry.owed).reduce((a, b) => a + b, 0), 32511);
    const bad = await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'X', orig_currency: 'EUR', orig_amount: '1', paid_by: ids[0], split: { mode: 'equal', members: ids } } });
    assert.match(bad.data.error, /exchange rate/);
  } finally { db.restore(); }
});

test('the currency can be set before the first expense and not after', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const ok = await call('updateGroup', { group_id: group.id, edit_key, currency: 'EUR' });
    assert.equal(ok.data.group.currency, 'EUR');
    const ana = group.members[0].id;
    await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Wine', amount: '10', paid_by: ana, split: { mode: 'equal', members: [ana] } } });
    const refused = await call('updateGroup', { group_id: group.id, edit_key, currency: 'GBP' });
    assert.equal(refused.status, 400);
  } finally { db.restore(); }
});

test('a household default split is stored only when it adds up', async () => {
  const db = fakeDb();
  try {
    const { group, edit_key } = await newGroup();
    const [a, b] = group.members.map((m) => m.id);
    const ok = await call('updateGroup', { group_id: group.id, edit_key, default_split: { mode: 'percent', percents: { [a]: 60, [b]: 40 } } });
    assert.deepEqual(ok.data.group.default_split, { mode: 'percent', percents: { [a]: 60, [b]: 40 } });
    const off = await call('updateGroup', { group_id: group.id, edit_key, default_split: { mode: 'percent', percents: { [a]: 60 } } });
    assert.equal(off.data.group.default_split, null);
  } finally { db.restore(); }
});

test('a signed-in guest can save a group, with who they are, and it lists on any device', async () => {
  const userId = '22222222-2222-2222-2222-222222222222';
  const db = fakeDb({ user: { id: userId, email: 'b@example.com' } });
  try {
    const { group } = await newGroup();
    const ben = group.members[1].id;
    const anon = await call('saveGroup', { group_id: group.id, member_id: ben });
    assert.equal(anon.status, 401);
    await call('saveGroup', { group_id: group.id, member_id: ben }, 'tok');
    await call('saveGroup', { group_id: group.id, member_id: ben }, 'tok');
    assert.equal(db.tables.group_saves.size, 1, 'saving twice is one save');
    const list = await call('listMyGroups', {}, 'tok');
    assert.deepEqual(list.data.groups.map((g) => [g.id, g.role, g.me]), [[group.id, 'saved', ben]]);
    const view = await call('getGroup', { group_id: group.id }, 'tok');
    assert.equal(view.data.can_edit, false, 'saving grants no edit rights');
    await call('unsaveGroup', { group_id: group.id }, 'tok');
    assert.equal(db.tables.group_saves.size, 0);
  } finally { db.restore(); }
});

test('a Pro creator unlocks Pro for everyone in the group', async () => {
  const creator = '33333333-3333-3333-3333-333333333333';
  const db = fakeDb({ user: { id: creator, email: 'c@example.com' } });
  try {
    const { group } = (await call('createGroup', { name: 'Home', members: ['Me', 'You'] }, 'tok')).data;
    assert.equal((await call('getGroup', { group_id: group.id })).data.pro, false);
    db.tables.profiles.set(creator, { id: creator, plan: 'pro', plan_expires_at: Date.now() + 86400000 });
    assert.equal((await call('getGroup', { group_id: group.id })).data.pro, true, 'a view-only guest sees Pro');
    db.tables.profiles.set(creator, { id: creator, plan: 'pro', plan_expires_at: Date.now() - 1 });
    assert.equal((await call('getGroup', { group_id: group.id })).data.pro, false, 'an expired Pro does not');
  } finally { db.restore(); }
});

test('exchange rates come from the reference source, and a missing one asks for a rate by hand', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /^https:\/\/api\.frankfurter\.app\/latest\?from=EUR&to=USD$/);
      return new Response(JSON.stringify({ date: '2026-11-17', rates: { USD: 1.0837 } }), { status: 200 });
    };
    const ok = await (await HANDLERS.getFxRate({ env: ENV, request: req('getFxRate'), body: { from: 'EUR', to: 'USD' } })).json();
    assert.deepEqual(ok, { rate: 1.0837, date: '2026-11-17', source: 'ECB' });
    globalThis.fetch = async () => new Response('{}', { status: 404 });
    const none = await (await HANDLERS.getFxRate({ env: ENV, request: req('getFxRate'), body: { from: 'COP', to: 'USD' } })).json();
    assert.equal(none.rate, null);
    const bad = await HANDLERS.getFxRate({ env: ENV, request: req('getFxRate'), body: { from: 'XXX', to: 'USD' } });
    assert.equal(bad.status, 400);
  } finally { globalThis.fetch = original; }
});
