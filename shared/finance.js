/**
 * Financial Intelligence: the arithmetic, shared by the Worker and the
 * dashboard so both show the same number.
 *
 * ── The rule this module exists to keep ─────────────────────────────────────
 *
 * Every number an owner sees is computed here, from rows they confirmed. The
 * model reads documents and writes sentences; it never does the sums. A
 * combined insight is a sentence about a fact from `combinedFacts`, and the
 * fact carries its own value, so a wrong sentence can be checked against it.
 *
 * What BillTap does NOT know, and so nothing here claims: what an individual
 * table spent (BillTap never handles the money, and a rating-only scan has no
 * bill at all), or labor by day of week (snapshots are monthly). Insights
 * like "tables that triggered alerts spent 18% less" need data this product
 * does not collect, and are not computed.
 */
import { summarizeRecovery } from './guest-recovery.js';

export const MODULES = ['guest_recovery', 'finance'];
export const hasModule = (restaurant, id) =>
  Array.isArray(restaurant?.modules) ? restaurant.modules.includes(id) : id === 'guest_recovery';

/**
 * The three subscriptions a restaurant can buy, and the modules each unlocks.
 * `env` names the Worker binding holding that Stripe price id; the $149 plan
 * keeps the binding it always had. Prices here are for display only — Stripe
 * charges what the price object says.
 */
export const TIERS = [
  { id: 'guest_recovery', label: 'Guest Recovery', price: 149, env: 'STRIPE_PRICE_ID', modules: ['guest_recovery'] },
  { id: 'finance', label: 'Financial Intelligence', price: 249, env: 'STRIPE_FINANCE_PRICE_ID', modules: ['finance'] },
  { id: 'platform', label: 'Full platform', price: 349, env: 'STRIPE_PLATFORM_PRICE_ID', modules: ['guest_recovery', 'finance'] },
];
export const tierById = (id) => TIERS.find((t) => t.id === id) || null;
/**
 * The tier a restaurant's switched-on modules add up to: Guest Recovery $149,
 * Financial Intelligence $249, both together the Full platform at $349. A row
 * with no modules is Guest Recovery, the same default hasModule uses.
 */
export const tierForModules = (modules) => {
  const on = new Set(Array.isArray(modules) && modules.length ? modules : ['guest_recovery']);
  return TIERS.find((t) => t.modules.length === on.size && t.modules.every((m) => on.has(m))) || TIERS[0];
};

export const UPLOAD_KINDS = [
  { id: 'pnl', label: 'Profit & loss statement' },
  { id: 'payroll', label: 'Payroll report' },
  { id: 'bank', label: 'Bank statement' },
  { id: 'sales', label: 'POS sales report' },
  { id: 'other', label: 'Something else' },
];
export const isUploadKind = (v) => UPLOAD_KINDS.some((k) => k.id === v);

/** Money fields on a monthly snapshot, in display order. */
export const MONEY_FIELDS = [
  { id: 'revenue', label: 'Revenue' },
  { id: 'food_cost', label: 'Food cost' },
  { id: 'beverage_cost', label: 'Beverage cost' },
  { id: 'labor_cost', label: 'Labor cost' },
  { id: 'occupancy_cost', label: 'Rent & occupancy' },
  { id: 'marketing_cost', label: 'Marketing' },
  { id: 'other_operating', label: 'Other operating costs' },
  { id: 'net_income', label: 'Net income' },
];

/** Accepted upload types: what Claude can read as a document or as text. */
export const UPLOAD_MEDIA_TYPES = ['application/pdf', 'text/csv', 'text/plain'];
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])(?:-01)?$/;

/** '2026-09' or '2026-09-01' → '2026-09-01'; anything else → null. */
export function normalizeMonth(value) {
  const m = typeof value === 'string' ? MONTH_RE.exec(value.trim()) : null;
  return m ? `${m[1]}-${m[2]}-01` : null;
}

function money(value, { allowNegative = false } = {}) {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n)) return { ok: false };
  if (!allowNegative && n < 0) return { ok: false };
  if (Math.abs(n) >= 1e12) return { ok: false };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

