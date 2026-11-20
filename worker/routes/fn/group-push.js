/**
 * Push notifications for groups: opt-in per phone, per group, as one member.
 *
 * What is sent, and to whom (never to the person who did it):
 *   an expense is added     → each member with a share of it
 *   a payment is reported   → the member it was paid to. Only whoever keeps
 *                             the books can confirm it, and the payee may
 *                             have only the view link, so the message asks
 *                             them to check, not to tap and confirm.
 *   a payment is confirmed  → the member who paid
 *   or marked not received
 *   a comment is written    → each member in that expense
 *
 * Off entirely until VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set (see
 * scripts/generate-vapid-keys.mjs). Bounded by the daily `push` budget.
 * A subscription the push service reports gone (404/410) is deleted.
 */
import { consumeDailyBudget } from '../../lib/budget.js';
import { serviceRole } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { isPushEndpoint, sendPush } from '../../lib/webpush.js';
import { formatCents } from '../../../shared/group-ledger.js';
import { sha256Hex } from './shared.js';
import { loadGroup, requireGroupId, requireSupabase } from './groups.js';

export const pushAvailable = (env) => Boolean(env?.VAPID_PUBLIC_KEY && env?.VAPID_PRIVATE_KEY);
const KEY_RE = /^[A-Za-z0-9_-]+$/;
const memberIds = (group) => (Array.isArray(group?.members) ? group.members.filter((m) => !m.left).map((m) => m.id) : []);
const subId = async (groupId, endpoint) => `${groupId}:${(await sha256Hex(endpoint)).slice(0, 32)}`;

/**
 * Sends one message to every subscribed phone of the given members. Never
 * throws; returns how many were delivered.
 * @param {any} env
 * @param {any} svc
 * @param {{ group: any, to: string[], except?: string|null, title: string, body: string, url: string, tag?: string }} msg
 */
export async function notifyMembers(env, svc, { group, to, except = null, title, body, url, tag = undefined }) {
  if (!pushAvailable(env)) return 0;
  // Only people still in the group; someone removed is never notified again.
  const active = memberIds(group);
  const targets = [...new Set(to)].filter((id) => id && id !== except && active.includes(id));
  if (!targets.length) return 0;
  let delivered = 0;
  try {
    const subs = (await svc.entity('GroupPushSub').filter({ group_id: group.id }, { limit: 500 })).filter((s) => targets.includes(s.member_id));
    for (const s of subs) {
      if (!await consumeDailyBudget(env, 'push')) break;
      try {
        const status = await sendPush(env, s, { title, body, url, tag: tag || group.id });
        if (status === 404 || status === 410) await svc.entity('GroupPushSub').remove(s.id);
        else if (status >= 200 && status < 300) delivered += 1;
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', job: 'group-push', step: 'send', group_id: group.id, message: error?.message }));
      }
    }
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', job: 'group-push', step: 'load', group_id: group?.id, message: error?.message }));
  }
  return delivered;
}

/** Runs after the response when the platform allows it; awaited otherwise (tests). */
export async function later(waitUntil, job) {
  if (typeof waitUntil === 'function') { waitUntil(job); return; }
  await job;
}

const nameIn = (group, id) => group.members.find((m) => m.id === id)?.name || 'Someone';
const money = (group, cents) => formatCents(cents, { currency: group.currency || 'USD' });

/**
 * What happened, as a notification. Pure, for tests.
 * @param {string} kind
 * @param {{ group: any, entry: any, actor?: string|null, comment?: string|null }} p
 */
export function messageFor(kind, { group, entry, actor = null, comment = null }) {
  const url = `/g/${group.id}`;
  const who = actor ? nameIn(group, actor) : 'Someone';
  if (kind === 'expense') {
    return { title: group.name, body: `${who} added ${entry.description}: ${money(group, entry.amount_cents)}`, url };
  }
  if (kind === 'payment_reported') {
    const from = Object.keys(entry.paid || {})[0];
    return { title: group.name, body: `${nameIn(group, from)} says they paid you ${money(group, entry.amount_cents)}. Check that it arrived.`, url };
  }
  if (kind === 'payment_confirmed' || kind === 'payment_rejected') {
    const to = Object.keys(entry.owed || {})[0];
    const verb = kind === 'payment_confirmed' ? 'confirmed it arrived' : 'marked it as not received';
    return { title: group.name, body: `Your ${money(group, entry.amount_cents)} payment to ${nameIn(group, to)}: ${verb}.`, url };
  }
  if (kind === 'comment') {
    const text = String(comment || '').slice(0, 120);
    return { title: `${group.name}: ${entry.description}`, body: `${who}: ${text}`, url };
  }
  return null;
}

export const GROUP_PUSH_HANDLERS = {
  /** Whether push is switched on, and the key a phone subscribes with. */
  async getPushConfig({ env }) {
    return json({ available: pushAvailable(env), public_key: pushAvailable(env) ? env.VAPID_PUBLIC_KEY : null });
  },

  /** Turns notifications on for this phone in this group, as one member. Any link to the group. */
  async subscribeGroupPush({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!pushAvailable(env)) return json({ error: 'Notifications are not available yet.' }, 503);
    const sub = body?.subscription || {};
    const endpoint = String(sub.endpoint || '');
    const p256dh = String(sub.keys?.p256dh || '');
    const auth = String(sub.keys?.auth || '');
    if (!isPushEndpoint(endpoint)) return json({ error: 'That is not a notification service this app can use.' }, 400);
    if (!KEY_RE.test(p256dh) || p256dh.length < 80 || p256dh.length > 100 || !KEY_RE.test(auth) || auth.length < 16 || auth.length > 32) {
      return json({ error: 'The notification keys could not be read.' }, 400);
    }
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const member = typeof body?.member_id === 'string' && memberIds(group).includes(body.member_id) ? body.member_id : null;
    if (!member) return json({ error: 'Choose which one you are first.' }, 400);
    const id = await subId(group.id, endpoint);
    const row = { member_id: member, endpoint, p256dh, auth, updated_date: new Date().toISOString() };
    const existing = await svc.entity('GroupPushSub').filter({ id });
    if (existing[0]) await svc.entity('GroupPushSub').update(id, row);
    else await svc.entity('GroupPushSub').create({ id, group_id: group.id, ...row });
    return json({ subscribed: true });
  },

  /** Turns them off. Needs the endpoint, which only that phone knows. */
  async unsubscribeGroupPush({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const endpoint = String(body?.endpoint || '');
    if (!endpoint) return json({ error: 'Missing endpoint' }, 400);
    const svc = serviceRole(env);
    const id = await subId(body.group_id, endpoint);
    const rows = await svc.entity('GroupPushSub').filter({ id, group_id: body.group_id });
    if (rows[0]) await svc.entity('GroupPushSub').remove(id);
    return json({ subscribed: false });
  },

  /** Whether this phone is subscribed in this group. */
  async getGroupPush({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const endpoint = String(body?.endpoint || '');
    if (!endpoint || !pushAvailable(env)) return json({ subscribed: false, available: pushAvailable(env) });
    const svc = serviceRole(env);
    const rows = await svc.entity('GroupPushSub').filter({ id: await subId(body.group_id, endpoint) });
    return json({ subscribed: Boolean(rows[0]), available: true, member_id: rows[0]?.member_id || null });
  },
};
