/**
 * Universal guest access, server side: a guest can keep their bill history in
 * an account if they choose, but only for splits they can prove a part in; and
 * someone opening a group invite can add their own name, and nothing more.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';
import { sha256Hex } from './routes/fn/shared.js';

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};
const USER = { id: '44444444-4444-4444-4444-444444444444', email: 'g@example.com' };
const req = (name, token) => new Request(`https://billtap.app/api/fn/${name}`, {
  method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {},
});
const call = async (name, body, token) => {
  const res = await HANDLERS[name]({ env: ENV, request: req(name, token), body });
  return { status: res.status, data: await res.json() };
};

async function seedSplit(db) {
  db.tables.sessions.set('sessAAAAAAAAAAAA', {
    id: 'sessAAAAAAAAAAAA', title: 'Mariposa', total_amount: 120.5, status: 'claiming',
    created_date: '2026-11-10T20:00:00Z', host_key_hash: await sha256Hex('host-secret'),
    participants: [
      { participant_id: 'p_1_ana', name: 'Ana', amount_owed: 40.25, participant_key_hash: await sha256Hex('ana-key') },
      { participant_id: 'p_2_ben', name: 'Ben', amount_owed: 30, participant_key_hash: await sha256Hex('ben-key') },
    ],
  });
}

test('a guest saves only their own view of a split they can prove a part in', async () => {
  const db = fakeDb({ user: USER });
  try {
    await seedSplit(db);
    const anon = await call('saveMySplits', { splits: [{ session_id: 'sessAAAAAAAAAAAA' }] });
    assert.equal(anon.status, 401, 'saving history needs an account; splitting never does');

    const r = await call('saveMySplits', { splits: [
      { session_id: 'sessAAAAAAAAAAAA', participant_id: 'p_1_ana', participant_key: 'ana-key' },
      { session_id: 'sessAAAAAAAAAAAA', participant_id: 'p_2_ben', participant_key: 'wrong' },
      { session_id: 'nopeNOPEnopeNOPE', participant_id: 'p_1_ana', participant_key: 'ana-key' },
    ] }, 'tok');
    assert.deepEqual(r.data, { saved: 1, skipped: 2 });

    const list = await call('listMySplits', {}, 'tok');
    const pick = ({ session_id, role, title, total, my_share, people, status, split_date }) => ({ session_id, role, title, total, my_share, people, status, split_date });
    assert.deepEqual(list.data.splits.map(pick), [{
      session_id: 'sessAAAAAAAAAAAA', role: 'guest', title: 'Mariposa', total: 120.5, my_share: 40.25,
      people: 2, status: 'claiming', split_date: '2026-11-10T20:00:00Z',
    }]);
    const row = list.data.splits[0];
    assert.equal(row.my_share, 40.25);
    assert.equal(JSON.stringify(row).includes('Ben'), false, 'nobody else\'s name is copied');
  } finally { db.restore(); }
});

test('a host saves with the host key, saving twice is one row, and it can all be removed', async () => {
  const db = fakeDb({ user: USER });
  try {
    await seedSplit(db);
    await call('saveMySplits', { splits: [{ session_id: 'sessAAAAAAAAAAAA', host_key: 'host-secret' }] }, 'tok');
    await call('saveMySplits', { splits: [{ session_id: 'sessAAAAAAAAAAAA', host_key: 'host-secret' }] }, 'tok');
    assert.equal(db.tables.split_saves.size, 1);
    assert.equal([...db.tables.split_saves.values()][0].role, 'host');
    const gone = await call('forgetMySplits', { all: true }, 'tok');
    assert.equal(gone.data.removed, 1);
    assert.equal(db.tables.split_saves.size, 0);
  } finally { db.restore(); }
});

test('a diner row without a key cannot be saved into anybody\'s history', async () => {
  const db = fakeDb({ user: USER });
  try {
    db.tables.sessions.set('sessBBBBBBBBBBBB', {
      id: 'sessBBBBBBBBBBBB', title: 'Old', total_amount: 10,
      participants: [{ participant_id: 'p_1_old', name: 'Old', amount_owed: 10 }],
    });
    const r = await call('saveMySplits', { splits: [{ session_id: 'sessBBBBBBBBBBBB', participant_id: 'p_1_old' }] }, 'tok');
    assert.deepEqual(r.data, { saved: 0, skipped: 1 });
  } finally { db.restore(); }
});

test('an invitee adds their own name, once, and gets nothing else', async () => {
  const db = fakeDb();
  try {
    const { group } = (await call('createGroup', { name: 'Reunion', kind: 'trip', members: ['Daniela'] })).data;
    const first = await call('joinGroup', { group_id: group.id, name: '  Uncle Sal ' });
    assert.equal(first.data.can_edit, false, 'joining grants no edit rights');
    assert.deepEqual(first.data.group.members.map((m) => m.name), ['Daniela', 'Uncle Sal']);
    const again = await call('joinGroup', { group_id: group.id, name: 'uncle sal' });
    assert.equal(again.data.me, first.data.me, 'the same name is the same person');
    assert.equal(again.data.group.members.length, 2);
    const empty = await call('joinGroup', { group_id: group.id, name: '   ' });
    assert.equal(empty.status, 400);
  } finally { db.restore(); }
});
