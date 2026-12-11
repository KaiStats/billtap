/**
 * Your spending over time: your own share of everything, across every group
 * and the meal splits saved to your account.
 *
 * "Your share" is what you owe for an expense (its `owed` for you), not what
 * you paid: if you put the whole dinner on your card and three friends pay you
 * back, you spent a quarter of it. Payments between people are not spending
 * and are never counted. Only confirmed expenses count, like balances.
 *
 * Each currency is its own total. A trip in euros is not converted into the
 * dollars you spend at home; the screen shows both.
 *
 * Meal splits count when your share is known: a split saved to your account as
 * a guest carries it. A split you hosted does not (the host pays the table and
 * the share was never recorded), so those are counted separately and named, not
 * guessed. Pure.
 */
import { CATEGORIES, countsTowardBalance } from './group-ledger.js';
import { t } from './i18n.js';

const KNOWN = new Set(CATEGORIES.map((c) => c.id));
const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

/** First and last day of the month `offset` months from `today` (YYYY-MM-DD). */
export function monthRange(today, offset = 0) {
  const [y, m] = today.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + offset, 1));
  const last = new Date(Date.UTC(y, m + offset, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10), month: first.toISOString().slice(0, 7) };
}

/**
 * @param {object} p
 * @param {{ group: { id: string, name?: string, currency?: string }, entries: object[], me: string|null }[]} p.loaded
 * @param {{ session_id: string, role: string, title?: string, my_share?: number|null, split_date?: string, status?: string }[]} [p.splits]
 * @param {string} [p.from] inclusive YYYY-MM-DD
 * @param {string} [p.to] inclusive YYYY-MM-DD
 */
export function yourSpending({ loaded, splits = [], from, to }) {
  /** @type {Record<string, { total: number, count: number, cat: Record<string, number>, month: Record<string, number>, group: Map<string, { id: string, name: string, cents: number }> }>} */
  const by = {};
  /** @returns {{ total: number, count: number, cat: Record<string, number>, month: Record<string, number>, group: Map<string, { id: string, name: string, cents: number }> }} */
  const bucket = (cur) => (by[cur] ??= { total: 0, count: 0, cat: {}, month: {}, group: new Map() });
  const inRange = (day) => (!from || day >= from) && (!to || day <= to);
  let unknownSplits = 0;
  let skippedGroups = 0;
  // Splits already counted through a group expense kept from them.
  const countedSplits = new Set();

  for (const { group, entries, me } of loaded) {
    if (!me) { skippedGroups += 1; continue; }
    const cur = group.currency || 'USD';
    for (const e of entries || []) {
      if (e?.type !== 'expense' || !countsTowardBalance(e)) continue;
      const share = Number(e.owed?.[me]) || 0;
      if (share <= 0) continue;
      // Before the date check: the meal is this expense whichever month it is
      // dated in, so the split must not count on its own in any month.
      if (e.split_id) countedSplits.add(e.split_id);
      const day = String(e.occurred_on || '').slice(0, 10);
      if (!inRange(day)) continue;
      const b = bucket(cur);
      b.total += share;
      b.count += 1;
      const cat = KNOWN.has(e.category) ? e.category : 'other';
      b.cat[cat] = (b.cat[cat] || 0) + share;
      b.month[day.slice(0, 7)] = (b.month[day.slice(0, 7)] || 0) + share;
      const g = b.group.get(group.id) || { id: group.id, name: group.name || 'Group', cents: 0 };
      g.cents += share;
      b.group.set(group.id, g);
    }
  }

  for (const s of splits) {
    if (countedSplits.has(s.session_id)) continue;
    const day = String(s.split_date || '').slice(0, 10);
    if (!day || !inRange(day)) continue;
    const share = Math.round((Number(s.my_share) || 0) * 100);
    if (s.role !== 'guest' || !(share > 0)) { unknownSplits += 1; continue; }
    const b = bucket('USD');
    b.total += share;
    b.count += 1;
    b.cat['dining'] = (b.cat['dining'] || 0) + share;
    b.month[day.slice(0, 7)] = (b.month[day.slice(0, 7)] || 0) + share;
    const g = b.group.get('splits') || { id: 'splits', name: t("Meals split at the table"), cents: 0 };
    g.cents += share;
    b.group.set('splits', g);
  }

  const currencies = Object.fromEntries(Object.entries(by).map(([cur, b]) => [cur, {
    total: b.total,
    count: b.count,
    byCategory: Object.entries(b.cat).map(([id, cents]) => ({ id, label: LABEL[id] || 'Other', cents })).sort((x, y) => y.cents - x.cents || x.id.localeCompare(y.id)),
    byMonth: Object.keys(b.month).sort().map((month) => ({ month, cents: b.month[month] })),
    byGroup: [...b.group.values()].sort((x, y) => y.cents - x.cents || x.name.localeCompare(y.name)),
  }]));
  return { currencies, unknownSplits, skippedGroups };
}

/**
 * Categories over a monthly budget this month. Budgets are cents per category
 * in one currency. Returns only the ones over, largest overrun first.
 * @param {{ byCategory: { id: string, label: string, cents: number }[] }|undefined} month this month's spending in that currency
 * @param {Record<string, number>} budgets
 */
export function overBudget(month, budgets) {
  if (!month) return [];
  return month.byCategory
    .filter((c) => Number.isInteger(budgets?.[c.id]) && budgets[c.id] > 0 && c.cents > budgets[c.id])
    .map((c) => ({ ...c, budget: budgets[c.id], over: c.cents - budgets[c.id] }))
    .sort((a, b) => b.over - a.over);
}

/**
 * Change from one period to the next as a ratio (0.12 is 12% more), for a
 * trend label. Null when there is nothing to compare with, so no screen ever
 * shows "+Infinity%" or invents a trend from an empty month.
 * @param {number} now cents this period
 * @param {number} before cents the period before
 * @returns {number|null}
 */
export function periodChange(now, before) {
  const a = Number(now) || 0;
  const b = Number(before) || 0;
  if (b <= 0) return null;
  return (a - b) / b;
}
