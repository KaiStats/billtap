/**
 * Groups: the money math for a running ledger between roommates, couples and
 * trips. Shared by the Worker, which validates and stores every entry, and the
 * group screen, which previews a split while it is being typed, so the two
 * cannot disagree about who owes what.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * A split is one bill on one evening. A household or a trip is a ledger: rent
 * on the first, groceries on Tuesday, the rental car, one person paying another
 * back. The complaints people write about the incumbent are almost all about
 * this half — a daily cap on how many expenses a free account may enter, a
 * wait between entries, everybody being made to sign up before they can be
 * counted, and nowhere to put two newborns who should not pay a full share. So
 * none of that is in here: there is no limit on entries, a member is a name and
 * not an account, and a split by shares takes any weight including 0 and 0.5.
 *
 * ── Integer cents, everywhere ───────────────────────────────────────────────
 *
 * Every amount in this module is a whole number of cents. A dollar float that
 * has been divided by three is a number nobody typed, and summing a thousand of
 * them in a year-long household is how a ledger drifts a penny away from zero
 * and starts telling two people they each owe the other $0.01.
 *
 * Every split is rounded with the largest-remainder method, so the shares of
 * an expense always add up to exactly its amount: $100 three ways is 33.34,
 * 33.33, 33.33 — never 33.33 three times with a cent missing.
 *
 * ── One shape for expenses and payments ─────────────────────────────────────
 *
 * Every entry carries `paid` (who put money in, by member) and `owed` (whose
 * share it was). For an expense that is the payer and the split. A payment from
 * Ana to Ben is the same shape: Ana "paid" the amount and Ben "owed" it, because
 * he received it. So a balance is one sum over every entry — paid minus owed —
 * and there is no second code path for settling up that could drift from the
 * first.
 */
import { t } from './i18n.js';

export const SPLIT_MODES = /** @type {const} */ (['equal', 'exact', 'percent', 'shares', 'itemized']);

export const GROUP_KINDS = /** @type {const} */ (['home', 'trip', 'couple', 'other']);

/** Categories, with the words that suggest each one. Order is display order. */
// Each label is read through t() when it is used, not when this module
// loads, so a category is named in the page's language whatever order the
// app's chunks arrive in.
export const CATEGORIES = /** @type {const} */ ([
  { id: 'rent', get label() { return t("Rent & mortgage"); }, words: ['rent', 'mortgage', 'lease', 'landlord', 'deposit'] },
  { id: 'utilities', get label() { return t("Utilities"); }, words: ['electric', 'power', 'gas bill', 'water', 'internet', 'wifi', 'wi-fi', 'trash', 'utility', 'utilities', 'phone bill', 'comcast', 'xfinity', 'verizon', 'at&t', 'spectrum'] },
  { id: 'groceries', get label() { return t("Groceries"); }, words: ['grocer', 'costco', 'trader joe', 'whole foods', 'safeway', 'kroger', 'aldi', 'walmart', 'target', 'market', 'supermarket'] },
  { id: 'dining', get label() { return t("Dining out"); }, words: ['dinner', 'lunch', 'breakfast', 'brunch', 'restaurant', 'pizza', 'sushi', 'tacos', 'cafe', 'coffee', 'bar', 'drinks', 'takeout', 'doordash', 'uber eats', 'grubhub'] },
  { id: 'travel', get label() { return t("Travel & lodging"); }, words: ['airbnb', 'vrbo', 'hotel', 'flight', 'airline', 'motel', 'cabin', 'rental house', 'resort', 'booking'] },
  { id: 'transport', get label() { return t("Transport"); }, words: ['uber', 'lyft', 'taxi', 'gas', 'fuel', 'parking', 'toll', 'car rental', 'train', 'bus', 'metro'] },
  { id: 'subscriptions', get label() { return t("Subscriptions"); }, words: ['netflix', 'spotify', 'hulu', 'disney+', 'hbo', 'youtube premium', 'subscription', 'icloud', 'prime video', 'apple music', 'apple tv', 'peacock', 'paramount+', 'gym membership'] },
  { id: 'entertainment', get label() { return t("Fun & activities"); }, words: ['movie', 'concert', 'tickets', 'game', 'museum', 'show', 'bowling', 'tour', 'excursion', 'lift ticket', 'ski pass', 'activity', 'activities', 'park entry'] },
  { id: 'household', get label() { return t("Household"); }, words: ['cleaning', 'furniture', 'ikea', 'supplies', 'toilet paper', 'paper towels', 'repair', 'hardware', 'home depot'] },
  { id: 'other', get label() { return t("Other"); }, words: [] },
]);

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

