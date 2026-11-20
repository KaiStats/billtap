/**
 * Expense history, comments and receipt photos (worker/routes/fn/group-history.js):
 * every change leaves exactly one event, comments come from any link but only
 * as a member, photos are editor-only, typed by their bytes, private, and gone
 * with their expense or group.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';
import { sniffImage, MAX_RECEIPT_BYTES } from './routes/fn/group-history.js';
import { sweepGroupReceipts, RECEIPT_UNDO_DAYS } from './routes/retention.js';
import { serviceRole } from './lib/data.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

async function call(name, body) {
  try {
    const res = await HANDLERS[name]({ env: ENV, request: new Request(`https://billtap.app/api/fn/${name}`, { method: 'POST' }), body });
    return { status: res.status, data: await res.json() };
  } catch (error) {
    return { status: error.status || 500, data: { error: error.message } };
  }
}

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(64).fill(7)]);
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

async function setup() {
  const { data } = await call('createGroup', { name: 'Flat', kind: 'home', members: ['Ana', 'Ben'] });
  const [ana, ben] = data.group.members.map((m) => m.id);
  const add = await call('addGroupEntry', { group_id: data.group.id, edit_key: data.edit_key, actor: ana, entry: { description: 'Tacos', amount: '45', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } });
  return { group: data.group, key: data.edit_key, ana, ben, entry: add.data.entry };
}

const events = (db, entryId) => [...db.tables.group_entry_events.values()].filter((e) => e.entry_id === entryId);

test('each change to an entry leaves exactly one event, with what changed', async () => {
  const db = fakeDb();
  try {
    const { group, key, ana, ben, entry } = await setup();
    assert.deepEqual(events(db, entry.id).map((e) => [e.kind, e.actor_member_id]), [['created', ana]]);

    await call('updateGroupEntry', { group_id: group.id, edit_key: key, entry_id: entry.id, actor: ben, entry: { description: 'Tacos', amount: '50', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } });
    const edit = events(db, entry.id).find((e) => e.kind === 'edited');
    assert.deepEqual(edit.diff.amount_cents, [4500, 5000]);
    assert.equal(edit.actor_member_id, ben);

    // Saving with nothing changed is not an edit.
    await call('updateGroupEntry', { group_id: group.id, edit_key: key, entry_id: entry.id, entry: { description: 'Tacos', amount: '50', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } });
    assert.equal(events(db, entry.id).filter((e) => e.kind === 'edited').length, 1);

    await call('deleteGroupEntry', { group_id: group.id, edit_key: key, entry_id: entry.id });
    await call('deleteGroupEntry', { group_id: group.id, edit_key: key, entry_id: entry.id, undo: true });
    assert.deepEqual(events(db, entry.id).map((e) => e.kind), ['created', 'edited', 'deleted', 'restored']);

    // A made-up actor is stored as nobody, never as a guess.
    await call('deleteGroupEntry', { group_id: group.id, edit_key: key, entry_id: entry.id, actor: 'm_nobody' });
    assert.equal(events(db, entry.id).at(-1).actor_member_id, null);

    // Payments: reported from a view link, then confirmed.
    const rep = await call('reportGroupPayment', { group_id: group.id, actor: ben, payment: { from: ben, to: ana, amount: '25', method: 'venmo' } });
    assert.equal(rep.data.entry.status, 'reported');
    await call('confirmGroupPayment', { group_id: group.id, edit_key: key, entry_id: rep.data.entry.id, decision: 'confirm' });
    assert.deepEqual(events(db, rep.data.entry.id).map((e) => e.kind), ['payment_reported', 'payment_confirmed']);

    const history = await call('getGroupEntryHistory', { group_id: group.id, entry_id: entry.id });
    assert.equal(history.status, 200);
    assert.equal(history.data.events.length, 5);
    assert.equal(history.data.events[0].group_id, undefined, 'only what the timeline needs');
  } finally { db.restore(); }
});

test('comments: any link, but only as a member of the group; the bookkeeper can delete', async () => {
  const db = fakeDb();
  try {
    const { group, key, ana, ben, entry } = await setup();
    const noName = await call('commentOnGroupEntry', { group_id: group.id, entry_id: entry.id, body: 'what was this?' });
    assert.equal(noName.status, 400);
    const empty = await call('commentOnGroupEntry', { group_id: group.id, entry_id: entry.id, actor: ben, body: '   ' });
    assert.equal(empty.status, 400);
    const ok = await call('commentOnGroupEntry', { group_id: group.id, entry_id: entry.id, actor: ben, body: '  Was this the birthday?\u0000 ' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.event.body, 'Was this the birthday?');
    const long = await call('commentOnGroupEntry', { group_id: group.id, entry_id: entry.id, actor: ana, body: 'x'.repeat(2000) });
    assert.equal(long.data.event.body.length, 500);

    const other = await setup();
    const wrong = await call('commentOnGroupEntry', { group_id: other.group.id, entry_id: entry.id, actor: other.ana, body: 'hi' });
    assert.equal(wrong.status, 404, 'an entry is only reachable through its own group');

    const noKey = await call('deleteGroupComment', { group_id: group.id, event_id: ok.data.event.id });
    assert.equal(noKey.status, 403);
    const del = await call('deleteGroupComment', { group_id: group.id, edit_key: key, event_id: ok.data.event.id });
    assert.equal(del.status, 200);
    assert.equal(events(db, entry.id).filter((e) => e.kind === 'comment').length, 1);
    // Only comments can be deleted, never the record of a change.
    const created = events(db, entry.id).find((e) => e.kind === 'created');
    assert.equal((await call('deleteGroupComment', { group_id: group.id, edit_key: key, event_id: created.id })).status, 404);
  } finally { db.restore(); }
});

test('receipt photos: editor only, typed by bytes, private, replaced and removed cleanly', async () => {
  const db = fakeDb();
  try {
    const { group, key, ana, entry } = await setup();
    const noKey = await call('attachGroupReceipt', { group_id: group.id, entry_id: entry.id, image: b64(JPEG) });
    assert.equal(noKey.status, 403);
    const notImage = await call('attachGroupReceipt', { group_id: group.id, edit_key: key, entry_id: entry.id, image: btoa('<svg onload=alert(1)>') });
    assert.equal(notImage.status, 400);
    const huge = await call('attachGroupReceipt', { group_id: group.id, edit_key: key, entry_id: entry.id, image: 'A'.repeat(Math.ceil(MAX_RECEIPT_BYTES * 4 / 3) + 100) });
    assert.equal(huge.status, 413);

    const ok = await call('attachGroupReceipt', { group_id: group.id, edit_key: key, entry_id: entry.id, actor: ana, image: `data:image/jpeg;base64,${b64(JPEG)}` });
    assert.equal(ok.status, 200);
    const path = `${group.id}/${entry.id}.jpg`;
    assert.equal(db.tables.group_entries.get(entry.id).receipt_path, path);
    assert.ok(db.objects.has(`group-receipts/${path}`));
    assert.equal(events(db, entry.id).at(-1).kind, 'receipt_added');

    const url = await call('getGroupReceiptUrl', { group_id: group.id, entry_id: entry.id });
    assert.equal(url.status, 200);
    assert.match(url.data.url, /^https:\/\/stub\.supabase\.co\/storage\/v1\/object\/sign\/group-receipts\//);
    assert.equal(url.data.expires_in, 300);

    // A photo is only ever served from its own group's folder.
    db.tables.group_entries.get(entry.id).receipt_path = 'g_someoneelse/e_xxxxxxxxxxxx.jpg';
    assert.equal((await call('getGroupReceiptUrl', { group_id: group.id, entry_id: entry.id })).status, 404);
    db.tables.group_entries.get(entry.id).receipt_path = path;

    // Replacing with a PNG removes the JPEG.
    const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await call('attachGroupReceipt', { group_id: group.id, edit_key: key, entry_id: entry.id, image: b64(PNG) });
    assert.ok(!db.objects.has(`group-receipts/${path}`));
    assert.ok(db.objects.has(`group-receipts/${group.id}/${entry.id}.png`));

    await call('removeGroupReceipt', { group_id: group.id, edit_key: key, entry_id: entry.id });
    assert.equal(db.tables.group_entries.get(entry.id).receipt_path, null);
    assert.equal([...db.objects.keys()].length, 0);
  } finally { db.restore(); }
});

test('deleting a group deletes its photos; the nightly sweep clears the rest', async () => {
  const db = fakeDb();
  try {
    const a = await setup();
    await call('attachGroupReceipt', { group_id: a.group.id, edit_key: a.key, entry_id: a.entry.id, image: b64(JPEG) });
    await call('deleteGroup', { group_id: a.group.id, edit_key: a.key });
    assert.equal(db.objects.size, 0);

    const b = await setup();
    await call('attachGroupReceipt', { group_id: b.group.id, edit_key: b.key, entry_id: b.entry.id, image: b64(JPEG) });
    // An orphan from a group that no longer exists, and a deleted expense.
    db.objects.set('group-receipts/g_gonegonegone/e_aaaaaaaaaaaa.jpg', JPEG);
    const svc = serviceRole(ENV);
    const now = Date.now();
    let s = await sweepGroupReceipts(ENV, svc, { now });
    assert.equal(s.deleted, 1, 'only the orphan');
    assert.ok(db.objects.has(`group-receipts/${b.group.id}/${b.entry.id}.jpg`));

    db.tables.group_entries.get(b.entry.id).deleted_at = new Date(now - 5 * 86400000).toISOString();
    s = await sweepGroupReceipts(ENV, svc, { now });
    assert.equal(s.deleted, 0, 'still inside the undo window');
    s = await sweepGroupReceipts(ENV, svc, { now: now + (RECEIPT_UNDO_DAYS + 1) * 86400000 });
    assert.equal(s.deleted, 1);
    assert.equal(db.tables.group_entries.get(b.entry.id).receipt_path, null);
    assert.equal(db.objects.size, 0);
  } finally { db.restore(); }
});

test('a repeating expense sent twice at once keeps one entry and one rule', async () => {
  const db = fakeDb();
  try {
    const { group, key, ana, ben } = await setup();
    const body = { group_id: group.id, edit_key: key, client_id: 'c_twotabs1234', entry: { description: 'Rent', amount: '1200', paid_by: ana, split: { mode: 'equal', members: [ana, ben] }, repeat: 'month' } };
    // Force the dangerous interleaving: neither copy's "already stored?" check
    // is answered until both have asked, so both go on to add a rule.
    const inner = globalThis.fetch;
    let waiting = 0;
    let release;
    const bothAsked = new Promise((r) => { release = r; });
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('client_id=eq.c_twotabs1234') && (init?.method || 'GET') === 'GET' && waiting < 2) {
        waiting += 1;
        if (waiting === 2) release();
        await bothAsked;
      }
      return inner(url, init);
    };
    let a; let b;
    try {
      [a, b] = await Promise.all([call('addGroupEntry', body), call('addGroupEntry', body)]);
    } finally { globalThis.fetch = inner; }
    assert.equal(waiting, 2, 'both copies checked before either stored');
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(a.data.entry.id, b.data.entry.id, 'both answers name the one stored entry');
    assert.equal([...db.tables.group_entries.values()].filter((e) => e.description === 'Rent').length, 1);
    const stored = db.tables.groups.get(group.id);
    assert.equal(stored.recurring.length, 1, 'the losing copy removed the rule it added');
    assert.equal(stored.recurring[0].id, a.data.entry.recurring_id);
  } finally { db.restore(); }
});

test('sniffImage goes by bytes, not by what the caller claims', () => {
  assert.deepEqual(sniffImage(JPEG), { ext: 'jpg', type: 'image/jpeg' });
  assert.equal(sniffImage(new TextEncoder().encode('<html>')), null);
  const webp = new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ');
  assert.equal(sniffImage(webp).ext, 'webp');
});

test('an entry sent twice with the same client id is stored once (offline resend)', async () => {
  const db = fakeDb();
  try {
    const { group, key, ana, ben } = await setup();
    const body = { group_id: group.id, edit_key: key, client_id: 'c_phone123456', entry: { description: 'Gas', amount: '40', paid_by: ana, split: { mode: 'equal', members: [ana, ben] } } };
    const first = await call('addGroupEntry', body);
    const again = await call('addGroupEntry', body);
    assert.equal(first.status, 200);
    assert.equal(again.data.duplicate, true);
    assert.equal(again.data.entry.id, first.data.entry.id);
    assert.equal([...db.tables.group_entries.values()].filter((e) => e.description === 'Gas').length, 1);
    assert.equal(events(db, first.data.entry.id).length, 1, 'one created event, not two');

    const pay = { group_id: group.id, client_id: 'c_phone999999', payment: { from: ben, to: ana, amount: '20' } };
    const p1 = await call('reportGroupPayment', pay);
    const p2 = await call('reportGroupPayment', pay);
    assert.equal(p2.data.entry.id, p1.data.entry.id);
    // A malformed client id is ignored, never trusted as a key.
    const loose = await call('addGroupEntry', { ...body, client_id: 'not valid!' });
    assert.notEqual(loose.data.entry.id, first.data.entry.id);
  } finally { db.restore(); }
});
