/**
 * Where you stand: what you owe and are owed, across every group you are in.
 *
 * One function for every screen that shows these numbers (Home, the settlement
 * center, People), so two screens can never disagree. Each group is worked out
 * with the same ledger code the group screen uses (balances → simplifyDebts),
 * and totals are kept per currency: a trip in euros and a flat in dollars are
 * two numbers, never one converted guess.
 *
 * Pure: no network, no storage. The caller loads the groups.
 */
import { balances, pendingPayments, simplifyDebts } from './group-ledger.js';

/**
 * One group, from the point of view of member `me`.
 *
 * @param {object} p
 * @param {{ id: string, name?: string, currency?: string, members: { id: string, name: string }[] }} p.group
 * @param {object[]} p.entries
 * @param {string|null} p.me        the member id that is you, or null if unknown
 * @param {boolean} [p.canEdit]     only a bookkeeper is asked to confirm payments
 */
export function groupStanding({ group, entries, me, canEdit = false }) {
  const currency = group.currency || 'USD';
  const base = { group: { id: group.id, name: group.name || 'Group' }, currency };
  if (!me || !group.members.some((m) => m.id === me)) return { ...base, unknownMe: true, owe: [], owed: [], toConfirm: 0 };
  const ids = group.members.map((m) => m.id);
  const plan = simplifyDebts(balances(ids, entries), ids);
  const nameOf = (id) => group.members.find((m) => m.id === id)?.name || 'Someone';
  return {
    ...base,
    unknownMe: false,
    owe: plan.filter((p) => p.from === me).map((p) => ({ to: p.to, name: nameOf(p.to), cents: p.cents })),
    owed: plan.filter((p) => p.to === me).map((p) => ({ from: p.from, name: nameOf(p.from), cents: p.cents })),
    toConfirm: canEdit ? pendingPayments(entries).length : 0,
  };
}

/**
 * Sums standings into `{ [currency]: { owe, owed } }`, in cents. Unknown-me groups are skipped.
 * @returns {Record<string, { owe: number, owed: number }>}
 */
export function totalsByCurrency(standings) {
  /** @type {Record<string, { owe: number, owed: number }>} */
  const totals = {};
  for (const s of standings) {
    if (!s || s.unknownMe) continue;
    totals[s.currency] ??= { owe: 0, owed: 0 };
    totals[s.currency].owe += s.owe.reduce((n, p) => n + p.cents, 0);
    totals[s.currency].owed += s.owed.reduce((n, p) => n + p.cents, 0);
  }
  return totals;
}

/**
 * Net position per currency, in cents: what comes back to you minus what you
 * owe. Positive means you are owed overall. Takes totalsByCurrency's output, so
 * the hero number on Home is the same two totals shown beneath it.
 *
 * @param {Record<string, { owe: number, owed: number }>} totals
 * @returns {Record<string, number>}
 */
export function netByCurrency(totals) {
  return Object.fromEntries(Object.entries(totals || {}).map(([currency, t]) => [currency, (t.owed || 0) - (t.owe || 0)]));
}

/**
 * What is still to be paid inside one group, in cents: the sum of the fewest
 * payments that would settle everyone (the same plan the Balances tab shows).
 * Zero when everyone is square.
 */
export function groupOutstanding(group, entries) {
  const ids = (group?.members || []).map((m) => m.id);
  return simplifyDebts(balances(ids, entries || []), ids).reduce((n, p) => n + p.cents, 0);
}

/** Every "you owe X" / "X owes you" line, largest first. */
export function standingLines(standings) {
  return standings.filter((s) => s && !s.unknownMe).flatMap((s) => [
    ...s.owe.map((p) => ({ key: `${s.group.id}-o-${p.to}`, dir: 'owe', name: p.name, member: p.to, cents: p.cents, currency: s.currency, group: s.group })),
    ...s.owed.map((p) => ({ key: `${s.group.id}-d-${p.from}`, dir: 'owed', name: p.name, member: p.from, cents: p.cents, currency: s.currency, group: s.group })),
  ]).sort((a, b) => b.cents - a.cents || a.key.localeCompare(b.key));
}

/**
 * The newest entries across groups, for one activity list.
 *
 * @param {{ group: { id: string, name?: string, currency?: string, members: { id: string, name: string }[] }, entries: object[] }[]} loaded
 * @param {number} [limit]
 */
export function recentActivity(loaded, limit = 10) {
  const items = [];
  for (const { group, entries } of loaded) {
    const nameOf = (id) => group.members.find((m) => m.id === id)?.name || 'Someone';
    for (const e of entries || []) {
      if (!e || e.deleted_at) continue;
      const payers = Object.keys(e.paid || {});
      const payee = Object.keys(e.owed || {})[0] || null;
      items.push({
        key: `${group.id}:${e.id}`,
        groupId: group.id,
        groupName: group.name || 'Group',
        type: e.type,
        status: e.status || null,
        description: e.description,
        cents: e.amount_cents,
        currency: group.currency || 'USD',
        who: payers.length ? payers.map(nameOf).join(' & ') : null,
        to: e.type === 'payment' && payee ? nameOf(payee) : null,
        at: e.created_date || e.occurred_on || '',
      });
    }
  }
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

/**
 * What one entry did to member `me`'s position, for an activity row.
 *
 *   lent      an expense you paid more of than your share: others owe you `cents`
 *   borrowed  an expense someone else covered: you owe `cents` more
 *   paid      a payment you sent
 *   received  a payment sent to you
 *   pending   a payment reported but not confirmed, so it moves nothing yet
 *   none      you are not in it, or it nets to zero
 *
 * The same arithmetic as balances() (paid minus owed), for one entry, so the
 * row and the balance can never disagree.
 *
 * @param {{ type?: string, status?: string|null, deleted_at?: string|null, paid?: Record<string, number>, owed?: Record<string, number> }} e
 * @param {string|null} me
 * @returns {{ kind: 'lent'|'borrowed'|'paid'|'received'|'pending'|'none', cents: number }}
 */
export function entryEffect(e, me) {
  if (!e || !me || e.deleted_at) return { kind: 'none', cents: 0 };
  const paid = Number(e.paid?.[me]) || 0;
  const owed = Number(e.owed?.[me]) || 0;
  if (e.type === 'payment') {
    if (!paid && !owed) return { kind: 'none', cents: 0 };
    if (e.status === 'reported') return { kind: 'pending', cents: paid || owed };
    return paid ? { kind: 'paid', cents: paid } : { kind: 'received', cents: owed };
  }
  const net = paid - owed;
  if (net > 0) return { kind: 'lent', cents: net };
  if (net < 0) return { kind: 'borrowed', cents: -net };
  return { kind: 'none', cents: 0 };
}
