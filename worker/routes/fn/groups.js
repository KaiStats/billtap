/**
 * Groups: a running ledger for roommates, couples and trips.
 *
 * The money math is in shared/group-ledger.js and is the same code the group
 * screen previews with. This file decides who may do what, and stores it.
 *
 * ── Who may do what ─────────────────────────────────────────────────────────
 *
 *   read    anyone holding the group id (128 random bits, like a split link)
 *   change  anyone holding the edit key minted by createGroup, which is stored
 *           only as a SHA-256, or the signed-in person who created the group
 *
 * That is the split's host-key model on purpose (see isHost in
 * session-model.js): one mechanism, already reviewed, rather than a second.
 *
 * ── What is free ────────────────────────────────────────────────────────────
 *
 * All of it. No cap on groups, members (up to 50 per group, the same as a
 * split) or entries, and no wait between entries. The incumbent's free tier
 * limits how many expenses a day you may enter; the rate limiter here exists
 * to stop a script, not a household.
 */
import {
  GROUP_KINDS, MAX_AMOUNT_CENTS, MAX_MEMBERS, RECUR_EVERY, cleanMemberName, dueDates, isCurrency, isDate,
  normalizeEntry, sanitizeDefaultSplit,
} from '../../../shared/group-ledger.js';
import { sanitizePolicy } from '../../../shared/group-reminders.js';
import { normalizeHandle, PAYMENT_METHODS } from '../../../shared/payment-apps.js';
import { backendName, currentUser, serviceRole } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { AppError } from '../../lib/errors.js';
import { fetchWithTimeout } from '../../lib/http.js';
import { b64url, clean, etagJson, safeEqual, sha256Hex } from './shared.js';
import { entryDiff } from '../../../shared/group-events.js';
import { deleteGroupReceipts, recordEvent } from './group-history.js';
import { later, messageFor, notifyMembers } from './group-push.js';

export const GROUP_ID_RE = /^g_[A-Za-z0-9_-]{16,32}$/;
/** An id the phone makes up for an entry, so a resend after going offline is stored once. */
const CLIENT_ID_RE = /^c_[A-Za-z0-9_-]{8,40}$/;
const clientIdOf = (body) => (CLIENT_ID_RE.test(String(body?.client_id || '')) ? body.client_id : null);

/**
 * Inserts an entry; if two sends of the same client id race, the unique index
 * refuses the second and the first one's row is returned instead.
 * @returns {Promise<{ entry: any, duplicate: boolean }>}
 */
async function createOnce(svc, groupId, clientId, row) {
  try {
    return { entry: await svc.entity('GroupEntry').create(row), duplicate: false };
  } catch (error) {
    if (!(error?.status === 409 || error?.body?.code === '23505')) throw error;
    // The same client id, sent twice at once: the other request stored it.
    const prior = await alreadyStored(svc, groupId, clientId);
    if (prior) return { entry: prior, duplicate: true };
    // The same entry id: a repeating expense's first occurrence, made by
    // materializeRecurring because someone opened the group in the moment
    // between its rule being added and this insert. It is this expense.
    const same = (await svc.entity('GroupEntry').filter({ id: row.id, group_id: groupId }))[0];
    if (same && row.recurring_id && same.recurring_id === row.recurring_id) return { entry: same, duplicate: false };
    throw error;
  }
}

/** The entry already stored for this client id, if any. */
async function alreadyStored(svc, groupId, clientId) {
  if (!clientId) return null;
  const rows = await svc.entity('GroupEntry').filter({ group_id: groupId, client_id: clientId });
  return rows[0] || null;
}

export const ENTRY_ID_RE = /^(e_[A-Za-z0-9_-]{8,24}|r_[A-Za-z0-9_-]{4,16}_\d{8})$/;
const RULE_ID_RE = /^r_[A-Za-z0-9_-]{4,16}$/;

const rand = (bytes) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export const mintGroupId = () => `g_${rand(16)}`;
const mintMemberId = () => `m_${rand(6)}`;
const mintEntryId = () => `e_${rand(12)}`;
const mintRuleId = () => `r_${rand(6)}`;
const mintEditKey = () => rand(24);

/** Exchange rates, per isolate, for six hours: reference rates move once a day. */
const fxCache = new Map();
const FX_TTL_MS = 6 * 60 * 60 * 1000;
/** A rate is a suggestion; the form works without one, so it is not worth a long wait. */
const FX_TIMEOUT_MS = 4000;

