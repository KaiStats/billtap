/**
 * Guest recovery: what went wrong, and what happened next.
 *
 * One list each, read by the guest's "What went wrong?" screen, the server
 * that stores the answer, the operator dashboard, and the monthly report — so
 * a category the guest can pick is always one the report knows how to count.
 * The database enforces the same values (migration 0027).
 */

/** What the guest says went wrong. Order is the order the guest sees them. */
export const ISSUES = [
  { id: 'slow_service', label: 'Slow service' },
  { id: 'food_quality', label: 'Food quality or temperature' },
  { id: 'order_wrong', label: 'Order wrong or missing' },
  { id: 'staff', label: 'Staff interaction' },
  { id: 'cleanliness', label: 'Cleanliness' },
  { id: 'billing', label: 'Bill or payment' },
  { id: 'other', label: 'Something else' },
];

/**
 * What the manager reports after the alert.
 *
 * 'handling' is the "I'm on it" tap — claimed, not finished. Everything else is
 * an outcome. A rating with no status was never picked up.
 */
export const OUTCOMES = [
  { id: 'recovered', label: 'Recovered' },
  { id: 'partial', label: 'Partly recovered' },
  { id: 'not_recovered', label: 'Not recovered' },
  { id: 'guest_left', label: 'Guest had left' },
  { id: 'follow_up', label: 'Follow-up needed' },
];

export const RECOVERY_STATUSES = ['handling', ...OUTCOMES.map((o) => o.id)];

const ISSUE_IDS = new Set(ISSUES.map((i) => i.id));
const STATUS_IDS = new Set(RECOVERY_STATUSES);

export const isIssue = (v) => typeof v === 'string' && ISSUE_IDS.has(v);
export const isRecoveryStatus = (v) => typeof v === 'string' && STATUS_IDS.has(v);

/** A manager's note on a low rating (migration 0042 checks the same 1–1000). */
export const NOTE_MAX = 1000;
/** Notes one rating can hold; a guest is a conversation, not a log file. */
export const NOTES_PER_RATING = 50;

/**
 * The note as it will be stored, or null when there is nothing to store.
 * Control characters other than line breaks and tabs are dropped, and the
 * whole thing is trimmed. Over NOTE_MAX is the caller's error to report, so
 * this does not cut it short: a silently shortened note says less than the
 * manager wrote.
 * @param {unknown} v
 */
export function cleanNote(v) {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return text ? text : null;
}
export const issueLabel = (id) => ISSUES.find((i) => i.id === id)?.label || 'Not given';
export const outcomeLabel = (id) =>
  id === 'handling' ? 'Being handled' : OUTCOMES.find((o) => o.id === id)?.label || 'Not picked up';

/**
 * Median minutes from a low rating to the manager's first "I'm handling it"
 * tap, rounded to whole minutes. Null when nothing was picked up — a median of
 * nothing is not zero minutes.
 */
export function pickupMinutes(lowRatings) {
  const gaps = lowRatings
    .filter((r) => Number(r.recovery_claimed_at) > 0 && Number(r.created_at) > 0)
    .map((r) => Number(r.recovery_claimed_at) - Number(r.created_at))
    .filter((g) => g >= 0)
    .sort((a, b) => a - b);
  if (!gaps.length) return null;
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return Math.round(median / 60000);
}

/**
 * The recovery numbers for a set of low ratings.
 *
 * `recoveryRate` is recovered (fully) over low ratings that reached an
 * outcome, null when none did — "0%" would claim every guest was lost when the
 * truth is nobody recorded anything. `topIssues` is sorted by count, then by
 * the order of ISSUES so ties read the same way every month.
 */
export function summarizeRecovery(lowRatings) {
  const outcomeIds = new Set(OUTCOMES.map((o) => o.id));
  let recovered = 0, partial = 0, notRecovered = 0, guestLeft = 0, followUp = 0, handling = 0, untouched = 0;
  const issueCounts = new Map();
  for (const r of lowRatings) {
    switch (r.recovery_status) {
      case 'recovered': recovered++; break;
      case 'partial': partial++; break;
      case 'not_recovered': notRecovered++; break;
      case 'guest_left': guestLeft++; break;
      case 'follow_up': followUp++; break;
      case 'handling': handling++; break;
      default: untouched++;
    }
    if (isIssue(r.issue)) issueCounts.set(r.issue, (issueCounts.get(r.issue) || 0) + 1);
  }
  const resolved = lowRatings.filter((r) => outcomeIds.has(r.recovery_status)).length;
  const order = ISSUES.map((i) => i.id);
  const topIssues = [...issueCounts.entries()]
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([id, count]) => ({ id, label: issueLabel(id), count }));
  return {
    low: lowRatings.length,
    recovered, partial, notRecovered, guestLeft, followUp, handling, untouched,
    resolved,
    // Tables saved: low ratings the manager recorded as fully recovered.
    tablesSaved: recovered,
    pickedUp: lowRatings.filter((r) => Number(r.recovery_claimed_at) > 0).length,
    pickupMinutes: pickupMinutes(lowRatings),
    recoveryRate: resolved ? recovered / resolved : null,
    topIssues,
  };
}