/**
 * An owner-confirmed snapshot, checked. Returns { ok, snapshot } or
 * { ok: false, errors: { field: message } }. Unknown fields are dropped.
 */
export function validateSnapshot(input) {
  const errors = {};
  const snapshot = {};
  const month = normalizeMonth(input?.month);
  if (!month) errors.month = 'Pick a month';
  else snapshot.month = month;

  for (const { id, label } of MONEY_FIELDS) {
    const r = money(input?.[id], { allowNegative: id === 'net_income' });
    if (!r.ok) errors[id] = `${label} must be a dollar amount${id === 'net_income' ? '' : ' of zero or more'}`;
    else snapshot[id] = r.value;
  }

  const coversRaw = input?.covers;
  if (coversRaw === null || coversRaw === undefined || coversRaw === '') snapshot.covers = null;
  else {
    const c = Number(coversRaw);
    if (!Number.isInteger(c) || c < 0) errors.covers = 'Covers must be a whole number';
    else snapshot.covers = c;
  }

  if (snapshot.revenue === null && !errors.revenue) errors.revenue = 'Revenue is needed for every ratio';

  const notes = typeof input?.notes === 'string' ? input.notes.trim().slice(0, 2000) : '';
  snapshot.notes = notes || null;

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, snapshot };
}

const ratio = (part, whole) =>
  part === null || part === undefined || !whole ? null : Number(part) / Number(whole);

/** The industry-standard ratios for one month. Null where an input is missing. */
export function kpis(s) {
  const revenue = s?.revenue == null ? null : Number(s.revenue);
  // Both or nothing: a missing beverage line is unknown, not zero, or prime
  // cost would read low. An owner with no bar enters 0.
  const cogs = s?.food_cost == null || s?.beverage_cost == null
    ? null
    : Number(s.food_cost) + Number(s.beverage_cost);
  const labor = s?.labor_cost == null ? null : Number(s.labor_cost);
  return {
    revenue,
    cogs_pct: ratio(cogs, revenue),
    labor_pct: ratio(labor, revenue),
    prime_cost_pct: cogs === null || labor === null ? null : ratio(cogs + labor, revenue),
    net_margin: ratio(s?.net_income, revenue),
    revenue_per_cover: s?.covers ? (revenue === null ? null : revenue / s.covers) : null,
  };
}

/** [start, end) of a month in epoch ms, in the restaurant's time zone. */
export function monthBounds(month, timeZone = 'America/Los_Angeles') {
  const [y, m] = month.split('-').map(Number);
  const offsetAt = (utcMs) => {
    // The zone's offset from UTC at this instant, in ms.
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
    );
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return asUtc - utcMs;
  };
  const localMidnight = (yy, mm) => {
    const guess = Date.UTC(yy, mm - 1, 1);
    return guess - offsetAt(guess);
  };
  return {
    start: localMidnight(y, m),
    end: m === 12 ? localMidnight(y + 1, 1) : localMidnight(y, m + 1),
  };
}

/** Guest-side numbers for one month, from the ratings the dashboard already loads. */
export function guestMonth(ratings, month, threshold = 3, timeZone) {
  const { start, end } = monthBounds(month, timeZone);
  const inMonth = (ratings || []).filter((r) => r.created_at >= start && r.created_at < end);
  const low = inMonth.filter((r) => r.stars <= threshold);
  const recovery = summarizeRecovery(low);
  return {
    ratings: inMonth.length,
    avg_stars: inMonth.length ? inMonth.reduce((a, r) => a + r.stars, 0) / inMonth.length : null,
    low_ratings: low.length,
    low_rate: inMonth.length ? low.length / inMonth.length : null,
    recovered: recovery.recovered,
    recovery_rate: recovery.recoveryRate,
    untouched_alerts: recovery.untouched,
    google_taps: inMonth.filter((r) => r.routed_to_google).length,
    top_issue: recovery.topIssues[0] || null,
  };
}

/**
 * The numbers an owner can set a target for. `max` means at or under the
 * target is on track (a cost); `min` means at or over is (margin). Targets are
 * the owner's own; BillTap never supplies a benchmark.
 */