/** Largest single entry we accept: $1,000,000. Typing an extra zero should be caught, not stored. */
export const MAX_AMOUNT_CENTS = 100_000_000;
export const MAX_MEMBERS = 50;
export const MAX_ITEMS = 100;
export const MAX_DESCRIPTION = 120;

/**
 * Today's date where the person is, as YYYY-MM-DD.
 *
 * Not toISOString(): that is the UTC date, which in Las Vegas turns 5 pm into
 * tomorrow, so an expense entered after dinner was dated the next day.
 * @param {Date} [d]
 */
export function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Dollars (number or string, "$1,234.50" included) to whole cents, or NaN. */
export function toCents(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : NaN;
  const cleaned = String(value ?? '').replace(/[$,\s]/g, '');
  if (!/^-?\d*(\.\d*)?$/.test(cleaned) || cleaned === '' || cleaned === '.' || cleaned === '-') return NaN;
  return Math.round(Number(cleaned) * 100);
}

/**
 * Every currency a group or an expense can be kept in: the most travelled
 * first, then the rest of ISO 4217's circulating currencies, alphabetically.
 *
 * Left out on purpose:
 *   - currencies with three decimal places (BHD, IQD, JOD, KWD, LYD, OMR,
 *     TND). Amounts here are whole hundredths, which cannot hold 1.235 dinar
 *     exactly; enter those expenses in another currency with the card's rate.
 *   - currencies no longer in use (HRK since 2023, BGN since Bulgaria joined
 *     the euro on 1 January 2026) and fund or metal codes.
 * A suggested exchange rate exists only where the ECB publishes one; for the
 * rest the person types the rate their card charged.
 */
export const CURRENCIES = /** @type {const} */ ([
  'USD', 'EUR', 'GBP', 'CAD', 'MXN', 'JPY', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'ISK', 'PLN', 'CZK', 'HUF',
  'TRY', 'INR', 'CNY', 'HKD', 'SGD', 'KRW', 'THB', 'PHP', 'IDR', 'MYR', 'VND', 'AED', 'ILS', 'ZAR', 'BRL', 'COP',
  'CLP', 'PEN', 'ARS', 'CRC', 'DOP',
  'AFN', 'ALL', 'AMD', 'AOA', 'AWG', 'AZN', 'BAM', 'BBD', 'BDT', 'BIF', 'BMD', 'BND', 'BOB', 'BSD', 'BTN', 'BWP',
  'BYN', 'BZD', 'CDF', 'CUP', 'CVE', 'DJF', 'DZD', 'EGP', 'ERN', 'ETB', 'FJD', 'FKP', 'GEL', 'GHS', 'GIP', 'GMD',
  'GNF', 'GTQ', 'GYD', 'HNL', 'HTG', 'IRR', 'JMD', 'KES', 'KGS', 'KHR', 'KMF', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR',
  'LRD', 'LSL', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR', 'MVR', 'MWK', 'MZN', 'NAD', 'NGN',
  'NIO', 'NPR', 'PAB', 'PGK', 'PKR', 'PYG', 'QAR', 'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD', 'SCR', 'SDG', 'SHP',
  'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SYP', 'SZL', 'TJS', 'TMT', 'TOP', 'TTD', 'TWD', 'TZS', 'UAH', 'UGX', 'UYU',
  'UZS', 'VES', 'VUV', 'WST', 'XAF', 'XCD', 'XCG', 'XOF', 'XPF', 'YER', 'ZMW', 'ZWG',
]);
/** A restaurant split's id (the `sessions` row), as worker/routes/fn/history.js accepts it. */
export const isSplitId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(id);
export const isCurrency = (c) => typeof c === 'string' && /** @type {readonly string[]} */ (CURRENCIES).includes(c);

/**
 * How many hundredths make the smallest coin: 1 for dollars (cents), 100 for
 * yen, won or CFA francs, which have no minor unit. Amounts are always stored
 * in hundredths; in a whole-unit currency every amount and every share must be
 * a multiple of 100, or the shares shown (rounded to whole yen) would not add
 * up to the total.
 * @param {string} currency
 */
export function minorStep(currency) {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 0 ? 100 : 1;
  } catch {
    return 1;
  }
}

/**
 * computeShares, then in whole yen (or won, ...) when the currency has no
 * cents: exactly what normalizeEntry stores, for a form to preview.
 */
export function sharesIn(currency, amount, spec, memberIds) {
  const shares = computeShares(amount, spec, memberIds);
  if ('error' in shares) return shares;
  return { ...shares, owed: inSteps(shares.owed, amount, minorStep(currency)) };
}

