/**
 * Bill history kept in an account, for the guests who choose it.
 *
 * Splitting a bill never needs an account, and the history of the splits a
 * phone took part in is kept on the phone (src/lib/splitHistory.js). This is
 * the optional step past that: a signed-in person saves those splits so they
 * survive a new phone. See supabase/migrations/0036_split_saves.sql.
 *
 * ── Nothing is taken on the client's word ───────────────────────────────────
 *
 * The client names a split and offers the key that proves its part in it: the
 * host key, or the diner's participant id and key. The Worker checks that proof
 * exactly as the split screens do (isHost, isParticipant) and takes the
 * snapshot from the split itself. A split the caller cannot prove a part in is
 * skipped, so nobody can save, or read, someone else's bill into an account.
 */
import { currentUser, serviceRole, backendName } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { isHost, isParticipant } from './session-model.js';
import { PARTICIPANT_RE } from './shared.js';

/** How many splits one call may save: a phone keeps at most 50. */
const MAX_BATCH = 50;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

const round = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);

/** The caller's own view of one split, or null when they cannot prove a part in it. */
async function snapshotFor(env, request, svc, claim) {
  const sessionId = claim?.session_id;
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) return null;
  const rows = await svc.entity('Session').filter({ id: sessionId });
  const session = rows[0];
  if (!session) return null;

  const people = Array.isArray(session.participants) ? session.participants : [];
  const base = {
    session_id: session.id,
    title: String(session.title || 'Split').slice(0, 120),
    total: round(session.total_amount),
    people: people.length,
    status: session.status || null,
    split_date: session.created_date || null,
  };

  if (await isHost(env, request, session, claim.host_key)) return { ...base, role: 'host', my_share: null };

  const pid = claim.participant_id;
  if (typeof pid === 'string' && PARTICIPANT_RE.test(pid)) {
    const me = people.find((p) => p.participant_id === pid);
    // A diner row with no key yet predates participant keys and is allowed
    // through by isParticipant; for a history save that is too loose, so a key
    // is required here.
    if (me && me.participant_key_hash && await isParticipant(me, claim.participant_key)) {
      return { ...base, role: 'guest', my_share: round(me.amount_owed) };
    }
  }
  return null;
}

export const HISTORY_HANDLERS = {
  /** Save (or refresh) splits into the signed-in person's history. */
  async saveMySplits({ env, request, body }) {
    if (backendName(env) !== 'supabase') return json({ error: 'Not available on this server.' }, 503);
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ error: 'Sign in to keep your history.', code: 'unauthorized' }, 401);
    const claims = (Array.isArray(body?.splits) ? body.splits : []).slice(0, MAX_BATCH);
    const svc = serviceRole(env);
    let saved = 0;
    let skipped = 0;
    for (const claim of claims) {
      const snap = await snapshotFor(env, request, svc, claim).catch(() => null);
      if (!snap) { skipped += 1; continue; }
      const id = `${user.id}:${snap.session_id}`;
      const existing = await svc.entity('SplitSave').filter({ id }, { select: 'id' });
      if (existing[0]) {
        await svc.entity('SplitSave').update(id, { ...snap, updated_date: new Date().toISOString() });
      } else {
        await svc.entity('SplitSave').create({ id, user_id: user.id, ...snap });
      }
      saved += 1;
    }
    return json({ saved, skipped });
  },

  /** The signed-in person's saved history, newest first. */
  async listMySplits({ env, request }) {
    if (backendName(env) !== 'supabase') return json({ splits: [] });
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ splits: [] });
    const rows = await serviceRole(env).entity('SplitSave').filter(
      { user_id: user.id },
      { select: 'session_id,role,title,total,my_share,people,status,split_date', order: '-split_date', limit: 500 },
    );
    return json({ splits: rows });
  },

  /** Removes one split, or with `all: true` the whole history, from the account. */
  async forgetMySplits({ env, request, body }) {
    if (backendName(env) !== 'supabase') return json({ removed: 0 });
    const user = await currentUser(env, request).catch(() => null);
    if (!user?.id) return json({ error: 'Sign in first.', code: 'unauthorized' }, 401);
    const svc = serviceRole(env);
    const ids = body?.all
      ? (await svc.entity('SplitSave').filter({ user_id: user.id }, { select: 'id', limit: 1000 })).map((r) => r.id)
      : (typeof body?.session_id === 'string' && SESSION_ID_RE.test(body.session_id) ? [`${user.id}:${body.session_id}`] : []);
    let removed = 0;
    for (const id of ids) removed += await svc.entity('SplitSave').remove(id);
    return json({ removed });
  },
};
