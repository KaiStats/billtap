/**
 * Group reminders, through the real handlers and the real cron, against the
 * in-memory PostgREST.
 *
 * What these hold: BillTap emails only an address its owner typed and then
 * confirmed; nobody can read anyone's address back; the weekly email carries
 * the view link and never the edit key; a reminder never goes out twice in six
 * days; a removed member or a Postmark opt-out stops the mail; and the feature
 * stays off where its Broadcast stream is not configured.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { reminderEmail, sendGroupReminders } from './routes/fn/group-reminders.js';
import { fakeDb } from '../scripts/fake-postgrest.mjs';

const ENV = {
  DATA_BACKEND: 'supabase',
  ENVIRONMENT: 'production',
  LEAD_NOTIFY_FROM: 'BillTap Alerts <alerts@billtap.app>',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
  POSTMARK_SERVER_TOKEN: 'pm-token',
  POSTMARK_GROUP_REMINDER_STREAM: 'group-reminders',
};

const req = (name) => new Request(`https://billtap.app/api/fn/${name}`, { method: 'POST' });

/** The fake database, plus a mailbox: every Postmark send is captured instead of made. */
function setup({ budget, postmarkStatus = 200, postmarkBody = '{}' } = {}) {
  const db = fakeDb({ budget });
  const dbFetch = globalThis.fetch;
  const mail = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.postmarkapp.com/')) {
      mail.push(JSON.parse(init.body));
      return new Response(postmarkBody, { status: postmarkStatus });
    }
    return dbFetch(url, init);
  };
  return { db, mail, restore: () => { globalThis.fetch = dbFetch; db.restore(); } };
}

/** Like the dispatcher in routes/functions.js: a thrown AppError becomes its status. */
async function call(name, body, env = ENV) {
  try {
    const res = await HANDLERS[name]({ env, request: req(name), body });
    return { status: res.status, data: await res.json() };
  } catch (error) {
    if (!error?.status) throw error;
    return { status: error.status, data: { error: error.message, code: error.code } };
  }
}

/** A group with reminders on (Mondays, $5 minimum), where Ben owes Ana $30. */
async function groupWithDebt({ weekday = 1 } = {}) {
  const { data } = await call('createGroup', { name: 'Apt 4B', kind: 'home', members: ['Ana', 'Ben', 'Cy'] });
  const { group, edit_key } = data;
  const [ana, ben, cy] = group.members.map((m) => m.id);
  await call('addGroupEntry', { group_id: group.id, edit_key, entry: { description: 'Groceries', amount: '90', paid_by: ana, split: { mode: 'equal', members: [ana, ben, cy] } } });
  const on = await call('updateGroup', { group_id: group.id, edit_key, reminder_policy: { every: 'week', weekday, min_cents: 500 } });
  assert.equal(on.status, 200);
  return { group: on.data.group, edit_key, ana, ben, cy };
}

const tokenFrom = (message, kind) => {
  const m = new RegExp(`/reminders#${kind}=([A-Za-z0-9_-]+)`).exec(message.TextBody);
  assert.ok(m, `no #${kind}= link in the email`);
  return m[1];
};

const MONDAY = new Date('2026-11-23T16:00:00Z');

test('the bookkeeper turns reminders on; nobody is emailed by that alone', async () => {
  const t = setup();
  try {
    const { group, edit_key } = await groupWithDebt();
    assert.deepEqual(group.reminder_policy, { every: 'week', weekday: 1, min_cents: 500 });
    assert.equal(t.mail.length, 0);
    // Without the edit key, the policy cannot be changed.
    const viewer = await call('updateGroup', { group_id: group.id, reminder_policy: null });
    assert.equal(viewer.status, 403);
    // Garbage is stored as off, not guessed at.
    const junk = await call('updateGroup', { group_id: group.id, edit_key, reminder_policy: { every: 'hourly' } });
    assert.equal(junk.data.group.reminder_policy, null);
  } finally { t.restore(); }
});

