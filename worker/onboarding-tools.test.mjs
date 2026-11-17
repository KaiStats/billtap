/**
 * The setup-call tools: "Send test alert" and the lead acknowledgement.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import { onRequestPost as leadPost } from './routes/restaurant-lead.js';

const ENV = {
  ENVIRONMENT: 'production',
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
  POSTMARK_SERVER_TOKEN: 'pm',
};

function stub({ user = 'user_1', restaurant = {}, postmarkStatus = 200 } = {}) {
  const original = globalThis.fetch;
  const mail = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname.includes('postmarkapp.com')) {
      mail.push(JSON.parse(init.body));
      return new Response('{}', { status: postmarkStatus });
    }
    if (u.pathname.includes('/auth/v1/user')) {
      return user ? new Response(JSON.stringify({ id: user })) : new Response('{}', { status: 401 });
    }
    if (u.pathname.endsWith('/restaurants')) {
      return new Response(JSON.stringify([{ id: 'r1', owner_id: 'user_1', name: 'Test Kitchen', ...restaurant }]));
    }
    // No earlier lead from this address today — the route looks before it
    // acknowledges, so a stub that answers every read with a row would say
    // every prospect had already been written to.
    if ((init.method || 'GET') === 'GET' && u.pathname.endsWith('/restaurant_leads')) {
      return new Response('[]');
    }
    return new Response(JSON.stringify([{ id: 'x' }]));
  };
  return { mail, restore: () => { globalThis.fetch = original; } };
}

const req = (path = '/api/fn/sendTestAlert', body) => new Request(`https://billtap.app${path}`, {
  method: 'POST',
  headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

test('a test alert goes only to the alert email on the owner\'s own row', async () => {
  const s = stub({ restaurant: { alert_email: 'gm@kitchen.co' } });
  try {
    const res = await HANDLERS.sendTestAlert({ env: ENV, request: req(), body: { to: 'attacker@evil.co' } });
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.email.to, 'gm@kitchen.co');
    assert.deepEqual(s.mail.map((m) => m.To), ['gm@kitchen.co']);
    assert.match(s.mail[0].Subject, /Test alert/);
    assert.equal(data.sms.reason, 'no_alert_phone');
  } finally { s.restore(); }
});

test('a provider refusal comes back as a reason the dashboard can show', async () => {
  const s = stub({ restaurant: { alert_email: 'gm@kitchen.co' }, postmarkStatus: 422 });
  try {
    const data = await (await HANDLERS.sendTestAlert({ env: ENV, request: req() })).json();
    assert.equal(data.ok, false);
    assert.equal(data.email.reason, 'email_send_failed');
  } finally { s.restore(); }
});

test('signed out is refused, and no contacts saved sends nothing', async () => {
  const out = stub({ user: null });
  try {
    assert.equal((await HANDLERS.sendTestAlert({ env: ENV, request: req() })).status, 401);
  } finally { out.restore(); }
  const s = stub({ restaurant: {} });
  try {
    const data = await (await HANDLERS.sendTestAlert({ env: ENV, request: req() })).json();
    assert.equal(data.email.reason, 'no_alert_email');
    assert.equal(s.mail.length, 0);
  } finally { s.restore(); }
});

test('a new lead gets an instant acknowledgement from hello@billtap.app', async () => {
  const s = stub();
  try {
    const res = await leadPost({
      request: req('/api/restaurant-lead', { restaurant_name: 'Taco Spot', email: 'Owner@Taco.co', contact_name: 'Ana' }),
      env: { ...ENV, LEAD_NOTIFY_TO: 'hello@billtap.app' },
    });
    assert.equal(res.status, 200);
    const ack = s.mail.find((m) => m.To === 'owner@taco.co');
    assert.ok(ack, 'the prospect was not acknowledged');
    assert.match(ack.From, /hello@billtap\.app/);
    assert.equal(ack.ReplyTo, 'hello@billtap.app');
    assert.ok(s.mail.some((m) => m.To === 'hello@billtap.app'), 'the operator still hears about the lead');
  } finally { s.restore(); }
});

test('a second lead from the same address the same day is not acknowledged again', async () => {
  const original = globalThis.fetch;
  const mail = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname.includes('postmarkapp.com')) { mail.push(JSON.parse(init.body)); return new Response('{}'); }
    // An earlier lead exists.
    return new Response(JSON.stringify([{ id: 'lead_1' }]));
  };
  try {
    const res = await leadPost({
      request: req('/api/restaurant-lead', { restaurant_name: 'Taco Spot', email: 'owner@taco.co' }),
      env: { ...ENV, LEAD_NOTIFY_TO: 'hello@billtap.app' },
    });
    assert.equal(res.status, 200);
    assert.ok(mail.some((m) => m.To === 'hello@billtap.app'), 'the operator still hears about it');
    assert.ok(!mail.some((m) => m.To === 'owner@taco.co'), 'the address is not mailed twice');
  } finally { globalThis.fetch = original; }
});

test('a link in the restaurant name is not mailed back to the address it came with', async () => {
  const s = stub();
  try {
    await leadPost({
      request: req('/api/restaurant-lead', { restaurant_name: 'Win at http://evil.example/x', email: 'victim@example.com' }),
      env: { ...ENV, LEAD_NOTIFY_TO: 'hello@billtap.app' },
    });
    const ack = s.mail.find((m) => m.To === 'victim@example.com');
    assert.ok(ack);
    assert.ok(!/evil\.example/.test(ack.Subject + ack.TextBody + ack.HtmlBody));
  } finally { s.restore(); }
});

// ── The test SMS draws on the same daily cap as a real alert ────────────────
//
// Any signed-in account can create a restaurant, put any number in
// alert_phone, and press "Send test alert". Before this the text went out with
// no daily cap at all, so the button was an SMS relay bounded only by the
// per-address limiter. It now takes from the `sms` bucket rating-alert uses.

const SMS_ENV = { ...ENV, TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM_NUMBER: '+15550000000' };

function smsStub({ budget }) {
  const original = globalThis.fetch;
  const texts = [];
  const budgetCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'api.twilio.com') { texts.push(String(init.body)); return new Response('{}', { status: 201 }); }
    if (u.hostname.includes('postmarkapp.com')) return new Response('{}', { status: 200 });
    if (u.pathname.endsWith('/rpc/consume_daily_budget')) {
      budgetCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify(budget));
    }
    if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'user_1' }));
    if (u.pathname.endsWith('/restaurants')) {
      return new Response(JSON.stringify([{ id: 'r1', owner_id: 'user_1', name: 'Test Kitchen', alert_email: 'gm@kitchen.co', alert_phone: '7025550100' }]));
    }
    return new Response(JSON.stringify([{ id: 'x' }]));
  };
  return { texts, budgetCalls, restore: () => { globalThis.fetch = original; } };
}

test('a test SMS takes one unit from the daily SMS budget before it is sent', async () => {
  const s = smsStub({ budget: true });
  try {
    const data = await (await HANDLERS.sendTestAlert({ env: SMS_ENV, request: req() })).json();
    assert.equal(data.sms.ok, true);
    assert.equal(s.texts.length, 1);
    assert.deepEqual(s.budgetCalls.map((b) => b.p_bucket), ['sms']);
  } finally { s.restore(); }
});

test('with the day\'s SMS budget spent, the test text is not sent but the email still is', async () => {
  const s = smsStub({ budget: false });
  try {
    const data = await (await HANDLERS.sendTestAlert({ env: SMS_ENV, request: req() })).json();
    assert.equal(s.texts.length, 0, 'no text past the cap');
    assert.equal(data.sms.ok, false);
    assert.equal(data.sms.reason, 'daily_budget');
    assert.equal(data.email.ok, true);
    assert.equal(data.ok, true);
  } finally { s.restore(); }
});