/** Re-divides a map of cents into whole steps, same total, same proportions (largest remainder). */
function inSteps(map, total, step) {
  if (step === 1) return map;
  const ids = Object.keys(map).filter((id) => map[id] > 0);
  const units = allocate(Math.round(total / step), ids, ids.map((id) => map[id]));
  return Object.fromEntries(ids.map((id) => [id, (units[id] || 0) * step]));
}

/**
 * Cents to "$1,234.56". Negative amounts keep their sign in front of the
 * symbol. Amounts are always stored in hundredths of the currency unit, also
 * for currencies like the yen that print no decimals; those are shown rounded.
 */
export function formatCents(cents, /** @type {{ sign?: boolean, currency?: string }} */ { sign = false, currency = 'USD' } = {}) {
  const n = Math.round(Number(cents) || 0);
  const abs = Math.abs(n);
  let text;
  if (!currency || currency === 'USD') {
    text = `$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  } else {
    try {
      text = new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(abs / 100);
    } catch {
      text = `${currency} ${(abs / 100).toFixed(2)}`;
    }
  }
  if (n < 0) return `-${text}`;
  return sign && n > 0 ? `+${text}` : text;
}

/** Most a rate may be, either way: wide enough for VND per USD, narrow enough to catch a typo. */
export const MAX_FX_RATE = 100000;

/** Converts cents at `rate` (group currency per unit of the original), rounded to the cent. */
export function convertCents(cents, rate) {
  return Math.round(cents * rate);
}

/**
 * The expense form's "Paid by" as entry input: one person (`paid_by`), or
 * several (`paid_amounts`) once their amounts add up to the expense exactly.
 * Amounts are what each person typed, in the currency the expense is entered
 * in; the ledger converts a foreign expense in the same proportions.
 *
 * @param {{ several: boolean, paidBy?: string, amounts?: Record<string, string|number>, totalCents: number, currency?: string }} p
 * @returns {{ input?: { paid_by?: string, paid_amounts?: Record<string, number> }, left: number, error?: string }}
 */
export function payerInput({ several, paidBy, amounts = {}, totalCents, currency = 'USD' }) {
  if (!several) return { input: { paid_by: paidBy }, left: 0 };
  /** @type {Record<string, number>} */
  const paid = {};
  let sum = 0;
  for (const [id, raw] of Object.entries(amounts)) {
    if (raw === '' || raw === null || raw === undefined) continue;
    const c = toCents(raw);
    if (!Number.isInteger(c) || c < 0) return { left: 0, error: t("Enter each amount as a number.") };
    if (c > 0) { paid[id] = c; sum += c; }
  }
  const left = (Number.isInteger(totalCents) ? totalCents : 0) - sum;
  if (!Object.keys(paid).length) return { left, error: t("Enter what each person paid.") };
  if (left > 0) return { left, error: t("{amount} still to assign.", { amount: formatCents(left, { currency }) }) };
  if (left < 0) return { left, error: t("That is {amount} more than the expense.", { amount: formatCents(-left, { currency }) }) };
  const ids = Object.keys(paid);
  return ids.length === 1 ? { input: { paid_by: ids[0] }, left: 0 } : { input: { paid_amounts: paid }, left: 0 };
}

/**
 * Divides `total` cents across `ids` in proportion to `weights`, so the parts
 * sum to exactly `total`.
 *
 * Largest remainder: everyone gets the floor of their exact share, and the
 * cents left over go one each to the largest fractional remainders. Ties go to
 * whoever is listed first, so the same split always rounds the same way.
 *
 * @param {number} total integer cents, may be negative (a refund)
 * @param {string[]} ids
 * @param {number[]} weights non-negative, same length as ids, at least one > 0
 * @returns {Record<string, number>}
 */
export function allocate(total, ids, weights) {
  const sign = total < 0 ? -1 : 1;
  const amount = Math.abs(total);
  const sum = weights.reduce((s, w) => s + w, 0);
  /** @type {Record<string, number>} */
  const out = {};
  if (!(sum > 0)) return out;
  const parts = ids.map((id, i) => {
    const exact = (amount * weights[i]) / sum;
    const floor = Math.floor(exact + 1e-9);
    return { id, i, floor, rem: exact - floor };
  });
  let left = amount - parts.reduce((s, p) => s + p.floor, 0);
  const order = [...parts].sort((a, b) => (b.rem - a.rem) || (a.i - b.i));
  for (const p of order) {
    if (left <= 0) break;
    // A zero weight never receives a leftover cent: someone at 0 shares owes nothing.
    if (weights[p.i] <= 0) continue;
    p.floor += 1;
    left -= 1;
  }
  // Floating point cannot be allowed to cost or invent a cent: whatever is
  // still unaccounted for lands on the first person with a share.
  if (left !== 0) {
    const first = parts.find((p) => weights[p.i] > 0);
    if (first) first.floor += left;
  }
  for (const p of parts) out[p.id] = sign * p.floor;
  return out;
}

const isId = (v) => typeof v === 'string' && /^m_[A-Za-z0-9_-]{1,24}$/.test(v);

/**
 * Who owes what for one expense.
 *
 * @param {number} totalCents
 * @param {object} spec one of:
 *   { mode: 'equal',    members: string[] }
 *   { mode: 'exact',    amounts: Record<id, cents> }        must add up to the total
 *   { mode: 'percent',  percents: Record<id, number> }      must add up to 100
 *   { mode: 'shares',   shares: Record<id, number> }        any non-negative weights (0.5 for a kid, 0 for a newborn)
 *   { mode: 'itemized', items: [{ name, cents, members: string[] }] }
 *                       whatever the items do not cover (tax, tip, fees, or a
 *                       discount when negative) follows the items in proportion
 * @param {string[]} memberIds everyone in the group, in group order
 * @returns {{ owed: Record<string, number> } | { error: string }}
 */
export function computeShares(totalCents, spec, memberIds) {
  if (!Number.isInteger(totalCents) || totalCents === 0) return { error: t("Enter an amount.") };
  if (Math.abs(totalCents) > MAX_AMOUNT_CENTS) return { error: t("That amount is too large.") };
  const known = new Set(memberIds);
  const mode = spec?.mode;
  const inGroup = (ids) => ids.every((id) => known.has(id));
  // Group order, not the order the caller listed them in, so rounding is stable.
  const ordered = (ids) => memberIds.filter((id) => ids.includes(id));

  if (mode === 'equal') {
    const ids = Array.isArray(spec.members) ? [...new Set(spec.members)] : [];
    if (!ids.length) return { error: t("Choose at least one person to split with.") };
    if (!inGroup(ids)) return { error: t("Someone in that split is not in the group.") };
    const o = ordered(ids);
    return { owed: allocate(totalCents, o, o.map(() => 1)) };
  }

  if (mode === 'exact') {
    const entries = Object.entries(spec.amounts || {}).filter(([, v]) => Number(v) !== 0);
    if (!entries.length) return { error: t("Enter at least one amount.") };
    if (!inGroup(entries.map(([id]) => id))) return { error: t("Someone in that split is not in the group.") };
    if (entries.some(([, v]) => !Number.isInteger(v))) return { error: t("Amounts must be in cents.") };
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    if (sum !== totalCents) {
      const diff = totalCents - sum;
      return { error: diff > 0 ? t("The amounts are {amount} short of the total.", { amount: formatCents(Math.abs(diff)) }) : t("The amounts are {amount} over the total.", { amount: formatCents(Math.abs(diff)) }) };
    }
    return { owed: Object.fromEntries(entries) };
  }

  if (mode === 'percent') {
    const entries = /** @type {Array<[string, number]>} */ (Object.entries(spec.percents || {}).map(([id, v]) => [id, Number(v)])).filter(([, v]) => v !== 0);
    if (!entries.length) return { error: t("Enter at least one percentage.") };
    if (!inGroup(entries.map(([id]) => id))) return { error: t("Someone in that split is not in the group.") };
    if (entries.some(([, v]) => !Number.isFinite(v) || v < 0)) return { error: t("Percentages cannot be negative.") };
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    if (Math.abs(sum - 100) > 0.001) return { error: t("The percentages add up to {value}%, not 100%.", { value: Math.round(sum * 100) / 100 }) };
    const ids = ordered(entries.map(([id]) => id));
    const map = Object.fromEntries(entries);
    return { owed: allocate(totalCents, ids, ids.map((id) => map[id])) };
  }

  if (mode === 'shares') {
    const entries = /** @type {Array<[string, number]>} */ (Object.entries(spec.shares || {}).map(([id, v]) => [id, Number(v)]));
    if (!inGroup(entries.map(([id]) => id))) return { error: t("Someone in that split is not in the group.") };
    if (entries.some(([, v]) => !Number.isFinite(v) || v < 0 || v > 1000)) return { error: t("Shares must be between 0 and 1000.") };
    const positive = entries.filter(([, v]) => v > 0);
    if (!positive.length) return { error: t("Give at least one person a share.") };
    const ids = ordered(positive.map(([id]) => id));
    const map = Object.fromEntries(positive);
    return { owed: allocate(totalCents, ids, ids.map((id) => map[id])) };
  }

  if (mode === 'itemized') {
    const items = Array.isArray(spec.items) ? spec.items : [];
    if (!items.length) return { error: t("Add at least one item.") };
    if (items.length > MAX_ITEMS) return { error: t("At most {MAX_ITEMS} items.", { MAX_ITEMS }) };
    const subtotal = {};
    let itemsSum = 0;
    for (const item of items) {
      const cents = item?.cents;
      if (!Number.isInteger(cents)) return { error: t("Every item needs a price.") };
      const ids = Array.isArray(item.members) ? [...new Set(item.members)] : [];
      if (!ids.length) return { error: item.name ? t('Choose who had "{item}".', { item: String(item.name).slice(0, 40) }) : t('Choose who had each item.') };
      if (!inGroup(ids)) return { error: t("Someone in that split is not in the group.") };
      const o = ordered(ids);
      const parts = allocate(cents, o, o.map(() => 1));
      for (const [id, c] of Object.entries(parts)) subtotal[id] = (subtotal[id] || 0) + c;
      itemsSum += cents;
    }
    if (itemsSum === 0) return { error: t("The items add up to nothing.") };
    // Tax, tip and fees (or a discount) follow what each person had.
    const extras = totalCents - itemsSum;
    const ids = memberIds.filter((id) => subtotal[id]);
    const extraParts = extras ? allocate(extras, ids, ids.map((id) => Math.max(0, subtotal[id]))) : {};
    /** @type {Record<string, number>} */
    const owed = {};
    for (const id of ids) owed[id] = subtotal[id] + (extraParts[id] || 0);
    return { owed };
  }

  return { error: t("Choose how to split it.") };
}

/**
 * Whether an entry moves anybody's balance.
 *
 * A payment reported from a view-only link ("I sent it on Venmo") is shown as
 * on its way and counts for nothing until someone who keeps the books confirms
 * it. An entry with no status predates statuses and is confirmed.
 */
export function countsTowardBalance(e) {
  return Boolean(e) && !e.deleted_at && (!e.status || e.status === 'confirmed');
}

/** Payments somebody says they sent and nobody has confirmed yet. */
export function pendingPayments(entries) {
  return (entries || []).filter((e) => e && !e.deleted_at && e.type === 'payment' && e.status === 'reported');
}

/**
 * Net position per member, in cents: positive is owed money, negative owes.
 * Deleted entries are ignored. Members with no activity are reported at 0.
 */
export function balances(memberIds, entries) {
  const out = Object.fromEntries(memberIds.map((id) => [id, 0]));
  for (const e of entries || []) {
    if (!countsTowardBalance(e)) continue;
    for (const [id, c] of Object.entries(e.paid || {})) out[id] = (out[id] || 0) + (Number(c) || 0);
    for (const [id, c] of Object.entries(e.owed || {})) out[id] = (out[id] || 0) - (Number(c) || 0);
  }
  return out;
}

/**
 * The fewest payments that settle everybody up.
 *
 * Greedy: the person owed most is paid by the person who owes most, for as much
 * as one of them needs, and repeat. That never takes more than n − 1 payments,
 * and in practice it is usually the true minimum. Ties are broken by member
 * order so the same ledger always suggests the same payments, which matters
 * when three phones are looking at it at once.
 *
 * @param {Record<string, number>} bal from balances()
 * @param {string[]} [order] member order for tie-breaks
 * @returns {Array<{ from: string, to: string, cents: number }>}
 */
export function simplifyDebts(bal, order = Object.keys(bal)) {
  const rank = new Map(order.map((id, i) => [id, i]));
  const byAmount = (a, b) => (b.c - a.c) || ((rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
  const creditors = Object.entries(bal).filter(([, c]) => c > 0).map(([id, c]) => ({ id, c }));
  const debtors = Object.entries(bal).filter(([, c]) => c < 0).map(([id, c]) => ({ id, c: -c }));
  const out = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const cr = creditors[0];
    const db = debtors[0];
    const cents = Math.min(cr.c, db.c);
    out.push({ from: db.id, to: cr.id, cents });
    cr.c -= cents;
    db.c -= cents;
    if (!cr.c) creditors.shift();
    if (!db.c) debtors.shift();
  }
  return out;
}

const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whole words only, from the start of a word: "rent" must not match "Cabin
 * rental", but "grocer" should match "groceries".
 */
const CATEGORY_RES = CATEGORIES.map((c) => ({
  id: c.id,
  re: c.words.length ? new RegExp(`(^|[^a-z])(${c.words.map(escapeRe).join('|')})`, 'i') : null,
  exact: c.words.length ? new RegExp(`(^|[^a-z])(${c.words.map(escapeRe).join('|')})($|[^a-z])`, 'i') : null,
}));

/** "November rent" → "rent". Unknown words → "other". */
export function guessCategory(description) {
  const text = String(description || '').toLowerCase();
  // A whole-word hit anywhere beats a prefix hit earlier in the list, so
  // "Cabin rental" is travel (cabin) and not rent (rent…).
  for (const c of CATEGORY_RES) if (c.exact?.test(text)) return c.id;
  // A rental (boat, bike, skis) is not rent: "rent" may start "renting" or
  // "rented", but not "rental(s)". Car rentals and rental houses have their
  // own whole phrases above.
  const prefixText = text.replace(/(^|[^a-z])rentals?(?=$|[^a-z])/g, '$1');
  for (const c of CATEGORY_RES) if (c.re?.test(prefixText)) return c.id;
  return 'other';
}

export function categoryLabel(id) {
  return CATEGORIES.find((c) => c.id === id)?.label || t('Other');
}

/**
 * Where the group's money went: spending (not repayments) by category, by
 * month and by person, plus each person's total share and total paid.
 *
 * @returns {{
 *   spent: number,
 *   byCategory: Array<{ id: string, label: string, cents: number }>,
 *   byMonth: Array<{ month: string, cents: number }>,
 *   byMember: Record<string, { share: number, paid: number }>,
 *   count: number,
 * }}
 */
export function spendingSummary(memberIds, entries, /** @type {{ from?: string, to?: string }} */ { from, to } = {}) {
  const byCat = {};
  const byMonth = {};
  const byMember = Object.fromEntries(memberIds.map((id) => [id, { share: 0, paid: 0 }]));
  let spent = 0;
  let count = 0;
  for (const e of entries || []) {
    if (!countsTowardBalance(e) || e.type !== 'expense') continue;
    const day = String(e.occurred_on || '').slice(0, 10);
    if (from && day < from) continue;
    if (to && day > to) continue;
    const cents = Number(e.amount_cents) || 0;
    spent += cents;
    count += 1;
    const cat = CATEGORY_IDS.has(e.category) ? e.category : 'other';
    byCat[cat] = (byCat[cat] || 0) + cents;
    const month = day.slice(0, 7) || 'unknown';
    byMonth[month] = (byMonth[month] || 0) + cents;
    for (const [id, c] of Object.entries(e.owed || {})) {
      byMember[id] ??= { share: 0, paid: 0 };
      byMember[id].share += Number(c) || 0;
    }
    for (const [id, c] of Object.entries(e.paid || {})) {
      byMember[id] ??= { share: 0, paid: 0 };
      byMember[id].paid += Number(c) || 0;
    }
  }
  return {
    spent,
    count,
    byCategory: CATEGORIES.filter((c) => byCat[c.id]).map((c) => ({ id: c.id, label: c.label, cents: byCat[c.id] }))
      .sort((a, b) => b.cents - a.cents),
    byMonth: Object.keys(byMonth).sort().map((month) => ({ month, cents: byMonth[month] })),
    byMember,
  };
}

// ── Recurring expenses ──────────────────────────────────────────────────────

export const RECUR_EVERY = /** @type {const} */ (['week', '2weeks', 'month', 'year']);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

const daysInMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/**
 * The n-th occurrence of a rule starting on `start`.
 *
 * Monthly rules keep their day of the month and clamp it to short months, so
 * rent due on the 31st falls on Feb 28 and is back on Mar 31 — it does not
 * drift to the 28th forever after.
 */
export function occurrence(start, every, n) {
  const [y, m, d] = start.split('-').map(Number);
  if (every === 'week' || every === '2weeks') {
    const step = every === 'week' ? 7 : 14;
    return new Date(Date.UTC(y, m - 1, d + step * n)).toISOString().slice(0, 10);
  }
  const months = every === 'year' ? 12 * n : n;
  const ty = y + Math.floor((m - 1 + months) / 12);
  const tm = (m - 1 + months) % 12;
  const day = Math.min(d, daysInMonth(ty, tm));
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Most occurrences one catch-up may create, so a rule left for years cannot flood a group. */
export const MAX_CATCH_UP = 24;

/**
 * The dates a rule is due on, after `after` (exclusive) and up to `today`
 * (inclusive). `after` is the last date already created, or null for none.
 */
export function dueDates(rule, today, after = null) {
  if (!rule || !isDate(rule.start_on) || !RECUR_EVERY.includes(rule.every) || !isDate(today)) return [];
  const out = [];
  for (let n = 0; n < 1000 && out.length < MAX_CATCH_UP; n++) {
    const date = occurrence(rule.start_on, rule.every, n);
    if (date > today) break;
    if (rule.until && date > rule.until) break;
    if (after && date <= after) continue;
    out.push(date);
  }
  return out;
}

/** The next date a rule will add an expense on, after `today`. */
export function nextDate(rule, today) {
  if (!rule || !isDate(rule.start_on) || !RECUR_EVERY.includes(rule.every)) return null;
  for (let n = 0; n < 2000; n++) {
    const date = occurrence(rule.start_on, rule.every, n);
    if (rule.until && date > rule.until) return null;
    if (date > today) return date;
  }
  return null;
}

// ── Validation, shared by the Worker and the form ───────────────────────────

const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/**
 * Turns what the form sent into the entry that is stored, or says why not.
 *
 * The client's `owed` and `paid` maps are never trusted: both are recomputed
 * here from the amount, the payer and the split, so a browser cannot store an
 * expense whose shares do not add up to what was paid.
 *
 * @param {object} input
 * @param {string[]} memberIds
 * @returns {{ entry: object } | { error: string }}
 */
export function normalizeEntry(input, memberIds, /** @type {{ currency?: string }} */ { currency = 'USD' } = {}) {
  const type = input?.type === 'payment' ? 'payment' : 'expense';

  // Paid in another currency: the shares are worked out in what was printed,
  // then the whole expense is converted once and divided in the same
  // proportions, so the converted shares still add up to the converted total.
  const foreign = type === 'expense' && isCurrency(input?.orig_currency) && input.orig_currency !== currency;
  if (foreign) {
    const rate = Number(input?.fx_rate);
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_FX_RATE) return { error: t("Enter the exchange rate.") };
    const origCents = Number.isInteger(input?.orig_amount_cents) ? input.orig_amount_cents : toCents(input?.orig_amount ?? input?.amount);
    if (!Number.isInteger(origCents) || origCents <= 0) return { error: t("Enter an amount greater than zero.") };
    const inOriginal = normalizeEntry({ ...input, orig_currency: null, amount_cents: origCents, amount: undefined }, memberIds, { currency: input.orig_currency });
    if ('error' in inOriginal) return inOriginal;
    const groupStep = minorStep(currency);
    const converted = Math.round(convertCents(origCents, rate) / groupStep) * groupStep;
    if (converted <= 0) return { error: t("That converts to nothing. Check the rate.") };
    if (converted > MAX_AMOUNT_CENTS) return { error: t("That amount is too large.") };
    const scale = (map) => {
      const ids = memberIds.filter((id) => map[id]);
      const units = allocate(converted / groupStep, ids, ids.map((id) => Math.max(0, map[id])));
      return Object.fromEntries(Object.entries(units).map(([id, u]) => [id, u * groupStep]));
    };
    return {
      entry: {
        ...inOriginal.entry,
        amount_cents: converted,
        paid: scale(inOriginal.entry.paid),
        owed: scale(inOriginal.entry.owed),
        orig_currency: input.orig_currency,
        orig_amount_cents: origCents,
        fx_rate: Math.round(rate * 1e8) / 1e8,
      },
    };
  }

  const amount = Number.isInteger(input?.amount_cents) ? input.amount_cents : toCents(input?.amount);
  if (!Number.isInteger(amount) || amount <= 0) return { error: t("Enter an amount greater than zero.") };
  if (amount > MAX_AMOUNT_CENTS) return { error: t("That amount is too large.") };
  const step = minorStep(currency);
  if (amount % step !== 0) return { error: t("{currency} has no cents. Enter a whole amount.", { currency }) };
  const known = new Set(memberIds);
  const today = new Date().toISOString().slice(0, 10);
  const occurred_on = isDate(input?.occurred_on) ? input.occurred_on : today;

  if (type === 'payment') {
    const from = input?.from;
    const to = input?.to;
    if (!isId(from) || !isId(to) || !known.has(from) || !known.has(to)) return { error: t("Choose who paid whom.") };
    if (from === to) return { error: t("Someone cannot pay themselves.") };
    const method = ['venmo', 'cashapp', 'zelle', 'paypal', 'cash', 'other'].includes(input?.method) ? input.method : 'other';
    return {
      entry: {
        type,
        description: clean(input?.description, MAX_DESCRIPTION) || 'Payment',
        amount_cents: amount,
        paid: { [from]: amount },
        owed: { [to]: amount },
        split: null,
        category: null,
        method,
        occurred_on,
        note: clean(input?.note, 280) || null,
      },
    };
  }

  const description = clean(input?.description, MAX_DESCRIPTION);
  if (!description) return { error: t("Add a description.") };

  // Payers: one person (`paid_by`), or several (`paid_amounts`, cents per person).
  let paid;
  if (input?.paid_amounts && typeof input.paid_amounts === 'object') {
    const entries = Object.entries(input.paid_amounts).filter(([, v]) => Number(v) !== 0);
    if (!entries.length) return { error: t("Choose who paid.") };
    if (entries.some(([id, v]) => !known.has(id) || !Number.isInteger(v) || v < 0)) return { error: t("Choose who paid.") };
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    if (sum !== amount) return { error: t("The payers add up to {amount}, not {amount2}.", { amount: formatCents(sum, { currency }), amount2: formatCents(amount, { currency }) }) };
    if (entries.some(([, v]) => v % step !== 0)) return { error: t("{currency} has no cents. Enter whole amounts.", { currency }) };
    paid = Object.fromEntries(entries);
  } else {
    if (!isId(input?.paid_by) || !known.has(input.paid_by)) return { error: t("Choose who paid.") };
    paid = { [input.paid_by]: amount };
  }

  const split = sanitizeSplit(input?.split);
  if (!split) return { error: t("Choose how to split it.") };
  const shares = computeShares(amount, split, memberIds);
  if ('error' in shares) return { error: shares.error };

  const category = CATEGORY_IDS.has(input?.category) ? input.category : guessCategory(description);
  return {
    entry: {
      type,
      description,
      amount_cents: amount,
      paid,
      owed: inSteps(shares.owed, amount, step),
      split,
      category,
      method: null,
      occurred_on,
      note: clean(input?.note, 280) || null,
      orig_currency: null,
      orig_amount_cents: null,
      fx_rate: null,
      // The restaurant split this expense was kept from, so the meal is counted
      // once in Spending, not as a split and again as a group expense. Sent
      // only when present: an edit that omits it leaves it as it was.
      ...(isSplitId(input?.split_id) ? { split_id: input.split_id } : {}),
    },
  };
}

/**
 * A group's default split, kept to what the form can pre-fill: equal (the
 * default, stored as null), percentages, or shares.
 */
export function sanitizeDefaultSplit(spec, memberIds) {
  if (!spec || spec.mode === 'equal') return null;
  const known = new Set(memberIds);
  const pick = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {})
    .filter(([k, v]) => known.has(k) && Number.isFinite(Number(v)) && Number(v) >= 0)
    .map(([k, v]) => [k, Number(v)]));
  if (spec.mode === 'percent') {
    const percents = pick(spec.percents);
    const sum = Object.values(percents).reduce((a, b) => a + b, 0);
    return Math.abs(sum - 100) < 0.001 ? { mode: 'percent', percents } : null;
  }
  if (spec.mode === 'shares') {
    const shares = pick(spec.shares);
    return Object.values(shares).some((v) => v > 0) ? { mode: 'shares', shares } : null;
  }
  return null;
}

/** Keeps only the fields of a split spec that computeShares reads, bounded. */
export function sanitizeSplit(spec) {
  const mode = spec?.mode;
  if (!SPLIT_MODES.includes(mode)) return null;
  const pickMap = (m) => Object.fromEntries(
    Object.entries(m && typeof m === 'object' ? m : {}).filter(([k]) => isId(k)).slice(0, MAX_MEMBERS),
  );
  if (mode === 'equal') return { mode, members: (Array.isArray(spec.members) ? spec.members : []).filter(isId).slice(0, MAX_MEMBERS) };
  if (mode === 'exact') return { mode, amounts: pickMap(spec.amounts) };
  if (mode === 'percent') return { mode, percents: pickMap(spec.percents) };
  if (mode === 'shares') return { mode, shares: pickMap(spec.shares) };
  return {
    mode,
    items: (Array.isArray(spec.items) ? spec.items : []).slice(0, MAX_ITEMS).map((i) => ({
      name: clean(i?.name, 80) || 'Item',
      cents: Number.isInteger(i?.cents) ? i.cents : toCents(i?.price),
      members: (Array.isArray(i?.members) ? i.members : []).filter(isId).slice(0, MAX_MEMBERS),
    })),
  };
}

/** A member name as stored: trimmed, single-spaced, at most 40 characters. */
export function cleanMemberName(name) {
  return clean(name, 40);
}

/**
 * The text for a reminder, ready for a share sheet or a text message.
 * No amounts of anybody else's, only the one person's.
 */
export function reminderText({ groupName, fromName, toName, cents, link, currency = 'USD' }) {
  return t("Hi {fromName}, quick BillTap reminder for \"{groupName}\": you owe {toName} {amount}.", { fromName, groupName, toName, amount: formatCents(cents, { currency }) })
    + (link ? " " + t("Details and pay links: {link}", { link }) : '');
}