test('subscribe sends exactly one confirmation, on the transactional stream, and never echoes the address', async () => {
  const t = setup();
  try {
    const { group, ben } = await groupWithDebt();
    const res = await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: ' Ben@Example.com ' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { mine: 'pending', email: 'b•••@example.com' });
    assert.equal(t.mail.length, 1);
    assert.equal(t.mail[0].To, 'ben@example.com');
    assert.equal(t.mail[0].MessageStream, 'outbound', 'a confirmation is one-off mail, not the broadcast stream');
    assert.equal(t.mail[0].From, 'BillTap <hello@billtap.app>');
    assert.equal(t.mail[0].ReplyTo, 'hello@billtap.app');
    assert.match(t.mail[0].Subject, /Confirm weekly reminders for "Apt 4B"/);

    const stored = t.db.tables.group_reminder_subs.get(`${group.id}:${ben}`);
    assert.equal(stored.confirmed_at, null);
    assert.notEqual(stored.confirm_token_hash, tokenFrom(t.mail[0], 'c'), 'only the hash of the confirm token is stored');

    // A quick second tap does not send a second email.
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    assert.equal(t.mail.length, 1);

    // Nobody reads the address back: not the view link, not the edit key.
    const state = await call('getMyReminders', { group_id: group.id, member_id: ben });
    assert.equal(state.data.mine, 'pending');
    assert.equal(state.data.email, 'b•••@example.com');
    const got = await call('getGroup', { group_id: group.id });
    assert.doesNotMatch(JSON.stringify(got.data), /ben@example\.com/);
  } finally { t.restore(); }
});

test('subscribe refuses when reminders are off, for a stranger id, a bad address, or without the stream configured', async () => {
  const t = setup();
  try {
    const { group, edit_key, ben } = await groupWithDebt();
    assert.equal((await call('subscribeGroupReminders', { group_id: group.id, member_id: 'm_nobody', email: 'x@y.co' })).status, 400);
    assert.equal((await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'nope' })).status, 400);
    const noStream = await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' }, { ...ENV, POSTMARK_GROUP_REMINDER_STREAM: '' });
    assert.equal(noStream.status, 503);
    assert.equal((await call('getMyReminders', { group_id: group.id }, { ...ENV, POSTMARK_GROUP_REMINDER_STREAM: '' })).data.available, false);
    await call('updateGroup', { group_id: group.id, edit_key, reminder_policy: null });
    const off = await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    assert.equal(off.status, 409);
    assert.equal(t.mail.length, 0);
  } finally { t.restore(); }
});

test('subscribe is behind Turnstile when it is configured', async () => {
  const t = setup();
  try {
    const { group, ben } = await groupWithDebt();
    const res = await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' }, { ...ENV, TURNSTILE_SECRET_KEY: 'secret' });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'challenge_failed');
    assert.equal(t.mail.length, 0);
  } finally { t.restore(); }
});