// ── When it goes wrong ──────────────────────────────────────────────────────

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The service period a local hour falls in. Coarse on purpose: a GM staffs
 * shifts, not hours, and "Friday dinner" is a sentence they can act on.
 */
export function servicePeriod(hour) {
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 22) return 'dinner';
  return 'late night';
}

/** Day of week and hour of an epoch-ms time in an IANA time zone. */
function localParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'long', hour: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const day = parts.find((p) => p.type === 'weekday')?.value;
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  return { day, hour };
}

/**
 * The day-and-shift with the most low ratings, e.g. { label: 'Friday dinner',
 * count: 4 }, or null with fewer than two — one bad night is not a pattern,
 * and naming it as one would send a GM chasing noise.
 */
/** "Friday dinner" for an epoch-ms time in the restaurant's zone, or null. */
export function periodKey(ms, timeZone = 'America/Los_Angeles') {
  const t = Number(ms);
  if (!Number.isFinite(t) || t <= 0) return null;
  let p;
  try { p = localParts(t, timeZone); } catch { p = localParts(t, 'UTC'); }
  if (!DAYS.includes(p.day) || !Number.isFinite(p.hour)) return null;
  return `${p.day} ${servicePeriod(p.hour)}`;
}

/**
 * The day-and-shift with the most low ratings, e.g. { label: 'Friday dinner',
 * count: 4 }, or null with fewer than two — one bad night is not a pattern,
 * and naming it as one would send a GM chasing noise.
 */
export function worstPeriod(lowRatings, timeZone = 'America/Los_Angeles') {
  const counts = new Map();
  for (const r of lowRatings) {
    const key = periodKey(r.created_at, timeZone);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = null;
  for (const [label, count] of counts) {
    if (count >= 2 && (!best || count > best.count)) best = { label, count };
  }
  return best;
}

/**
 * The most common problem on each shift, for shifts with at least two low
 * ratings and at least two naming the same problem. Sorted by count, at most
 * three — the GM's "fix this first" list, not a full breakdown.
 */
export function topIssueByPeriod(lowRatings, timeZone = 'America/Los_Angeles') {
  const totals = new Map();
  const byIssue = new Map();
  for (const r of lowRatings) {
    const key = periodKey(r.created_at, timeZone);
    if (!key) continue;
    totals.set(key, (totals.get(key) || 0) + 1);
    if (!isIssue(r.issue)) continue;
    const m = byIssue.get(key) || new Map();
    m.set(r.issue, (m.get(r.issue) || 0) + 1);
    byIssue.set(key, m);
  }
  const order = ISSUES.map((i) => i.id);
  const out = [];
  for (const [label, m] of byIssue) {
    if ((totals.get(label) || 0) < 2) continue;
    const [issue, count] = [...m.entries()]
      .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))[0];
    if (count >= 2) out.push({ label, issue: issueLabel(issue), count });
  }
  return out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 3);
}

// ── Did they come back? ─────────────────────────────────────────────────────

/**
 * Return visits, measured rather than assumed.
 *
 * BillTap can only see a guest twice when they leave the same email twice, so
 * these count what is provable and nothing more:
 *
 *   returning      guests on the list with more than one recorded visit
 *   unhappyReturned  unhappy guests (a low rating with an email) who rated
 *                  again on a later visit — the closest honest proxy for
 *                  "the recovery kept the customer"
 *   unhappyTracked how many unhappy guests left an email at all, so the
 *                  number above is never read without its denominator
 */
/** @param {(r: any) => boolean} [inScope] which unhappy ratings to count */
export function returnVisits(ratings, contacts, threshold = 3, inScope = (_r) => true) {
  const byEmail = new Map();
  for (const r of ratings) {
    const email = typeof r.guest_email === 'string' ? r.guest_email.trim().toLowerCase() : '';
    if (!email) continue;
    if (!byEmail.has(email)) byEmail.set(email, []);
    byEmail.get(email).push(Number(r.created_at) || 0);
  }
  let unhappyTracked = 0;
  let unhappyReturned = 0;
  const seen = new Set();
  for (const r of ratings) {
    const email = typeof r.guest_email === 'string' ? r.guest_email.trim().toLowerCase() : '';
    if (!email || Number(r.stars) > threshold || !inScope(r) || seen.has(email)) continue;
    seen.add(email);
    unhappyTracked++;
    const at = Number(r.created_at) || 0;
    if (byEmail.get(email).some((t) => t > at)) unhappyReturned++;
  }
  const returning = contacts.filter((c) => Number(c.visits) > 1).length;
  return { returning, unhappyTracked, unhappyReturned };
}