/**
 * How many live entries one read returns at most: twenty pages of a thousand,
 * five decades of daily groceries, and still well inside a Worker's subrequest
 * budget. Was 5,000 until 11 Dec 2026 ("no caps, ever"). A read that hits it
 * says so (complete: false) rather than letting balances, member removal or a
 * reminder silently work from part of the group.
 */
export const MAX_ENTRIES_READ = 20000;
const PAGE = 1000;

export function requireSupabase(env) {
  if (backendName(env) !== 'supabase') {
    throw new AppError('groups_unavailable', 'Groups are not available on this server.', 503);
  }
}

export function requireGroupId(id) {
  if (typeof id !== 'string' || !GROUP_ID_RE.test(id)) {
    throw new AppError('invalid_group', 'That group link is not valid.', 400);
  }
}

export async function loadGroup(svc, groupId) {
  const rows = await svc.entity('Group').filter({ id: groupId });
  const group = rows[0];
  if (!group) throw new AppError('group_not_found', 'That group does not exist, or it was deleted.', 404);
  return group;
}

/** May this request change the group? The edit key, or being its signed-in creator. */
export async function canEditGroup(env, request, group, editKey) {
  if (group.edit_key_hash && typeof editKey === 'string' && editKey) {
    if (safeEqual(await sha256Hex(editKey), group.edit_key_hash)) return true;
  }
  if (!group.created_by_id) return false;
  const user = await currentUser(env, request).catch(() => null);
  return Boolean(user?.id && user.id === group.created_by_id);
}

export async function requireEditor(env, request, group, editKey) {
  if (!(await canEditGroup(env, request, group, editKey))) {
    throw new AppError('group_read_only', 'You can view this group but not change it. Ask whoever made it for the edit link.', 403);
  }
}

/**
 * A locked expense (0043) refuses edits and deletes from everyone, the people
 * who keep the books included, until one of them unlocks it (lockGroupEntry).
 */
function refuseIfLocked(entry) {
  if (entry?.locked) throw new AppError('entry_locked', 'This expense is locked. Unlock it first to change it.', 409);
}

/** The group as a client sees it: everything but the edit key's hash. */
export function publicGroup(group) {
  const { edit_key_hash, ...rest } = group || {};
  return rest;
}

const memberIds = (group) => (Array.isArray(group?.members) ? group.members.map((m) => m.id) : []);
const currencyOf = (group) => (isCurrency(group?.currency) ? group.currency : 'USD');

/** How many unconfirmed payments a group may hold, so a view link cannot be used to flood it. */
const MAX_PENDING = 50;

/**
 * Whether the group's creator is on Pro, which unlocks Pro's group features for
 * everybody in it. One subscription per group, not one per person: the
 * bookkeeper pays, the in-laws do not have to.
 */
async function creatorIsPro(svc, group) {
  if (!group?.created_by_id) return false;
  try {
    const rows = await svc.entity('Profile').filter({ id: group.created_by_id }, { select: 'id,plan,plan_expires_at' });
    const profile = rows[0];
    const expires = Number(profile?.plan_expires_at) || null;
    return profile?.plan === 'pro' && (!expires || Date.now() < expires);
  } catch {
    return false;
  }
}

/** A member's saved payment app, validated the same way a split host's is. */
function cleanPayment(raw) {
  if (!raw || typeof raw !== 'object' || !raw.handle) return null;
  if (!PAYMENT_METHODS.includes(raw.method)) return null;
  const r = normalizeHandle(raw.method, raw.handle);
  return 'handle' in r ? { method: raw.method, handle: r.handle } : null;
}

/**
 * A compare-and-swap on the group row, retried on contention.
 * `mutate(latest)` returns the patch, or null for nothing to do.
 */
async function patchGroup(svc, groupId, mutate, attempts = 6) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 20 * attempt * (0.5 + Math.random())));
    const latest = await loadGroup(svc, groupId);
    const patch = mutate(latest);
    if (!patch) return latest;
    const written = await svc.entity('Group').update(
      groupId,
      { ...patch, version: (latest.version || 0) + 1, updated_date: new Date().toISOString() },
      { ifMatch: { version: latest.version || 0 } },
    );
    if (written) return written;
  }
  throw new AppError('group_busy', 'Several people are changing this group right now. Please try again.', 503, { retry: true });
}