test('only a confirmed address gets the weekly email, with the view link and never the edit key', async () => {
  const t = setup();
  try {
    const { group, edit_key, ben } = await groupWithDebt();
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    const confirmToken = tokenFrom(t.mail[0], 'c');

    // Unconfirmed: the Monday run sends nothing.
    let run = await sendGroupReminders(ENV, { now: MONDAY });
    assert.equal(run.sent, 0);
    assert.equal(run.skipped.unconfirmed ?? 0, 0, 'unconfirmed rows are not even read as recipients');

    const confirmed = await call('confirmGroupReminders', { token: confirmToken });
    assert.equal(confirmed.data.confirmed, true);
    assert.equal(confirmed.data.group_name, 'Apt 4B');
    assert.equal((await call('getMyReminders', { group_id: group.id, member_id: ben })).data.mine, 'on');

    run = await sendGroupReminders(ENV, { now: MONDAY });
    assert.equal(run.sent, 1);
    const weekly = t.mail.at(-1);
    assert.equal(weekly.To, 'ben@example.com');
    assert.equal(weekly.MessageStream, 'group-reminders');
    assert.equal(weekly.From, 'BillTap <hello@billtap.app>', 'hello@, even where LEAD_NOTIFY_FROM names another sender');
    assert.equal(weekly.Subject, 'You owe Ana $30.00 in "Apt 4B"');
    assert.ok(weekly.TextBody.includes(`https://billtap.app/g/${group.id}`));
    assert.ok(!weekly.TextBody.includes('#k=') && !weekly.HtmlBody.includes('#k='), 'the edit link is never emailed');
    assert.ok(!weekly.TextBody.includes(edit_key) && !weekly.HtmlBody.includes(edit_key));

    // The same day again, or Saturday: nothing more.
    assert.equal((await sendGroupReminders(ENV, { now: MONDAY })).sent, 0);
    assert.equal((await sendGroupReminders(ENV, { now: new Date('2026-11-28T16:00:00Z') })).sent, 0);
    // Next Monday: one more.
    assert.equal((await sendGroupReminders(ENV, { now: new Date('2026-11-30T16:00:00Z') })).sent, 1);
  } finally { t.restore(); }
});

test('a payment reported on its way is not asked for again; settling up ends the reminders', async () => {
  const t = setup();
  try {
    const { group, edit_key, ana, ben } = await groupWithDebt();
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    await call('confirmGroupReminders', { token: tokenFrom(t.mail[0], 'c') });

    // Ben says he paid $28 from the view link: $2 is left, under the $5 minimum.
    await call('reportGroupPayment', { group_id: group.id, payment: { from: ben, to: ana, amount_cents: 2800 } });
    let run = await sendGroupReminders(ENV, { now: MONDAY });
    assert.equal(run.sent, 0);
    assert.equal(run.skipped.below_minimum, 1);

    // Ben reported $20 instead: $10 is still due, and the email says the rest is on its way.
    for (const e of t.db.tables.group_entries.values()) if (e.status === 'reported') e.amount_cents = 2000, e.paid = { [ben]: 2000 }, e.owed = { [ana]: 2000 };
    run = await sendGroupReminders(ENV, { now: MONDAY });
    assert.equal(run.sent, 1);
    assert.match(t.mail.at(-1).TextBody, /\$20\.00 you reported paying is on its way, so \$10\.00 is still to settle/);

    // Settled for real: the bookkeeper records the full $30.
    for (const e of t.db.tables.group_entries.values()) if (e.status === 'reported') e.deleted_at = new Date().toISOString();
    await call('reportGroupPayment', { group_id: group.id, edit_key, payment: { from: ben, to: ana, amount_cents: 3000 } });
    run = await sendGroupReminders(ENV, { now: new Date('2026-11-30T16:00:00Z') });
    assert.equal(run.sent, 0);
  } finally { t.restore(); }
});

test('stop link, Postmark opt-out, removal from the group, and deleting the group all end the mail', async () => {
  const t = setup();
  try {
    const { group, edit_key, ana, ben, cy } = await groupWithDebt();
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    await call('confirmGroupReminders', { token: tokenFrom(t.mail[0], 'c') });
    await call('subscribeGroupReminders', { group_id: group.id, member_id: cy, email: 'cy@example.com' });
    await call('confirmGroupReminders', { token: tokenFrom(t.mail.at(-1), 'c') });

    await sendGroupReminders(ENV, { now: MONDAY });
    const stop = tokenFrom(t.mail.find((m) => m.To === 'ben@example.com' && m.MessageStream === 'group-reminders'), 'u');
    assert.equal((await call('unsubscribeGroupReminders', { token: stop })).data.stopped, true);
    assert.equal(t.db.tables.group_reminder_subs.has(`${group.id}:${ben}`), false);
    assert.equal((await call('unsubscribeGroupReminders', { token: stop })).status, 200, 'a second tap is fine');

    // Cy is removed from the group (she took part, so she is kept as "left"): her subscription goes.
    await call('updateGroup', { group_id: group.id, edit_key, members: [{ id: ana, name: 'Ana' }, { id: ben, name: 'Ben' }] });
    const run = await sendGroupReminders(ENV, { now: new Date('2026-11-30T16:00:00Z') });
    assert.equal(run.removed, 1);
    assert.equal(t.db.tables.group_reminder_subs.size, 0);

    // Deleting the group takes every subscription with it.
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ana, email: 'ana@example.com' });
    await call('deleteGroup', { group_id: group.id, edit_key });
    assert.equal(t.db.tables.group_reminder_subs.size, 0);
  } finally { t.restore(); }
});

