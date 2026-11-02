/**
 * Vendor invoices and price-creep alerts: the arithmetic, shared by the Worker
 * and the dashboard.
 *
 * Same rule as shared/finance.js: Claude reads the invoice into a draft, the
 * owner confirms every line, and every number an alert shows is computed here
 * from confirmed lines. A price is only ever compared with an earlier price
 * the owner also confirmed, for the same product, from the same vendor, in the
 * same unit.
 */

export const DEFAULT_PRICE_ALERT_PCT = 0.05;
/** An alert about an invoice older than this is history, not news. */
export const ALERT_FRESH_DAYS = 90;
/** Volume used to turn a price rise into dollars a month. */
export const VOLUME_WINDOW_DAYS = 30;
export const MAX_INVOICE_LINES = 200;
/** Invoices also take a phone photo; the other kinds do not. */
export const INVOICE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const DAY = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "SYSCO Corp." → "sysco corp". Used for vendor keys and description aliases. */
export function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9#%./ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
export const vendorKey = (vendor) => normalizeText(vendor).replace(/[.]/g, '').trim();

/** "2026-10-14" → itself when it is a real date; anything else → null. */
export function normalizeDate(value) {
  const m = typeof value === 'string' ? DATE_RE.exec(value.trim()) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const dayNumber = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY);

function num(value, { places = 2, positive = false } = {}) {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0 || Math.abs(n) >= 1e12) return { ok: false };
  if (positive && n === 0) return { ok: false };
  const f = 10 ** places;
  return { ok: true, value: Math.round(n * f) / f };
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Whether quantity × unit price agrees with the line total the invoice printed.
 * A disagreement is shown to the owner on the review screen; it is often a
 * billing error worth a phone call, sometimes a misread worth correcting.
 */
export function lineMismatch(line) {
  const { quantity, unit_price: unitPrice, extended } = line || {};
  if (![quantity, unitPrice, extended].every((v) => typeof v === 'number')) return null;
  const expected = Math.round(quantity * unitPrice * 100) / 100;
  const diff = Math.round((extended - expected) * 100) / 100;
  return Math.abs(diff) > Math.max(0.02, expected * 0.005) ? { expected, billed: extended, diff } : null;
}

/**
 * An owner-confirmed invoice, checked. Each line says what it is:
 *   item_id   an existing product of this vendor's, or
 *   new_item  { name } to start tracking a new product, or
 *   neither   not tracked (a delivery fee, a tax line).
 * Returns { ok, invoice } or { ok: false, errors } keyed by field or `lines.N`.
 */
export function validateInvoice(input) {
  const errors = {};
  const vendor = text(input?.vendor, 120);
  if (!vendor) errors.vendor = 'Vendor is required';
  const invoiceDate = normalizeDate(input?.invoice_date);
  if (!invoiceDate) errors.invoice_date = 'Invoice date must be YYYY-MM-DD';
  const raw = Array.isArray(input?.lines) ? input.lines : [];
  if (!raw.length) errors.lines = 'An invoice needs at least one line';
  if (raw.length > MAX_INVOICE_LINES) errors.lines = `Invoices are limited to ${MAX_INVOICE_LINES} lines`;

  const lines = [];
  raw.slice(0, MAX_INVOICE_LINES).forEach((l, i) => {
    const description = text(l?.description, 200);
    const quantity = num(l?.quantity, { places: 3, positive: true });
    const unitPrice = num(l?.unit_price, { places: 4 });
    const extended = num(l?.extended, { places: 2 });
    const itemId = typeof l?.item_id === 'string' && l.item_id ? l.item_id : null;
    const newName = text(l?.new_item?.name, 120);
    const tracked = Boolean(itemId || newName);
    const problems = [];
    if (!description) problems.push('description is required');
    if (!quantity.ok) problems.push('quantity must be a positive number');
    if (!unitPrice.ok) problems.push('unit price must be a number');
    if (!extended.ok) problems.push('line total must be a number');
    let price = unitPrice.value;
    // A missing unit price is worked out here, never by the model.
    if (price === null && quantity.value && extended.value !== null) {
      price = Math.round((extended.value / quantity.value) * 10000) / 10000;
    }
    if (tracked && (price === null || quantity.value === null)) problems.push('a tracked product needs a quantity and a price');
    if (problems.length) { errors[`lines.${i}`] = problems.join('; '); return; }
    lines.push({
      description,
      quantity: quantity.value,
      unit: text(l?.unit, 20) || null,
      unit_price: price,
      extended: extended.value,
      item_id: itemId,
      new_item: !itemId && newName ? { name: newName } : null,
    });
  });

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    invoice: { vendor, invoice_date: invoiceDate, invoice_number: text(input?.invoice_number, 60) || null, lines },
  };
}