/**
 * Every live entry of a group, newest first, and whether that is all of them.
 * `complete` is false only when the group has more than MAX_ENTRIES_READ live
 * entries; callers that add money up or decide who is "in" the group must not
 * act as if a partial list were the whole one.
 *
 * @returns {Promise<{ entries: any[], complete: boolean }>}
 */
export async function readEntries(svc, groupId) {
  const out = [];
  let complete = false;
  for (let offset = 0; offset < MAX_ENTRIES_READ; offset += PAGE) {
    const rows = await svc.entity('GroupEntry').filter(
      { group_id: groupId, deleted_at: { is: 'null' } },
      { order: '-created_date', limit: PAGE, offset },
    );
    out.push(...rows);
    if (rows.length < PAGE) { complete = true; break; }
  }
  if (!complete) {
    // Exactly at the cap: one more row decides whether anything was left out.
    const more = await svc.entity('GroupEntry').filter(
      { group_id: groupId, deleted_at: { is: 'null' } },
      { select: 'id', order: '-created_date', limit: 1, offset: MAX_ENTRIES_READ },
    );
    complete = more.length === 0;
  }
  const entries = out.sort((a, b) => String(b.occurred_on).localeCompare(String(a.occurred_on))
    || String(b.created_date).localeCompare(String(a.created_date)));
  return { entries, complete };
}

/** The first entry of a recurring rule and every one after it get the same, predictable id. */
const recurringEntryId = (ruleId, date) => `${ruleId}_${date.replace(/-/g, '')}`;

const isConflict = (error) => error?.status === 409 || error?.body?.code === '23505';

/**
 * Creates every recurring expense that has come due, and records how far each
 * rule has got.
 *
 * Done on read rather than by a nightly job: rent is "added" the first time
 * anybody opens the group after the 1st, which is the only time anybody could
 * notice whether it had been. Entry ids are derived from the rule and the date,
 * so two phones opening the group at once insert the same row twice and the
 * second insert is refused by the primary key instead of doubling the rent.
 */
export async function materializeRecurring(svc, group, today) {
  const rules = Array.isArray(group.recurring) ? group.recurring : [];
  const ids = memberIds(group);
  const advanced = {};
  for (const rule of rules) {
    const dates = dueDates(rule, today, rule.last_on || null);
    for (const date of dates) {
      const result = normalizeEntry({ ...rule.template, occurred_on: date }, ids, { currency: currencyOf(group) });
      if ('error' in result) break; // a member was removed; the rule stops rather than guessing
      try {
        await svc.entity('GroupEntry').create({
          ...result.entry,
          id: recurringEntryId(rule.id, date),
          group_id: group.id,
          recurring_id: rule.id,
        });
      } catch (error) {
        if (!isConflict(error)) throw error;
      }
      advanced[rule.id] = date;
    }
  }
  if (!Object.keys(advanced).length) return group;
  return patchGroup(svc, group.id, (latest) => ({
    recurring: (latest.recurring || []).map((r) => (advanced[r.id] && (!r.last_on || advanced[r.id] > r.last_on)
      ? { ...r, last_on: advanced[r.id] } : r)),
    last_activity_at: new Date().toISOString(),
  }));
}

const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Bumps the activity clock without touching anything a concurrent writer might be changing. */
export function touch(svc, groupId) {
  return svc.entity('Group').update(groupId, { last_activity_at: new Date().toISOString() }).catch(() => null);
}

/** The fields of an expense a recurring rule repeats. */
function templateOf(input) {
  const t = {
    type: 'expense',
    description: input.description,
    amount_cents: input.amount_cents,
    split: input.split,
    category: input.category,
    note: input.note || null,
  };
  if (input.paid_amounts) t.paid_amounts = input.paid_amounts;
  else t.paid_by = input.paid_by;
  return t;
}

