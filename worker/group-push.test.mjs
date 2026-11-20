/**
 * Group push (worker/routes/fn/group-push.js): opt-in only, never to the
 * person who acted, never to a removed member, endpoints only at real push
 * services, gone subscriptions deleted, everything off without VAPID keys.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HANDLERS } from './routes/functions.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';
import { messageFor } from './routes/fn/group-push.js';
import { b64urlEncode } from './lib/webpush.js';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const VAPID_PUBLIC_KEY = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
const VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
const BASE = { DATA_BACKEND: 'supabase', SUPABASE_URL: 'https://stub.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', SUPABASE_ANON_KEY: 'a' };
const ENV = { ...BASE, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY };

async function call(name, body, env = ENV) {
  try {
    const res = await HANDLERS[name]({ env, request: new Request(`https://billtap.app/api/fn/${name}`, { method: 'POST' }), body });
    return { status: res.status, data: await res.json() };
  } catch (error) { return { status: error.status || 500, data: { error: error.message } }; }
}

// A phone's real subscription keys.
const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const P256DH = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)));
const AUTH = b64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/phone-${n}`, keys: { p256dh: P256DH, auth: AUTH } });

/** Records what was POSTed to push services; answers 201, or 410 for "gone-" endpoints. */
function capturePush() {
  const sent = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://fcm.googleapis.com/')) {
      sent.push({ url: String(url), headers: init.headers, bytes: init.body.length });
      return new Response('', { status: String(url).includes('gone-') ? 410 : 201 });
    }
    return inner(url, init);
  };
  return { sent, restore: () => { globalThis.fetch = inner; } };
}

test('off without VAPID keys: config says so and subscribing is refused', async () => {
  const db = fakeDb();
  try {
    assert.deepEqual((await call('getPushConfig', {}, BASE)).data, { available: false, public_key: null });
    const { data } = await call('createGroup', { name: 'Flat', members: ['Ana', 'Ben'] }, BASE);
    const r = await call('subscribeGroupPush', { group_id: data.group.id, member_id: data.group.members[0].id, subscription: sub(1) }, BASE);
    assert.equal(r.status, 503);
  } finally { db.restore(); }
});

test('subscribe checks the endpoint, the keys and the member', async () => {
  const db = fakeDb();
  try {
    const { data } = await call('createGroup', { name: 'Flat', members: ['Ana', 'Ben'] });
    const [ana] = data.group.members.map((m) => m.id);
    const g = data.group.id;
    assert.equal((await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: { ...sub(1), endpoint: 'https://attacker.example/hook' } })).status, 400);
    assert.equal((await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: { ...sub(1), keys: { p256dh: 'x', auth: AUTH } } })).status, 400);
    assert.equal((await call('subscribeGroupPush', { group_id: g, member_id: 'm_nobody', subscription: sub(1) })).status, 400);
    assert.equal((await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: sub(1) })).status, 200);
    assert.equal((await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: sub(1) })).status, 200);
    assert.equal(db.tables.group_push_subs.size, 1, 'one row per phone per group');
    assert.equal((await call('getGroupPush', { group_id: g, endpoint: sub(1).endpoint })).data.subscribed, true);
    await call('unsubscribeGroupPush', { group_id: g, endpoint: sub(1).endpoint });
    assert.equal(db.tables.group_push_subs.size, 0);
  } finally { db.restore(); }
});

test('an expense notifies the others with a share, never the person who added it', async () => {
  const db = fakeDb();
  const push = capturePush();
  try {
    const { data } = await call('createGroup', { name: 'Flat', members: ['Ana', 'Ben', 'Cy'] });
    const [ana, ben, cy] = data.group.members.map((m) => m.id);
    const g = data.group.id;
    await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: sub('ana') });
    await call('subscribeGroupPush', { group_id: g, member_id: ben, subscription: sub('ben') });
    await call('subscribeGroupPush', { group_id: g, member_id: cy, subscription: sub('gone-cy') });
    await call('addGroupEntry', { group_id: g, edit_key: data.edit_key, actor: ana, entry: { description: 'Internet', amount: '90', paid_by: ana, split: { mode: 'equal', members: [ana, ben, cy] } } });
    const urls = push.sent.map((s) => s.url).sort();
    assert.deepEqual(urls, ['https://fcm.googleapis.com/fcm/send/phone-ben', 'https://fcm.googleapis.com/fcm/send/phone-gone-cy']);
    const h = push.sent[0].headers;
    assert.equal(h['Content-Encoding'], 'aes128gcm');
    assert.match(h.Authorization, /^vapid t=[^.]+\.[^.]+\.[^,]+, k=/);
    assert.ok(push.sent[0].bytes > 86 + 16, 'an encrypted body, not plain JSON');
    assert.equal([...db.tables.group_push_subs.values()].some((s) => s.endpoint.includes('gone-')), false, 'a gone subscription is deleted');

    // Removed from the group: never notified again, and the row is gone.
    await call('updateGroup', { group_id: g, edit_key: data.edit_key, members: [{ id: ana, name: 'Ana' }, { id: cy, name: 'Cy' }] });
    assert.equal([...db.tables.group_push_subs.values()].some((s) => s.member_id === ben), false);
  } finally { push.restore(); db.restore(); }
});

test('a reported payment tells the payee; a confirmation tells the payer', async () => {
  const db = fakeDb();
  const push = capturePush();
  try {
    const { data } = await call('createGroup', { name: 'Flat', members: ['Ana', 'Ben'] });
    const [ana, ben] = data.group.members.map((m) => m.id);
    const g = data.group.id;
    await call('subscribeGroupPush', { group_id: g, member_id: ana, subscription: sub('ana') });
    await call('subscribeGroupPush', { group_id: g, member_id: ben, subscription: sub('ben') });
    const rep = await call('reportGroupPayment', { group_id: g, actor: ben, payment: { from: ben, to: ana, amount: '20' } });
    assert.deepEqual(push.sent.map((s) => s.url), ['https://fcm.googleapis.com/fcm/send/phone-ana']);
    await call('confirmGroupPayment', { group_id: g, edit_key: data.edit_key, actor: ana, entry_id: rep.data.entry.id, decision: 'confirm' });
    assert.equal(push.sent.at(-1).url, 'https://fcm.googleapis.com/fcm/send/phone-ben');
  } finally { push.restore(); db.restore(); }
});

test('messages say what happened, in the group currency', () => {
  const group = { id: 'g_1', name: 'Lisbon', currency: 'EUR', members: [{ id: 'm_a', name: 'Ana' }, { id: 'm_b', name: 'Ben' }] };
  assert.deepEqual(messageFor('expense', { group, entry: { description: 'Dinner', amount_cents: 6000 }, actor: 'm_a' }), { title: 'Lisbon', body: 'Ana added Dinner: €60.00', url: '/g/g_1' });
  assert.equal(messageFor('payment_reported', { group, entry: { amount_cents: 2000, paid: { m_b: 2000 }, owed: { m_a: 2000 } } }).body, 'Ben says they paid you €20.00. Tap to confirm it arrived.');
  assert.equal(messageFor('payment_rejected', { group, entry: { amount_cents: 2000, paid: { m_b: 2000 }, owed: { m_a: 2000 } } }).body, 'Your €20.00 payment to Ana: marked it as not received.');
  assert.equal(messageFor('comment', { group, entry: { description: 'Dinner' }, actor: 'm_b', comment: 'x'.repeat(300) }).body.length, 'Ben: '.length + 120);
});
