/**
 * Weekly reminders for groups: who gets one, for how much, and when.
 *
 * Pure, so the Worker's cron and the tests run the same code, and built on the
 * same balances() and simplifyDebts() the Balances tab draws with — the amount
 * in an email cannot disagree with the amount on the screen it links to.
 *
 * ── What a reminder will not do ─────────────────────────────────────────────
 *
 * Ask for money that is already on its way. A payment someone reported from a
 * view link ("I paid Ana on Venmo") moves no balance until the bookkeeper
 * confirms it, so the ledger still says they owe. The reminder subtracts it
 * and says "$20 on its way" instead of nagging the one person who already paid.
 *
 * Arrive more than once in six days, whatever the schedule says. The cron runs
 * daily and matches the weekday, but a retried run, a changed weekday or a
 * clock edge must not turn into two emails in one week. last_sent_at decides.
 *
 * See docs/GROUP-REMINDERS.md.
 */
import { balances, pendingPayments, simplifyDebts } from './group-ledger.js';

/** Sunday = 0, as Date#getUTCDay counts. */
export const WEEKDAYS = /** @type {const} */ (['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

export const DEFAULT_POLICY = Object.freeze({ every: 'week', weekday: 1, min_cents: 500 });

/** The most a minimum may be set to: $1,000. Above that the setting is a typo. */
export const MAX_MIN_CENTS = 100_000;

/** The shortest gap between two reminders to one person in one group. */
export const MIN_GAP_MS = 6 * 24 * 60 * 60 * 1000;

/** An address never confirmed is forgotten after this long. */
export const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A policy as stored, or null for "off". Anything unrecognised is off: a
 * malformed setting must fail quiet, not email people on a guessed schedule.
 * @returns {{ every: 'week', weekday: number, min_cents: number } | null}
 */
export function sanitizePolicy(raw) {
  if (!raw || typeof raw !== 'object' || raw.every !== 'week') return null;
  const weekday = Number(raw.weekday);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return null;
  const min = raw.min_cents === undefined ? DEFAULT_POLICY.min_cents : Number(raw.min_cents);
  if (!Number.isInteger(min) || min < 0 || min > MAX_MIN_CENTS) return null;
  return { every: 'week', weekday, min_cents: min };
}

/**
 * What one member owes in a group right now, in the shape a reminder needs.
 *
 * @param {string} memberId
 * @param {Array<{ id: string, left?: boolean }>} members every member, left or not, in group order
 * @param {Array<object>} entries the group's live entries
 * @returns {{ owes: Array<{ to: string, cents: number }>, total: number, pending: number, due: number }}
 *   `total` what the ledger says they owe, `pending` what they have reported
 *   paying that is not confirmed yet, `due` the difference, never below zero.
 */
export function owedBy(memberId, members, entries) {
  const ids = (members || []).map((m) => m.id);
  const plan = simplifyDebts(balances(ids, entries), ids);
  const owes = plan.filter((s) => s.from === memberId).map((s) => ({ to: s.to, cents: s.cents }));
  const total = owes.reduce((sum, s) => sum + s.cents, 0);
  const pending = pendingPayments(entries)
    .filter((e) => Number(e.paid?.[memberId]) > 0)
    .reduce((sum, e) => sum + (Number(e.paid[memberId]) || 0), 0);
  return { owes, total, pending, due: Math.max(0, total - pending) };
}

/**
 * Whether a subscription gets a reminder today, and if not, why not. The
 * reason is logged per run, so "nobody got one" can be told apart from
 * "nobody owed anything".
 *
 * @param {{ sub: { member_id: string, confirmed_at?: string|null, last_sent_at?: string|null },
 *   policy: ReturnType<typeof sanitizePolicy>, members: Array<{ id: string, left?: boolean }>,
 *   entries: Array<object>, now: Date }} input
 * @returns {{ send: true, owed: ReturnType<typeof owedBy> } | { send: false, reason: string }}
 */
export function reminderDecision({ sub, policy, members, entries, now }) {
  if (!policy) return { send: false, reason: 'off' };
  if (now.getUTCDay() !== policy.weekday) return { send: false, reason: 'not_today' };
  if (!sub?.confirmed_at) return { send: false, reason: 'unconfirmed' };
  const member = (members || []).find((m) => m.id === sub.member_id);
  if (!member || member.left) return { send: false, reason: 'not_a_member' };
  const last = sub.last_sent_at ? Date.parse(sub.last_sent_at) : NaN;
  if (Number.isFinite(last) && now.getTime() - last < MIN_GAP_MS) return { send: false, reason: 'sent_recently' };
  const owed = owedBy(sub.member_id, members, entries);
  // Zero is never "at least the minimum": a $0 minimum still means "if you owe anything".
  if (owed.due <= 0 || owed.due < policy.min_cents) return { send: false, reason: 'below_minimum' };
  return { send: true, owed };
}

/** "k•••@gmail.com": enough for someone to recognise their own address, not enough to harvest one. */
export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '';
  return `${local[0]}•••@${domain}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A trimmed, lower-cased address, or null. */
export function cleanEmail(raw) {
  const e = String(raw ?? '').trim().toLowerCase();
  return e.length >= 3 && e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}