export const GROUP_HANDLERS = {
  async createGroup({ env, request, body }) {
    requireSupabase(env);
    const name = clean(body?.name, 60).replace(/\s+/g, ' ');
    if (!name) return json({ error: 'Give the group a name.' }, 400);
    const kind = GROUP_KINDS.includes(body?.kind) ? body.kind : 'other';
    const currency = isCurrency(body?.currency) ? body.currency : 'USD';
    const names = (Array.isArray(body?.members) ? body.members : [])
      .map((m) => cleanMemberName(typeof m === 'string' ? m : m?.name))
      .filter(Boolean);
    // The first spelling of a name wins: "Ben" then "ben" is one Ben.
    const byKey = new Map();
    for (const n of names) if (!byKey.has(n.toLowerCase())) byKey.set(n.toLowerCase(), n);
    const unique = [...byKey.values()];
    if (!unique.length) return json({ error: 'Add at least one person.' }, 400);
    if (unique.length > MAX_MEMBERS) return json({ error: `A group can have up to ${MAX_MEMBERS} people.` }, 400);

    const members = unique.map((n) => ({ id: mintMemberId(), name: n }));
    const editKey = mintEditKey();
    const user = await currentUser(env, request).catch(() => null);
    const svc = serviceRole(env);
    const group = await svc.entity('Group').create({
      id: mintGroupId(),
      name,
      kind,
      currency,
      members,
      recurring: [],
      edit_key_hash: await sha256Hex(editKey),
      created_by_id: user?.id || null,
    });
    // The key is returned exactly once. The client keeps it; we keep its hash.
    return json({ group: publicGroup(group), edit_key: editKey, me: members[0].id, can_edit: true });
  },

  async getGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    let group = await loadGroup(svc, body.group_id);
    group = await materializeRecurring(svc, group, todayUtc());
    const [{ entries, complete }, can_edit, pro] = await Promise.all([
      readEntries(svc, group.id),
      canEditGroup(env, request, group, body?.edit_key),
      creatorIsPro(svc, group),
    ]);
    return etagJson(request, { group: publicGroup(group), entries, complete, can_edit, pro });
  },

  /**
   * Groups a signed-in person created or saved, for their list on any device,
   * with which member they said they are in each.
   */
  async listMyGroups({ env, request }) {
    requireSupabase(env);
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ groups: [] });
    const svc = serviceRole(env);
    const select = 'id,name,kind,currency,members,last_activity_at';
    const [created, saves] = await Promise.all([
      svc.entity('Group').filter({ created_by_id: user.id }, { select, order: '-last_activity_at', limit: 200 }),
      svc.entity('GroupSave').filter({ user_id: user.id }, { select: 'group_id,member_id', limit: 200 }).catch(() => []),
    ]);
    const me = Object.fromEntries(saves.map((r) => [r.group_id, r.member_id || null]));
    const have = new Set(created.map((g) => g.id));
    const saved = [];
    for (const id of saves.map((r) => r.group_id).filter((id) => !have.has(id))) {
      const rows = await svc.entity('Group').filter({ id }, { select });
      if (rows[0]) saved.push(rows[0]);
    }
    const groups = [...created.map((g) => ({ ...g, role: 'creator' })), ...saved.map((g) => ({ ...g, role: 'saved' }))]
      .map((g) => ({ ...g, me: me[g.id] || null }));
    return json({ groups });
  },

  /**
   * Keep a group in a signed-in person's list, and remember which member they
   * are. Grants nothing: a saved group is exactly as editable as it was.
   */
  async saveGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ error: 'Sign in to save this group to your account.', code: 'unauthorized' }, 401);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const member = typeof body?.member_id === 'string' && memberIds(group).includes(body.member_id) ? body.member_id : null;
    const id = `${user.id}:${group.id}`;
    const existing = await svc.entity('GroupSave').filter({ id });
    if (existing[0]) {
      await svc.entity('GroupSave').update(id, { member_id: member });
    } else {
      await svc.entity('GroupSave').create({ id, user_id: user.id, group_id: group.id, member_id: member });
    }
    return json({ saved: true, member_id: member });
  },

  async unsaveGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ error: 'Sign in first.', code: 'unauthorized' }, 401);
    await serviceRole(env).entity('GroupSave').remove(`${user.id}:${body.group_id}`);
    return json({ saved: false });
  },

  /**
   * Name, kind and members.
   *
   * `members` is the whole list as the client wants it. A member who is gone
   * from the list but appears in any entry is kept and marked as left, so the
   * history still adds up; one who never took part is removed outright.
   */
  async updateGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);

    const name = body?.name !== undefined ? clean(body.name, 60).replace(/\s+/g, ' ') : null;
    if (name === '') return json({ error: 'Give the group a name.' }, 400);
    const kind = GROUP_KINDS.includes(body?.kind) ? body.kind : null;
    const currency = isCurrency(body?.currency) && body.currency !== currencyOf(group) ? body.currency : null;
    if (currency) {
      // Every stored amount is in the group's currency, so changing it under
      // existing entries would relabel them rather than convert them.
      const live = await svc.entity('GroupEntry').filter({ group_id: group.id, deleted_at: { is: 'null' } }, { select: 'id', limit: 1 });
      if (live.length) return json({ error: 'The currency can only be changed before the first expense. Add expenses in other currencies instead; they are converted.' }, 400);
    }

    let referenced = null;
    if (Array.isArray(body?.members)) {
      const { entries, complete } = await readEntries(svc, group.id);
      // Who appears in an expense decides who can be removed; a partial read
      // could miss someone and orphan their old expenses. Refuse rather than guess.
      if (!complete) return json({ error: 'This group has too many expenses to check who is in them, so people cannot be removed from it right now.', code: 'too_many_entries' }, 409);
      referenced = new Set();
      for (const e of entries) {
        for (const id of [...Object.keys(e.paid || {}), ...Object.keys(e.owed || {})]) referenced.add(id);
      }
      for (const rule of group.recurring || []) {
        const t = rule.template || {};
        for (const id of [t.paid_by, ...Object.keys(t.paid_amounts || {}), ...(t.split?.members || []),
          ...Object.keys(t.split?.amounts || {}), ...Object.keys(t.split?.percents || {}), ...Object.keys(t.split?.shares || {})]) {
          if (id) referenced.add(id);
        }
      }
    }

    let invalid = null;
    const updated = await patchGroup(svc, group.id, (latest) => {
      const patch = {};
      if (name) patch.name = name;
      if (kind) patch.kind = kind;
      if (currency) patch.currency = currency;
      if (body?.default_split !== undefined) patch.default_split = sanitizeDefaultSplit(body.default_split, memberIds(latest));
      // Weekly reminders on or off for the group. Turning them on emails
      // nobody: each member still opts in with their own address (see
      // fn/group-reminders.js). Anything malformed is stored as off.
      if (body?.reminder_policy !== undefined) patch.reminder_policy = sanitizePolicy(body.reminder_policy);
      if (referenced) {
        const current = new Map((latest.members || []).map((m) => [m.id, m]));
        const next = [];
        const seen = new Set();
        for (const raw of body.members.slice(0, MAX_MEMBERS + 1)) {
          const memberName = cleanMemberName(raw?.name);
          if (!memberName) continue;
          const existing = raw?.id && current.get(raw.id);
          const id = existing ? existing.id : mintMemberId();
          if (seen.has(id)) continue;
          seen.add(id);
          const payment = raw?.payment === null ? null : (cleanPayment(raw?.payment) || existing?.payment || null);
          next.push({ id, name: memberName, ...(payment ? { payment } : {}) });
        }
        for (const m of latest.members || []) {
          if (seen.has(m.id)) continue;
          if (referenced.has(m.id)) next.push({ ...m, left: true });
        }
        if (!next.some((m) => !m.left)) { invalid = 'A group needs at least one person.'; return null; }
        if (next.length > MAX_MEMBERS) { invalid = `A group can have up to ${MAX_MEMBERS} people.`; return null; }
        patch.members = next;
      }
      return Object.keys(patch).length ? { ...patch, last_activity_at: new Date().toISOString() } : null;
    });
    if (invalid) return json({ error: invalid }, 400);
    // Someone removed from the group stops getting its notifications at once.
    const stillIn = new Set((updated?.members || []).filter((m) => !m.left).map((m) => m.id));
    try {
      const subs = await svc.entity('GroupPushSub').filter({ group_id: updated.id }, { select: 'id,member_id', limit: 500 });
      for (const s of subs) if (!stillIn.has(s.member_id)) await svc.entity('GroupPushSub').remove(s.id);
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', job: 'group-push', step: 'prune', group_id: updated?.id, message: error?.message }));
    }
    return json({ group: publicGroup(updated) });
  },

  async addGroupEntry({ env, request, body, waitUntil }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);

    // Sent again after a phone came back online: answer with what is stored.
    const clientId = clientIdOf(body);
    const prior = await alreadyStored(svc, group.id, clientId);
    if (prior) return json({ entry: prior, duplicate: true });

    const input = body?.entry || {};
    const result = normalizeEntry(input, memberIds(group), { currency: currencyOf(group) });
    if ('error' in result) return json({ error: result.error }, 400);
    // Whoever keeps the books is the authority: what they record is confirmed.
    result.entry.status = 'confirmed';

    const repeat = result.entry.type === 'expense' && RECUR_EVERY.includes(input.repeat) ? input.repeat : null;
    let id = mintEntryId();
    let recurring_id = null;
    if (repeat) {
      recurring_id = mintRuleId();
      id = recurringEntryId(recurring_id, result.entry.occurred_on);
      const rule = {
        id: recurring_id,
        every: repeat,
        start_on: result.entry.occurred_on,
        last_on: result.entry.occurred_on,
        ...(isDate(input.repeat_until) ? { until: input.repeat_until } : {}),
        template: templateOf({ ...input, ...result.entry, paid_by: input.paid_by, paid_amounts: input.paid_amounts }),
      };
      await patchGroup(svc, group.id, (latest) => {
        if ((latest.recurring || []).length >= 50) throw new AppError('too_many_recurring', 'A group can have up to 50 repeating expenses.', 400);
        return { recurring: [...(latest.recurring || []), rule] };
      });
    }

    const row = await createOnce(svc, group.id, clientId, { ...result.entry, id, group_id: group.id, recurring_id, ...(clientId ? { client_id: clientId } : {}) });
    if (row.duplicate) {
      // Two copies of one repeating expense raced: only one entry was stored,
      // so the rule this copy added must go too, or every later occurrence
      // would be added twice.
      if (recurring_id) await patchGroup(svc, group.id, (latest) => ({ recurring: (latest.recurring || []).filter((r) => r.id !== recurring_id) }));
      return json({ entry: row.entry, duplicate: true });
    }
    await recordEvent(svc, { group, entryId: row.entry.id, kind: 'created', actor: body?.actor });
    await touch(svc, group.id);
    const msg = messageFor('expense', { group, entry: row.entry, actor: body?.actor });
    await later(waitUntil, notifyMembers(env, svc, { group, to: Object.keys(row.entry.owed || {}), except: body?.actor, ...msg }));
    return json({ entry: row.entry });
  },

  async updateGroupEntry({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!ENTRY_ID_RE.test(String(body?.entry_id || ''))) return json({ error: 'Invalid entry_id' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);

    const rows = await svc.entity('GroupEntry').filter({ id: body.entry_id, group_id: group.id });
    if (!rows[0]) return json({ error: 'That entry was not found.' }, 404);
    refuseIfLocked(rows[0]);
    const result = normalizeEntry(body?.entry || {}, memberIds(group), { currency: currencyOf(group) });
    if ('error' in result) return json({ error: result.error }, 400);
    const row = await svc.entity('GroupEntry').update(body.entry_id, { ...result.entry, updated_date: new Date().toISOString() });
    const diff = entryDiff(rows[0], row);
    if (Object.keys(diff).length) await recordEvent(svc, { group, entryId: row.id, kind: 'edited', actor: body?.actor, diff });
    await touch(svc, group.id);
    return json({ entry: row });
  },

  /** Deletes an entry, or with `undo: true` brings it back. */
  async deleteGroupEntry({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!ENTRY_ID_RE.test(String(body?.entry_id || ''))) return json({ error: 'Invalid entry_id' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const rows = await svc.entity('GroupEntry').filter({ id: body.entry_id, group_id: group.id });
    if (!rows[0]) return json({ error: 'That entry was not found.' }, 404);
    refuseIfLocked(rows[0]);
    const row = await svc.entity('GroupEntry').update(body.entry_id, {
      deleted_at: body?.undo ? null : new Date().toISOString(),
      updated_date: new Date().toISOString(),
    });
    await recordEvent(svc, { group, entryId: row.id, kind: body?.undo ? 'restored' : 'deleted', actor: body?.actor });
    await touch(svc, group.id);
    return json({ entry: row });
  },

  /**
   * Locks or unlocks an expense or payment (world-class spec; Kai chose locks
   * first, 11 Dec). Only whoever keeps the books: the same requireEditor as
   * every other change. Every lock and unlock goes in the entry's history.
   * Asking for the state it is already in changes nothing and logs nothing.
   */
  async lockGroupEntry({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!ENTRY_ID_RE.test(String(body?.entry_id || ''))) return json({ error: 'Invalid entry_id' }, 400);
    if (typeof body?.locked !== 'boolean') return json({ error: 'Say whether to lock it or unlock it.' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const rows = await svc.entity('GroupEntry').filter({ id: body.entry_id, group_id: group.id });
    if (!rows[0] || rows[0].deleted_at) return json({ error: 'That entry was not found.' }, 404);
    if (Boolean(rows[0].locked) === body.locked) return json({ entry: rows[0] });
    const row = await svc.entity('GroupEntry').update(body.entry_id, { locked: body.locked, updated_date: new Date().toISOString() });
    await recordEvent(svc, { group, entryId: row.id, kind: body.locked ? 'locked' : 'unlocked', actor: body?.actor });
    await touch(svc, group.id);
    return json({ entry: row });
  },

  /**
   * "I paid": a payment reported from any link, edit key or not.
   *
   * The person paying back is usually the one with the view-only link, and the
   * one place the incumbent's reviews say settling up goes wrong is recording a
   * payment made outside the app. So anyone with the link may say they paid,
   * and it is shown to everyone as on its way, but it moves no balance until
   * someone who keeps the books confirms it. A tap on "Open Venmo" is not
   * money arriving, and the ledger does not pretend it is.
   */
  async reportGroupPayment({ env, request, body, waitUntil }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const clientId = clientIdOf(body);
    const prior = await alreadyStored(svc, group.id, clientId);
    if (prior) return json({ entry: prior, duplicate: true });
    const input = { ...(body?.payment || {}), type: 'payment' };
    const result = normalizeEntry(input, memberIds(group), { currency: currencyOf(group) });
    if ('error' in result) return json({ error: result.error }, 400);
    if (result.entry.amount_cents > MAX_AMOUNT_CENTS) return json({ error: 'That amount is too large.' }, 400);

    const editor = await canEditGroup(env, request, group, body?.edit_key);
    const pending = editor ? [] : await svc.entity('GroupEntry').filter(
      { group_id: group.id, status: 'reported', deleted_at: { is: 'null' } }, { select: 'id', limit: MAX_PENDING },
    );
    if (pending.length >= MAX_PENDING) {
      return json({ error: 'This group has a lot of payments waiting to be confirmed. Ask whoever keeps the books to confirm them first.' }, 429);
    }
    const made = await createOnce(svc, group.id, clientId, {
      ...result.entry,
      id: mintEntryId(),
      group_id: group.id,
      status: editor ? 'confirmed' : 'reported',
      ...(clientId ? { client_id: clientId } : {}),
    });
    if (made.duplicate) return json({ entry: made.entry, duplicate: true });
    await recordEvent(svc, { group, entryId: made.entry.id, kind: editor ? 'created' : 'payment_reported', actor: body?.actor });
    await touch(svc, group.id);
    if (!editor) {
      // Only a payment that is waiting needs the payee to look.
      const msg = messageFor('payment_reported', { group, entry: made.entry, actor: body?.actor });
      await later(waitUntil, notifyMembers(env, svc, { group, to: Object.keys(made.entry.owed || {}), except: body?.actor, ...msg }));
    }
    return json({ entry: made.entry });
  },

  /**
   * "Not on the list? Add me": someone who opened an invite link adds their own
   * name to the group.
   *
   * Open to anyone holding the link, like reporting a payment, because the
   * people being invited are exactly the ones without the edit key, and asking
   * the bookkeeper to type in every cousin is the friction this removes. What
   * it can do is narrow: add one name, never rename or remove anyone, never
   * touch an expense. A name already in the group (any capitalisation) returns
   * that member instead of a duplicate. The group's cap of 50 still holds, and
   * the bookkeeper can remove anyone added by mistake.
   */
  async joinGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const name = cleanMemberName(body?.name);
    if (!name) return json({ error: 'Add your name.' }, 400);
    const svc = serviceRole(env);
    let joined = null;
    let full = false;
    const updated = await patchGroup(svc, body.group_id, (latest) => {
      const members = latest.members || [];
      const existing = members.find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        joined = existing.id;
        return existing.left ? { members: members.map((m) => (m.id === existing.id ? { id: m.id, name: m.name, ...(m.payment ? { payment: m.payment } : {}) } : m)) } : null;
      }
      if (members.length >= MAX_MEMBERS) { full = true; return null; }
      joined = mintMemberId();
      return { members: [...members, { id: joined, name }], last_activity_at: new Date().toISOString() };
    });
    if (full) return json({ error: `This group already has ${MAX_MEMBERS} people. Ask whoever keeps the books to make room.` }, 409);
    const can_edit = await canEditGroup(env, request, updated, body?.edit_key);
    return json({ group: publicGroup(updated), me: joined, can_edit });
  },

  /** Confirms a reported payment ("it arrived") or rejects it ("it didn't"). Edit key only. */
  async confirmGroupPayment({ env, request, body, waitUntil }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!ENTRY_ID_RE.test(String(body?.entry_id || ''))) return json({ error: 'Invalid entry_id' }, 400);
    const decision = body?.decision === 'reject' ? 'rejected' : body?.decision === 'confirm' ? 'confirmed' : null;
    if (!decision) return json({ error: 'decision must be confirm or reject' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const rows = await svc.entity('GroupEntry').filter({ id: body.entry_id, group_id: group.id });
    if (!rows[0] || rows[0].type !== 'payment') return json({ error: 'That payment was not found.' }, 404);
    const row = await svc.entity('GroupEntry').update(body.entry_id, { status: decision, updated_date: new Date().toISOString() });
    const kind = decision === 'confirmed' ? 'payment_confirmed' : 'payment_rejected';
    await recordEvent(svc, { group, entryId: row.id, kind, actor: body?.actor });
    await touch(svc, group.id);
    await later(waitUntil, notifyMembers(env, svc, { group, to: Object.keys(row.paid || {}), except: body?.actor, ...messageFor(kind, { group, entry: row }) }));
    return json({ entry: row });
  },

  /**
   * Today's exchange rate between two currencies, for the expense form to
   * suggest. The person can always type their own: the rate their card
   * actually charged is the right one, and this is only a starting point.
   *
   * From the European Central Bank's reference rates via Frankfurter, which
   * needs no key. Only the two currency codes are sent.
   */
  async getFxRate({ body }) {
    const from = String(body?.from || '');
    const to = String(body?.to || '');
    if (!isCurrency(from) || !isCurrency(to)) return json({ error: 'Unknown currency' }, 400);
    if (from === to) return json({ rate: 1, date: null, source: 'same' });
    const cached = fxCache.get(`${from}${to}`);
    if (cached && Date.now() - cached.at < FX_TTL_MS) return json(cached.value);
    try {
      const res = await fetchWithTimeout(`https://api.frankfurter.app/latest?from=${from}&to=${to}`, {}, FX_TIMEOUT_MS);
      const data = await res.json();
      const rate = Number(data?.rates?.[to]);
      if (!res.ok || !Number.isFinite(rate) || rate <= 0) throw new Error(`status ${res.status}`);
      const value = { rate, date: data.date || null, source: 'ECB' };
      fxCache.set(`${from}${to}`, { at: Date.now(), value });
      return json(value);
    } catch (error) {
      console.error(JSON.stringify({ level: 'warn', fn: 'getFxRate', from, to, message: error?.message }));
      // Not every currency has an ECB rate (COP, ARS...). The form asks for one by hand.
      return json({ rate: null, error: 'No rate available right now. Enter the rate from your card or bank.' });
    }
  },

  /** Stops a repeating expense. What it already added stays. */
  async stopRecurring({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!RULE_ID_RE.test(String(body?.rule_id || ''))) return json({ error: 'Invalid rule_id' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const updated = await patchGroup(svc, group.id, (latest) => {
      const next = (latest.recurring || []).filter((r) => r.id !== body.rule_id);
      return next.length === (latest.recurring || []).length ? null : { recurring: next };
    });
    return json({ group: publicGroup(updated) });
  },

  /** Deletes the group and every entry in it. Cannot be undone. */
  async deleteGroup({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    await deleteGroupReceipts(env, group.id).catch(() => 0);
    await svc.entity('Group').remove(group.id);
    return json({ deleted: true });
  },
};