test('an address Postmark has suppressed is dropped, and never retried through another provider', async () => {
  const t = setup({ postmarkStatus: 422, postmarkBody: JSON.stringify({ ErrorCode: 406, Message: 'inactive' }) });
  try {
    const { group, ben } = await groupWithDebt();
    // Seed a confirmed row directly: the confirmation send would itself be refused here.
    t.db.tables.group_reminder_subs.set(`${group.id}:${ben}`, {
      id: `${group.id}:${ben}`, group_id: group.id, member_id: ben, email: 'ben@example.com',
      confirm_token_hash: 'h', unsub_token: 'u'.repeat(32), confirmed_at: '2026-11-01T00:00:00Z', last_sent_at: null, created_date: '2026-11-01T00:00:00Z',
    });
    const env = { ...ENV, RESEND_API_KEY: 'resend-key' };
    let resendCalls = 0;
    const inner = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith('https://api.resend.com/')) { resendCalls += 1; return new Response('{}', { status: 200 }); }
      return inner(url, init);
    };
    const run = await sendGroupReminders(env, { now: MONDAY });
    globalThis.fetch = inner;
    assert.equal(run.sent, 0);
    assert.equal(run.removed, 1);
    assert.equal(resendCalls, 0, 'a broadcast send never falls back around Postmark');
    assert.equal(t.db.tables.group_reminder_subs.size, 0);
  } finally { t.restore(); }
});

test('the daily budget stops the run, unconfirmed sign-ups expire after a week, and nothing runs outside production', async () => {
  const t = setup({ budget: 1 });
  try {
    const { group, ben, cy } = await groupWithDebt();
    for (const [id, email] of [[ben, 'ben@example.com'], [cy, 'cy@example.com']]) {
      t.db.tables.group_reminder_subs.set(`${group.id}:${id}`, {
        id: `${group.id}:${id}`, group_id: group.id, member_id: id, email, confirm_token_hash: `h${id}`, unsub_token: `u${id}`.padEnd(32, 'x'),
        confirmed_at: '2026-11-01T00:00:00Z', last_sent_at: null, created_date: '2026-11-01T00:00:00Z',
      });
    }
    t.db.tables.group_reminder_subs.set('stale', {
      id: 'stale', group_id: group.id, member_id: 'm_old', email: 'old@example.com', confirm_token_hash: 'hs', unsub_token: 'us'.padEnd(32, 'x'),
      confirmed_at: null, created_date: '2026-11-10T00:00:00Z',
    });

    assert.equal((await sendGroupReminders({ ...ENV, ENVIRONMENT: 'staging' }, { now: MONDAY })).skipped_run, 'environment');

    const run = await sendGroupReminders(ENV, { now: MONDAY });
    assert.equal(run.sent, 1, 'one unit of budget, one email');
    assert.equal(run.expired, 1);
    assert.equal(t.db.tables.group_reminder_subs.has('stale'), false);
  } finally { t.restore(); }
});

