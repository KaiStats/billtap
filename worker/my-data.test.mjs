/**
 * exportMyData ("Download my data"): signed in only, everything the account is
 * tied to, and never a secret. worker/routes/fn/my-data.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { withoutSecrets } from './routes/fn/my-data.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};
const ME = '22222222-2222-2222-2222-222222222222';
const req = (name, token) => new Request(`https://billtap.app/api/fn/${name}`, {
  method: 'POST',
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});
const call = async (name, body, token) => {
  const res = await HANDLERS[name]({ env: ENV, request: req(name, token), body });
  return { status: res.status, data: await res.json() };
};

test('a signed-out request gets nothing', async () => {
  const db = fakeDb();
  try {
    const res = await call('exportMyData', {});
    assert.equal(res.status, 401);
    assert.equal(res.data.code, 'unauthorized');
  } finally { db.restore(); }
});

test('the export holds the account, its groups with every entry, its splits, and no secret anywhere', async () => {
  const db = fakeDb({ user: { id: ME, email: 'kai@example.com', created_at: '2026-01-02T00:00:00Z' } });
  try {
    // A group this account made, with one expense.
    const mine = (await call('createGroup', { name: 'Apt 4B', kind: 'home', members: ['Kai', 'Sam'] }, 'tok')).data;
    const [kai, sam] = mine.group.members.map((m) => m.id);
    await call('addGroupEntry', { group_id: mine.group.id, edit_key: mine.edit_key, entry: { description: 'Rent', amount: '3150', paid_by: kai, split: { mode: 'equal', members: [kai, sam] } } });
    // Somebody else's group, never saved here: must not appear.
    const theirs = (await call('createGroup', { name: 'Not yours', kind: 'other', members: ['X', 'Y'] })).data;

    // A profile, a hosted split (with its host key's hash) and a saved split.
    db.tables.profiles.set(ME, { id: ME, plan: 'pro', stripe_customer_id: 'cus_1' });
    db.tables.sessions.set('sess_1', { id: 'sess_1', created_by_id: ME, title: 'Dinner', host_key_hash: 'deadbeef' });
    db.tables.split_saves.set(`${ME}:sess_9`, { id: `${ME}:sess_9`, user_id: ME, session_id: 'sess_9', title: 'Tacos', my_share: 12.5 });

    const res = await call('exportMyData', {}, 'tok');
    assert.equal(res.status, 200);
    const file = res.data;
    assert.equal(file.format, 'billtap-data-export/1');
    assert.deepEqual(file.account, { id: ME, email: 'kai@example.com', created_at: '2026-01-02T00:00:00Z' });
    assert.equal(file.profile.plan, 'pro');
    assert.deepEqual(file.splits_hosted.map((s) => s.title), ['Dinner']);
    assert.deepEqual(file.splits_saved.map((s) => s.title), ['Tacos']);

    assert.deepEqual(file.groups.map((g) => g.name), ['Apt 4B'], 'only groups tied to this account');
    assert.equal(file.groups[0].role, 'creator');
    assert.deepEqual(file.groups[0].entries.map((e) => [e.description, e.amount_cents]), [['Rent', 315000]]);
    assert.ok(!JSON.stringify(file).includes(theirs.group.id), "another person's group is not in it");

    // No secret, however deep: the edit key's hash, the host key's hash, the key itself.
    const text = JSON.stringify(file);
    assert.ok(!/hash|secret|token/i.test(Object.keys(flat(file)).join(' ')), 'no secret-named field');
    assert.ok(!text.includes('deadbeef'));
    assert.ok(!text.includes(mine.edit_key));
    assert.ok(!text.includes(db.tables.groups.get(mine.group.id).edit_key_hash));
  } finally { db.restore(); }
});

test('withoutSecrets removes secret-named fields at any depth and keeps everything else', () => {
  const out = withoutSecrets({ a: 1, edit_key_hash: 'x', api_key: 'y', nested: [{ token: 'z', keep: 'k', monkey: 'm' }] });
  assert.deepEqual(out, { a: 1, nested: [{ keep: 'k', monkey: 'm' }] });
});

/** Every key path in an object, flattened. */
function flat(v, prefix = '', out = {}) {
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out[prefix + k] = true; flat(x, `${prefix}${k}.`, out); }
  return out;
}