/**
 * For each extracted line, the product it was matched to last time: same
 * vendor, and a description the owner has already confirmed as that product.
 */
export function suggestItems(lines, items, vendor) {
  const key = vendorKey(vendor);
  const byAlias = new Map();
  for (const item of items || []) {
    if (item.vendor_key !== key) continue;
    for (const a of item.aliases || []) byAlias.set(a, item.id);
  }
  return (lines || []).map((l) => byAlias.get(normalizeText(l?.description)) || null);
}

const unitKey = (u) => normalizeText(u);

/**
 * Price rises worth an owner's attention, largest monthly cost first.
 *
 * For each tracked product: the latest confirmed price against the one before
 * it (from an earlier invoice, in the same unit). A rise of at least
 * `threshold` is an alert. Its monthly cost is the rise per unit times what
 * was bought in the 30 days up to the latest invoice — so it is an estimate at
 * recent volume, and the dashboard says so.
 *
 * @param {{ lines: object[], items: object[], threshold?: number, today?: string }} input
 */
export function priceAlerts({ lines, items, threshold = DEFAULT_PRICE_ALERT_PCT, today }) {
  const itemById = new Map((items || []).map((i) => [i.id, i]));
  const byItem = new Map();
  for (const l of lines || []) {
    if (!l?.item_id || !itemById.has(l.item_id)) continue;
    const price = Number(l.unit_price);
    const date = normalizeDate(String(l.invoice_date).slice(0, 10));
    if (!date || !Number.isFinite(price)) continue;
    const row = { ...l, unit_price: price, quantity: Number(l.quantity) || 0, invoice_date: date };
    if (!byItem.has(l.item_id)) byItem.set(l.item_id, []);
    byItem.get(l.item_id).push(row);
  }
  const todayN = today ? dayNumber(today) : null;
  const alerts = [];
  for (const [itemId, rows] of byItem) {
    rows.sort((a, b) => a.invoice_date.localeCompare(b.invoice_date) || (a.created_at ?? 0) - (b.created_at ?? 0));
    const latest = rows[rows.length - 1];
    const latestN = dayNumber(latest.invoice_date);
    if (todayN !== null && todayN - latestN > ALERT_FRESH_DAYS) continue;
    const sameUnit = rows.filter((r) => unitKey(r.unit) === unitKey(latest.unit));
    const previous = [...sameUnit].reverse().find((r) => r.invoice_date < latest.invoice_date);
    if (!previous || previous.unit_price <= 0) continue;
    const change = latest.unit_price / previous.unit_price - 1;
    if (change < threshold - 1e-9) continue;
    const volume = sameUnit
      .filter((r) => { const n = dayNumber(r.invoice_date); return n <= latestN && n > latestN - VOLUME_WINDOW_DAYS; })
      .reduce((s, r) => s + r.quantity, 0);
    const perUnit = Math.round((latest.unit_price - previous.unit_price) * 10000) / 10000;
    const item = itemById.get(itemId);
    alerts.push({
      item_id: itemId,
      item: item.name,
      vendor: item.vendor,
      unit: latest.unit || item.unit || null,
      previous_price: previous.unit_price,
      previous_date: previous.invoice_date,
      latest_price: latest.unit_price,
      latest_date: latest.invoice_date,
      change: Math.round(change * 10000) / 10000,
      per_unit: perUnit,
      volume_30d: Math.round(volume * 1000) / 1000,
      monthly_impact: Math.round(perUnit * volume * 100) / 100,
    });
  }
  alerts.sort((a, b) => b.monthly_impact - a.monthly_impact || b.change - a.change);
  const total = Math.round(alerts.reduce((s, a) => s + a.monthly_impact, 0) * 100) / 100;
  return { alerts, total_monthly_impact: total };
}

/** Owner input in percent ("5", 7.5, "") to the stored fraction; blank → default. */
export function validateAlertPct(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: true, value: null };
  const n = Number(String(raw).replace(/[%\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0 || n > 100) return { ok: false, error: 'Alert threshold must be between 0% and 100%' };
  return { ok: true, value: Math.round(n * 100) / 10000 };
}