test('the email: one creditor names them; several give the total; pay links only in dollars; HTML is escaped', () => {
  const env = { PUBLIC_BASE_URL: 'https://billtap.app', MAIL_POSTAL_ADDRESS: 'PO Box 1, Las Vegas, NV' };
  const group = {
    id: 'g_abcdefghijklmnop', name: '<Trip>', currency: 'USD',
    members: [{ id: 'm_a', name: 'Ana', payment: { method: 'venmo', handle: 'ana-v' } }, { id: 'm_b', name: 'Ben' }, { id: 'm_c', name: 'Cy' }],
  };
  const one = reminderEmail({ env, group, memberName: 'Ben', owed: { owes: [{ to: 'm_a', cents: 1250 }], total: 1250, pending: 0, due: 1250 }, unsubToken: 'u'.repeat(32) });
  assert.equal(one.subject, 'You owe Ana $12.50 in "<Trip>"');
  assert.match(one.text, /venmo\.com\/u\/ana-v\?txn=pay&amount=12\.50/);
  assert.ok(one.html.includes('&lt;Trip&gt;') && !one.html.includes('<Trip>'));
  assert.ok(one.text.includes('PO Box 1, Las Vegas, NV'));
  assert.ok(one.text.includes(`/reminders#u=${'u'.repeat(32)}`));

  const two = reminderEmail({ env: {}, group: { ...group, currency: 'EUR' }, memberName: 'Ben', owed: { owes: [{ to: 'm_a', cents: 1000 }, { to: 'm_c', cents: 500 }], total: 1500, pending: 0, due: 1500 }, unsubToken: 'u'.repeat(32) });
  assert.equal(two.subject, 'You owe €15.00 in "<Trip>"');
  assert.doesNotMatch(two.text, /venmo\.com/, 'Venmo takes dollars; a euro group shows no pay link');

  const zelle = reminderEmail({ env: {}, group: { ...group, members: [...group.members.slice(0, 2), { id: 'm_c', name: 'Cy', payment: { method: 'zelle', handle: 'cy@example.com' } }] }, memberName: 'Ben', owed: { owes: [{ to: 'm_c', cents: 1000 }], total: 1000, pending: 0, due: 1000 }, unsubToken: 'u'.repeat(32) });
  assert.match(zelle.text, /Cy: \$10\.00 \(Zelle: cy@example\.com\)/, 'Zelle has no link, so the handle to copy is shown');
});

test('a failed confirmation send stores nothing, so a confirmed address keeps working and a retry is immediate', async () => {
  const t = setup();
  try {
    const { group, ben } = await groupWithDebt();
    await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'ben@example.com' });
    await call('confirmGroupReminders', { token: tokenFrom(t.mail[0], 'c') });
    const before = { ...t.db.tables.group_reminder_subs.get(`${group.id}:${ben}`) };

    const dbFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => (String(url).startsWith('https://api.postmarkapp.com/')
      ? new Response('{"ErrorCode":300,"Message":"Invalid email"}', { status: 422 })
      : dbFetch(url, init));
    const failed = await call('subscribeGroupReminders', { group_id: group.id, member_id: ben, email: 'typo@exmaple.com' });
    globalThis.fetch = dbFetch;
    assert.equal(failed.status, 502);
    assert.deepEqual(t.db.tables.group_reminder_subs.get(`${group.id}:${ben}`), before, 'the confirmed address is untouched');
  } finally { t.restore(); }
});

test('where reminders are unavailable, opening a group never reads the reminders table', async () => {
  const t = setup();
  try {
    const { group, ben } = await groupWithDebt();
    const reads = [];
    const inner = globalThis.fetch;
    globalThis.fetch = async (url, init) => { if (String(url).includes('group_reminder_subs')) reads.push(String(url)); return inner(url, init); };
    const res = await call('getMyReminders', { group_id: group.id, member_id: ben }, { ...ENV, POSTMARK_GROUP_REMINDER_STREAM: '' });
    globalThis.fetch = inner;
    assert.equal(res.status, 200);
    assert.equal(res.data.available, false);
    assert.equal(res.data.mine, 'none');
    assert.deepEqual(reads, [], 'a deployment ahead of migration 0037 must not 500 on every group page');
  } finally { t.restore(); }
});

