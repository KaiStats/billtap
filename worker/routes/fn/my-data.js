/**
 * exportMyData — "Download my data" (world-class spec, privacy: GDPR/CCPA
 * export alongside the account deletion in routes/delete-account.js).
 *
 * One JSON file with everything this account is tied to, read by the same
 * links deletion follows so the two can never disagree about what "your data"
 * is:
 *
 *   account          the sign-in itself: id, email, when it was made
 *   profile          profiles row (plan, billing ids)
 *   restaurants      restaurants you own (owner_id)
 *   splits_hosted    splits you started (sessions.created_by_id)
 *   splits_saved     splits kept on your account (split_saves)
 *   groups           groups you created or saved, each with every entry
 *   audit            what the audit log records you doing (actor_user_id)
 *
 * Signed in only. Read-only: nothing is written, nothing is sent anywhere but
 * back to the person who asked. Secrets never leave: any field whose name says
 * hash, secret, key or token (an edit key's hash, a host key's hash) is
 * removed, at any depth, before the file is built. A table this server does
 * not have comes back empty rather than failing the whole export.
 */
import { currentUser, serviceRole, backendName } from '../../lib/data.js';
import { json } from '../../lib/email.js';

/** Field names that are never exported, at any depth. */
const SECRET = /(hash|secret|token|(^|_)key$)/i;
/** Enough for any real account; a cap so one request cannot read forever. */
const LIMIT = { groups: 200, entries: 5000, rows: 1000 };

/** A copy with every secret-named field removed, however deep. */
export function withoutSecrets(value) {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET.test(k)) continue;
    out[k] = withoutSecrets(v);
  }
  return out;
}

const safely = (promise) => promise.catch(() => []);

export const MY_DATA_HANDLERS = {
  async exportMyData({ env, request }) {
    if (backendName(env) !== 'supabase') return json({ error: 'Not available on this server.' }, 503);
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ error: 'Sign in first.', code: 'unauthorized' }, 401);
    const svc = serviceRole(env);
    const id = user.id;

    const [profile, restaurants, splitsHosted, splitsSaved, created, saves, audit] = await Promise.all([
      safely(svc.entity('Profile').filter({ id })),
      safely(svc.entity('Restaurant').filter({ owner_id: id }, { limit: LIMIT.rows })),
      safely(svc.entity('Session').filter({ created_by_id: id }, { limit: LIMIT.rows })),
      safely(svc.entity('SplitSave').filter({ user_id: id }, { limit: LIMIT.rows })),
      safely(svc.entity('Group').filter({ created_by_id: id }, { limit: LIMIT.groups })),
      safely(svc.entity('GroupSave').filter({ user_id: id }, { limit: LIMIT.groups })),
      safely(svc.entity('AuditLog').filter({ actor_user_id: id }, { limit: LIMIT.rows })),
    ]);

    // Groups: the ones you made, then the ones you saved, each once.
    const byId = new Map(created.map((g) => [g.id, { group: g, role: 'creator' }]));
    for (const s of saves) {
      if (byId.has(s.group_id) || byId.size >= LIMIT.groups) continue;
      const rows = await safely(svc.entity('Group').filter({ id: s.group_id }));
      if (rows[0]) byId.set(s.group_id, { group: rows[0], role: 'saved' });
    }
    const me = Object.fromEntries(saves.map((s) => [s.group_id, s.member_id || null]));
    const groups = [];
    for (const { group, role } of byId.values()) {
      const entries = await safely(svc.entity('GroupEntry').filter({ group_id: group.id }, { order: 'occurred_on', limit: LIMIT.entries }));
      groups.push({ ...group, role, me: me[group.id] || null, entries });
    }

    const file = withoutSecrets({
      exported_at: new Date().toISOString(),
      format: 'billtap-data-export/1',
      account: { id, email: user.email || null, created_at: user.created_at || null },
      profile: profile[0] || null,
      restaurants,
      splits_hosted: splitsHosted,
      splits_saved: splitsSaved,
      groups,
      audit,
    });
    return json(file);
  },
};