export const TARGET_FIELDS = [
  { id: 'prime_cost_pct', label: 'Prime cost', direction: 'max' },
  { id: 'labor_pct', label: 'Labor', direction: 'max' },
  { id: 'cogs_pct', label: 'Food + beverage cost', direction: 'max' },
  { id: 'net_margin', label: 'Net margin', direction: 'min' },
];

/**
 * Owner input in percent (60, "30.5", "") to stored fractions. Blank clears a
 * target. Costs must be 0–100%; margin may be -100–100%.
 */
export function validateTargets(input) {
  const targets = {};
  const errors = {};
  for (const f of TARGET_FIELDS) {
    const raw = input?.[f.id];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const n = Number(String(raw).replace(/[%\s]/g, ''));
    const lo = f.direction === 'min' ? -100 : 0;
    if (!Number.isFinite(n) || n < lo || n > 100) {
      errors[f.id] = `${f.label} target must be between ${lo}% and 100%`;
      continue;
    }
    targets[f.id] = Math.round(n * 10) / 1000;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, targets };
}

/**
 * Each targeted number for one month: its value, the target, and whether it
 * is on track. Numbers with no target, or no value that month, are left out.
 */
export function targetStatus(k, targets) {
  const out = [];
  for (const f of TARGET_FIELDS) {
    const target = targets?.[f.id];
    const value = k?.[f.id];
    if (typeof target !== 'number' || value === null || value === undefined) continue;
    const gap = value - target;
    const onTrack = f.direction === 'max' ? gap <= 0 : gap >= 0;
    out.push({ id: f.id, label: f.label, direction: f.direction, value, target, gap, on_track: onTrack });
  }
  return out;
}

