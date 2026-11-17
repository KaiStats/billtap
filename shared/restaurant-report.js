/**
 * The restaurant report: what changed, not just what happened.
 *
 * The dashboard already showed totals (tables saved, the worst shift, time to
 * pick up). It computed them in the owner's browser from every rating the
 * restaurant had ever received, up to 20,000 rows of guest data downloaded on
 * each visit, and it never said whether anything was getting better.
 *
 * This compares the last `days` against the `days` before, and is computed on
 * the server (getRestaurantReport in worker/routes/fn/restaurants.js) from that
 * window only. It returns counts and rates, never a guest's row.
 *
 * Built from the same helpers the dashboard uses (shared/guest-recovery.js),
 * so a shift or an outcome means the same thing in both places.
 */
import { ISSUES, issueLabel, periodKey, servicePeriod, summarizeRecovery } from './guest-recovery.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIODS = ['breakfast', 'lunch', 'dinner', 'late night'];

/** A real IANA zone, or the default. A bad string must not break the report. */
export function safeTimeZone(value, fallback = 'America/Los_Angeles') {
  if (typeof value !== 'string' || !value || value.length > 64) return fallback;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return fallback;
  }
}

const round1 = (n) => Math.round(n * 10) / 10;
const rate = (part, whole) => (whole ? part / whole : null);

/** Change between two numbers, or null when either side is missing. */
function delta(now, before) {
  if (now === null || now === undefined || before === null || before === undefined) return null;
  return round1(now - before);
}

function hourIn(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(ms));
  return Number(parts.find((p) => p.type === 'hour')?.value);
}

function windowStats(ratings, threshold, timeZone) {
  const n = ratings.length;
  const low = ratings.filter((r) => (Number(r.stars) || 0) <= threshold);
  const avg = n ? ratings.reduce((s, r) => s + (Number(r.stars) || 0), 0) / n : null;
  const recovery = summarizeRecovery(low);

  // Low ratings by service period, against all ratings in that period, so a
  // busy dinner is not blamed just for being busy.
  const byPeriod = Object.fromEntries(PERIODS.map((p) => [p, { ratings: 0, low: 0 }]));
  for (const r of ratings) {
    const at = Number(r.created_at);
    if (!Number.isFinite(at) || at <= 0) continue;
    let hour;
    try { hour = hourIn(at, timeZone); } catch { hour = hourIn(at, 'UTC'); }
    if (!Number.isFinite(hour)) continue;
    const p = servicePeriod(hour);
    byPeriod[p].ratings += 1;
    if ((Number(r.stars) || 0) <= threshold) byPeriod[p].low += 1;
  }

  // The worst named slot ("Friday dinner"), as the dashboard already shows it.
  const slots = new Map();
  for (const r of low) {
    const key = periodKey(r.created_at, timeZone);
    if (key) slots.set(key, (slots.get(key) || 0) + 1);
  }

  const issues = new Map(recovery.topIssues.map((i) => [i.id, i.count]));
  const picked = low.filter((r) => Number(r.recovery_claimed_at) > 0 && Number(r.created_at) > 0);
  const within10 = picked.filter((r) => Number(r.recovery_claimed_at) - Number(r.created_at) <= 10 * 60 * 1000).length;

  return {
    ratings: n,
    average: avg === null ? null : Math.round(avg * 100) / 100,
    low: low.length,
    lowRate: rate(low.length, n),
    byPeriod,
    slots,
    issues,
    pickupMinutes: recovery.pickupMinutes,
    pickedUpRate: rate(recovery.pickedUp, low.length),
    within10Rate: rate(within10, low.length),
    recovered: recovery.recovered,
    resolved: recovery.resolved,
    untouched: recovery.untouched,
    recoveryRate: recovery.recoveryRate,
  };
}

/**
 * @param {Array<{ stars?: number, created_at?: number, issue?: string, recovery_status?: string, recovery_claimed_at?: number }>} ratings
 *   Ratings from at least the last 2 × days. Older rows are ignored.
 * @param {{ now?: number, days?: number, threshold?: number, timeZone?: string }} [options]
 */
export function buildRestaurantReport(ratings, { now = Date.now(), days = 30, threshold = 3, timeZone } = {}) {
  const tz = safeTimeZone(timeZone);
  const span = days * DAY_MS;
  const rows = Array.isArray(ratings) ? ratings : [];
  const current = rows.filter((r) => Number(r.created_at) > now - span && Number(r.created_at) <= now);
  const previous = rows.filter((r) => Number(r.created_at) > now - 2 * span && Number(r.created_at) <= now - span);

  const a = windowStats(current, threshold, tz);
  const b = windowStats(previous, threshold, tz);

  const order = ISSUES.map((i) => i.id);
  const issueIds = [...new Set([...a.issues.keys(), ...b.issues.keys()])];
  const complaints = issueIds
    .map((id) => {
      const nowCount = a.issues.get(id) || 0;
      const before = b.issues.get(id) || 0;
      return {
        id,
        label: issueLabel(id),
        count: nowCount,
        previous: before,
        change: nowCount - before,
        // Raised at least twice in this window and also in the one before: a
        // pattern, not a bad night.
        recurring: nowCount >= 2 && before >= 1,
      };
    })
    .filter((c) => c.count > 0 || c.previous > 0)
    .sort((x, y) => y.count - x.count || y.previous - x.previous || order.indexOf(x.id) - order.indexOf(y.id));

  const shifts = PERIODS.map((p) => ({
    period: p,
    ratings: a.byPeriod[p].ratings,
    low: a.byPeriod[p].low,
    lowRate: rate(a.byPeriod[p].low, a.byPeriod[p].ratings),
    previousLow: b.byPeriod[p].low,
  })).filter((s) => s.ratings > 0 || s.previousLow > 0);

  let worstSlot = null;
  for (const [label, count] of a.slots) {
    if (count >= 2 && (!worstSlot || count > worstSlot.count)) worstSlot = { label, count };
  }

  return {
    window: { days, from: now - span, to: now, timeZone: tz, threshold },
    hasPrevious: previous.length > 0,
    volume: {
      ratings: a.ratings,
      previousRatings: b.ratings,
      average: a.average,
      averageChange: delta(a.average, b.average),
      low: a.low,
      previousLow: b.low,
      lowRate: a.lowRate,
      previousLowRate: b.lowRate,
    },
    complaints,
    shifts,
    worstSlot,
    response: {
      pickupMinutes: a.pickupMinutes,
      previousPickupMinutes: b.pickupMinutes,
      pickupChange: delta(a.pickupMinutes, b.pickupMinutes),
      pickedUpRate: a.pickedUpRate,
      within10Rate: a.within10Rate,
      untouched: a.untouched,
    },
    outcomes: {
      recovered: a.recovered,
      resolved: a.resolved,
      recoveryRate: a.recoveryRate,
      previousRecoveryRate: b.recoveryRate,
    },
  };
}