/** "YYYY-MM-01" shifted by whole months. */
export function shiftMonth(month, by) {
  const [y, m] = String(month).slice(0, 10).split('-').map(Number);
  const i = y * 12 + (m - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * The last `n` calendar months ending at the latest confirmed one, oldest
 * first. A month nobody confirmed is a gap (null figures), never interpolated.
 */
export function trend(snapshots, n = 6) {
  const byMonth = new Map((snapshots || []).map((s) => [String(s.month).slice(0, 10), s]));
  const latest = [...byMonth.keys()].sort().pop();
  if (!latest) return [];
  const rows = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const month = shiftMonth(latest, -i);
    const s = byMonth.get(month);
    rows.push({ month, confirmed: Boolean(s), ...(s ? kpis(s) : { revenue: null, cogs_pct: null, labor_pct: null, prime_cost_pct: null, net_margin: null, revenue_per_cover: null }) });
  }
  return rows;
}

const pct = (v) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const usd = (v) => (v === null ? 'n/a' : `$${Math.round(v).toLocaleString('en-US')}`);

/**
 * Every fact the combined insight may use, for the latest confirmed month and
 * the month before it. Each fact has a stable key, a label, a raw value and a
 * display string; the model is given exactly this list and must cite keys.
 */
export function combinedFacts({ snapshots, ratings, threshold = 3, timeZone, targets = null }) {
  const sorted = [...(snapshots || [])].sort((a, b) => (a.month < b.month ? 1 : -1));
  const [cur, prev] = sorted;
  if (!cur) return { month: null, facts: [] };

  const facts = [];
  const add = (key, label, value, display) => facts.push({ key, label, value, display });

  const k = kpis(cur);
  const g = guestMonth(ratings, cur.month, threshold, timeZone);
  add('revenue', 'Revenue this month', k.revenue, usd(k.revenue));
  add('cogs_pct', 'Food + beverage cost as % of revenue', k.cogs_pct, pct(k.cogs_pct));
  add('labor_pct', 'Labor as % of revenue', k.labor_pct, pct(k.labor_pct));
  add('prime_cost_pct', 'Prime cost (food + bev + labor) as % of revenue', k.prime_cost_pct, pct(k.prime_cost_pct));
  add('net_margin', 'Net margin', k.net_margin, pct(k.net_margin));
  if (k.revenue_per_cover !== null) add('revenue_per_cover', 'Revenue per cover', k.revenue_per_cover, usd(k.revenue_per_cover));
  add('guest_ratings', 'Guest ratings collected', g.ratings, String(g.ratings));
  add('avg_stars', 'Average guest rating', g.avg_stars, g.avg_stars === null ? 'n/a' : g.avg_stars.toFixed(2));
  add('low_ratings', `Ratings at or below ${threshold} stars`, g.low_ratings, String(g.low_ratings));
  add('low_rate', 'Share of ratings that were low', g.low_rate, pct(g.low_rate));
  add('recovery_rate', 'Recovery rate (recovered ÷ low ratings with an outcome)', g.recovery_rate, pct(g.recovery_rate));
  add('untouched_alerts', 'Low ratings nobody marked as handled', g.untouched_alerts, String(g.untouched_alerts));
  add('google_taps', 'Guests who tapped through to Google', g.google_taps, String(g.google_taps));
  if (g.top_issue) add('top_issue', 'Most common problem guests picked', g.top_issue.count, `${g.top_issue.label} (${g.top_issue.count})`);

  // The owner's own targets, only for numbers that have one.
  const ptsSigned = (d) => `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} pts`;
  for (const t of targetStatus(k, targets)) {
    add(`${t.id}_target`, `Owner's target for ${t.label.toLowerCase()}`, t.target, pct(t.target));
    add(`${t.id}_vs_target`, `${t.label} vs the owner's target (${t.on_track ? 'on track' : t.direction === 'max' ? 'over target' : 'under target'})`, t.gap, ptsSigned(t.gap));
  }

  // The same month a year earlier, when it was confirmed: seasonality makes
  // this the fairer comparison for revenue.
  const lastYear = (snapshots || []).find((s) => String(s.month).slice(0, 10) === shiftMonth(cur.month, -12));
  if (lastYear) {
    const ly = kpis(lastYear);
    if (k.revenue !== null && ly.revenue !== null) add('revenue_yoy_change', 'Revenue change vs the same month last year', k.revenue - ly.revenue, `${k.revenue - ly.revenue >= 0 ? '+' : '-'}${usd(Math.abs(k.revenue - ly.revenue))}`);
    if (k.prime_cost_pct !== null && ly.prime_cost_pct !== null) add('prime_cost_yoy_change', 'Prime cost % change vs the same month last year', k.prime_cost_pct - ly.prime_cost_pct, ptsSigned(k.prime_cost_pct - ly.prime_cost_pct));
    if (k.labor_pct !== null && ly.labor_pct !== null) add('labor_pct_yoy_change', 'Labor % change vs the same month last year', k.labor_pct - ly.labor_pct, ptsSigned(k.labor_pct - ly.labor_pct));
  }

  // Compared only against the month immediately before. With a gap (June and
  // September confirmed), "vs last month" would describe a three-month move.
  const [cy, cm] = cur.month.split('-').map(Number);
  const expectedPrev = cm === 1 ? `${cy - 1}-12-01` : `${cy}-${String(cm - 1).padStart(2, '0')}-01`;
  if (prev && String(prev.month).slice(0, 10) === expectedPrev) {
    const pk = kpis(prev);
    const pg = guestMonth(ratings, prev.month, threshold, timeZone);
    const delta = (key, label, a, b, fmt) => {
      if (a === null || b === null) return;
      add(key, label, a - b, fmt(a - b));
    };
    const pts = (d) => `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} pts`;
    delta('revenue_change', 'Revenue change vs last month', k.revenue, pk.revenue, (d) => `${d >= 0 ? '+' : '-'}${usd(Math.abs(d))}`);
    delta('labor_pct_change', 'Labor % change vs last month', k.labor_pct, pk.labor_pct, pts);
    delta('prime_cost_change', 'Prime cost % change vs last month', k.prime_cost_pct, pk.prime_cost_pct, pts);
    delta('low_rate_change', 'Low-rating share change vs last month', g.low_rate, pg.low_rate, pts);
    delta('recovery_rate_change', 'Recovery rate change vs last month', g.recovery_rate, pg.recovery_rate, pts);
  }

  return { month: cur.month, previous_month: prev && String(prev.month).slice(0, 10) === expectedPrev ? prev.month : null, facts };
}

/**
 * Whether stored insights still describe the confirmed figures: false once the
 * month they cover, or the month before it, was confirmed again after they
 * were written.
 */
export function insightIsCurrent(insight, snapshots, targets) {
  if (!insight) return false;
  const month = String(insight.month).slice(0, 10);
  // The months its facts were drawn from: this one, the one before, and the
  // same month last year.
  const sources = new Set([month, shiftMonth(month, -1), shiftMonth(month, -12)]);
  const reconfirmed = (snapshots || []).some((s) => sources.has(String(s.month).slice(0, 10))
    && Number(s.confirmed_at) > Number(insight.created_at));
  if (reconfirmed) return false;
  // Targets changed since: the insight's target facts must match what the
  // owner has set now, for every number that month has a value for.
  if (targets === undefined) return true;
  const cur = (snapshots || []).find((s) => String(s.month).slice(0, 10) === month);
  const facts = Object.fromEntries((insight.facts || []).map((f) => [f.key, f.value]));
  const k = cur ? kpis(cur) : null;
  return TARGET_FIELDS.every((f) => {
    const now = typeof targets?.[f.id] === 'number' && k && k[f.id] != null ? targets[f.id] : undefined;
    return facts[`${f.id}_target`] === now;
  });
}

/** Insight output is accepted only if every cited key is a real fact. */
export function validateInsights(insights, facts) {
  const keys = new Set((facts || []).map((f) => f.key));
  if (!Array.isArray(insights)) return [];
  return insights
    .filter((i) => i && typeof i.title === 'string' && typeof i.body === 'string'
      && Array.isArray(i.fact_keys) && i.fact_keys.length > 0
      && i.fact_keys.every((key) => keys.has(key)))
    .slice(0, 5)
    .map((i) => ({ title: i.title.slice(0, 120), body: i.body.slice(0, 600), fact_keys: i.fact_keys }));
}

/**
 * Which kind of document to believe first for each figure, when an owner
 * uploads several for one month. A payroll report is the better source for
 * labor than a P&L line; a POS report for revenue; the P&L for everything else.
 */
const PREFERENCE = {
  revenue: ['sales', 'pnl', 'bank', 'other', 'payroll'],
  labor_cost: ['payroll', 'pnl', 'bank', 'other', 'sales'],
};
const DEFAULT_PREFERENCE = ['pnl', 'bank', 'other', 'payroll', 'sales'];

/**
 * Several drafts for one month → one set of figures, and which file each came
 * from. Only drafts for the same month as the first one are used; a document
 * for a different month is reported back rather than silently mixed in.
 *
 * @param {{ kind: string, file_name: string, extracted: object }[]} uploads
 */
export function mergeDrafts(uploads) {
  const usable = (uploads || []).filter((u) => u?.extracted?.figures);
  const month = usable.find((u) => u.extracted.period_month)?.extracted.period_month || null;
  const same = usable.filter((u) => !month || !u.extracted.period_month || u.extracted.period_month === month);
  const otherMonths = usable.filter((u) => !same.includes(u)).map((u) => u.file_name);

  const figures = {};
  const sources = {};
  for (const { id } of MONEY_FIELDS) {
    const order = PREFERENCE[id] || DEFAULT_PREFERENCE;
    const ranked = [...same].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    const pick = ranked.find((u) => u.extracted.figures[id] !== null && u.extracted.figures[id] !== undefined);
    figures[id] = pick ? pick.extracted.figures[id] : null;
    if (pick) sources[id] = pick.file_name;
  }
  const coversFrom = same.find((u) => Number.isInteger(u.extracted.covers));
  const notes = same.map((u) => u.extracted.notes).filter(Boolean).join(' ');
  const confidences = same.map((u) => u.extracted.confidence);
  const confidence = confidences.includes('low') ? 'low' : confidences.includes('medium') ? 'medium' : (confidences[0] || 'high');

  return {
    period_month: month,
    figures,
    covers: coversFrom ? coversFrom.extracted.covers : null,
    confidence,
    notes,
    sources,
    other_months: otherMonths,
  };
}
