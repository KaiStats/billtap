/**
 * Vendor invoices and price-creep alerts: the arithmetic, and the ownership
 * gates on saveInvoice. An alert is a claim about an owner's money, so it must
 * only ever compare two prices the owner confirmed, for the same product.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HANDLERS } from './routes/functions.js';
import {
  validateInvoice, priceAlerts, suggestItems, lineMismatch, normalizeDate, vendorKey, validateAlertPct,
} from '../shared/invoices.js';

// ── Arithmetic ──────────────────────────────────────────────────────────────

test('dates must be real calendar dates', () => {
  assert.equal(normalizeDate('2026-10-14'), '2026-10-14');
  assert.equal(normalizeDate('2026-02-30'), null);
  assert.equal(normalizeDate('10/14/2026'), null);
});

test('vendor names match regardless of case and punctuation', () => {
  assert.equal(vendorKey('SYSCO Corp.'), vendorKey('sysco corp'));
});

test('a line whose total does not match qty × price is flagged', () => {
  assert.equal(lineMismatch({ quantity: 3, unit_price: 42.5, extended: 127.5 }), null);
  const m = lineMismatch({ quantity: 2, unit_price: 42.5, extended: 127.5 });
  assert.deepEqual(m, { expected: 85, billed: 127.5, diff: 42.5 });
  assert.equal(lineMismatch({ quantity: 2, unit_price: null, extended: 85 }), null);
});

test('an invoice is checked line by line; a missing unit price is worked out in code', () => {
  const ok = validateInvoice({
    vendor: 'Sysco', invoice_date: '2026-10-14',
    lines: [
      { description: 'CHKN BRST 40#', quantity: '2', unit: 'CS', extended: '$170.00', new_item: { name: 'Chicken breast' } },
      { description: 'Fuel surcharge', quantity: 1, unit_price: 4.95, extended: 4.95 },
    ],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.invoice.lines[0].unit_price, 85);
  assert.deepEqual(ok.invoice.lines[0].new_item, { name: 'Chicken breast' });
  assert.equal(ok.invoice.lines[1].item_id, null);

  const bad = validateInvoice({ vendor: '', invoice_date: 'soon', lines: [{ description: 'x', quantity: 0, item_id: 'i1' }] });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.vendor && bad.errors.invoice_date && bad.errors['lines.0']);
});

const ITEMS = [
  { id: 'chicken', name: 'Chicken breast', vendor: 'Sysco', vendor_key: 'sysco', unit: 'CS', aliases: ['chkn brst 40#'] },
  { id: 'oil', name: 'Fryer oil', vendor: 'Sysco', vendor_key: 'sysco', unit: 'JUG', aliases: [] },
];
const line = (item_id, invoice_date, unit_price, quantity = 1, unit = 'CS') => ({ item_id, invoice_date, unit_price, quantity, unit });

test('a rise at or over the threshold is an alert, priced at the last 30 days of volume', () => {
  const { alerts, total_monthly_impact } = priceAlerts({
    items: ITEMS,
    today: '2026-10-20',
    lines: [
      line('chicken', '2026-09-01', 80, 4),
      line('chicken', '2026-10-01', 80, 4),
      line('chicken', '2026-10-15', 92, 6),
      line('oil', '2026-10-01', 30, 2, 'JUG'),
      line('oil', '2026-10-15', 31, 2, 'JUG'), // 3.3%: under 5%
    ],
  });
  assert.equal(alerts.length, 1);
  const a = alerts[0];
  assert.equal(a.item, 'Chicken breast');
  assert.equal(a.previous_price, 80);
  assert.equal(a.latest_price, 92);
  assert.equal(a.change, 0.15);
  assert.equal(a.volume_30d, 10, 'Oct 1 and Oct 15 are inside the 30 days; Sep 1 is not');
  assert.equal(a.monthly_impact, 120);
  assert.equal(total_monthly_impact, 120);
});

test('prices in a different unit, a single invoice, or a stale invoice raise nothing', () => {
  const none = (lines, today = '2026-10-20') => priceAlerts({ items: ITEMS, lines, today }).alerts.length;
  assert.equal(none([line('chicken', '2026-10-15', 92)]), 0);
  assert.equal(none([line('chicken', '2026-10-01', 20, 1, 'LB'), line('chicken', '2026-10-15', 92, 1, 'CS')]), 0);
  assert.equal(none([line('chicken', '2026-01-01', 80), line('chicken', '2026-02-01', 99)]), 0);
  assert.equal(none([line('ghost', '2026-10-01', 1), line('ghost', '2026-10-15', 9)]), 0, 'unknown product');
});

test('the next invoice from the same vendor is matched to products the owner confirmed', () => {
  const ids = suggestItems([{ description: 'CHKN  BRST 40#' }, { description: 'Lettuce' }], ITEMS, 'SYSCO');
  assert.deepEqual(ids, ['chicken', null]);
  assert.deepEqual(suggestItems([{ description: 'CHKN BRST 40#' }], ITEMS, 'US Foods'), [null]);
});

test('the alert threshold is taken in percent and stored as a fraction', () => {
  assert.deepEqual(validateAlertPct('7.5'), { ok: true, value: 0.075 });
  assert.deepEqual(validateAlertPct(''), { ok: true, value: null });
  assert.equal(validateAlertPct('0').ok, false);
});

// ── Handlers ────────────────────────────────────────────────────────────────

const ENV = {
  DATA_BACKEND: 'supabase',
  SUPABASE_URL: 'https://stub.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  SUPABASE_ANON_KEY: 'anon-key',
};

function stub({ modules = ['guest_recovery', 'finance'], uploads = [], items = [], lines = [] } = {}) {
  const original = globalThis.fetch;
  const writes = [];
  const tables = {
    restaurants: [
      { id: 'r1', owner_id: 'user_1', name: 'Mine', modules },
      { id: 'r2', owner_id: 'user_2', name: 'Theirs', modules: ['finance'] },
    ],
    financial_uploads: uploads,
    vendor_items: items,
    invoice_lines: lines,
    monthly_snapshots: [],
    combined_insights: [],
  };
  let n = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'user_1' }), { status: 200 });
    const from = u.pathname.replace('/rest/v1/', '').split('?')[0];
    const method = init.method || 'GET';
    if (method === 'POST' || method === 'PATCH') {
      const data = JSON.parse(init.body);
      writes.push({ table: from, method, id: u.searchParams.get('id')?.slice(3), data });
      const rows = (Array.isArray(data) ? data : [data]).map((d) => ({ id: `new${++n}`, ...d }));
      return new Response(JSON.stringify(rows), { status: 201 });
    }
    const rows = (tables[from] || []).filter((row) => {
      for (const [key, value] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(key)) continue;
        if (String(value).startsWith('eq.') && String(row[key]) !== String(value).slice(3)) return false;
      }
      return true;
    });
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { writes, restore: () => { globalThis.fetch = original; } };
}

const call = (name, body = {}) => HANDLERS[name]({
  env: ENV,
  request: new Request(`https://billtap.app/api/fn/${name}`, { method: 'POST', headers: { Authorization: 'Bearer t' } }),
  body,
});

const INVOICE = {
  vendor: 'Sysco', invoice_date: '2026-10-15', invoice_number: 'A-1',
  lines: [
    { description: 'CHKN BRST 40#', quantity: 2, unit: 'CS', unit_price: 92, extended: 184, item_id: 'chicken' },
    { description: 'Romaine 24ct', quantity: 1, unit: 'CS', unit_price: 38, extended: 38, new_item: { name: 'Romaine' } },
    { description: 'Fuel surcharge', quantity: 1, unit_price: 4.95, extended: 4.95 },
  ],
};

test('a confirmed invoice is stored against the caller\'s restaurant, and new products are created', async () => {
  const s = stub({
    uploads: [{ id: 'inv1', restaurant_id: 'r1', kind: 'invoice', status: 'extracted' }],
    items: [{ ...ITEMS[0], restaurant_id: 'r1', aliases: [] }],
  });
  try {
    const res = await call('saveInvoice', { upload_id: 'inv1', invoice: INVOICE });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.lines, 3);
    assert.equal(body.tracked, 2);
    const newItem = s.writes.find((w) => w.table === 'vendor_items' && w.method === 'POST');
    assert.equal(newItem.data.restaurant_id, 'r1');
    assert.equal(newItem.data.vendor_key, 'sysco');
    const alias = s.writes.find((w) => w.table === 'vendor_items' && w.method === 'PATCH' && w.id === 'chicken');
    assert.deepEqual(alias.data.aliases, ['chkn brst 40#']);
    const inserted = s.writes.find((w) => w.table === 'invoice_lines').data;
    assert.ok(inserted.every((r) => r.restaurant_id === 'r1' && r.upload_id === 'inv1'));
    assert.equal(inserted[2].item_id, null, 'the fee is not tracked');
    assert.ok(s.writes.some((w) => w.table === 'financial_uploads' && w.data.status === 'confirmed'));
  } finally { s.restore(); }
});

test('another restaurant\'s invoice or product cannot be used', async () => {
  const s = stub({
    uploads: [
      { id: 'theirs', restaurant_id: 'r2', kind: 'invoice', status: 'extracted' },
      { id: 'mine', restaurant_id: 'r1', kind: 'invoice', status: 'extracted' },
    ],
    items: [{ ...ITEMS[0], restaurant_id: 'r2' }],
  });
  try {
    assert.equal((await call('saveInvoice', { upload_id: 'theirs', invoice: INVOICE })).status, 404);
    const res = await call('saveInvoice', { upload_id: 'mine', invoice: INVOICE });
    assert.equal(res.status, 400, 'item "chicken" belongs to r2');
    assert.equal(s.writes.length, 0);
  } finally { s.restore(); }
});

test('an invoice cannot be confirmed twice, and a P&L is not an invoice', async () => {
  const s = stub({
    uploads: [
      { id: 'done', restaurant_id: 'r1', kind: 'invoice', status: 'confirmed' },
      { id: 'pnl', restaurant_id: 'r1', kind: 'pnl', status: 'extracted' },
    ],
  });
  try {
    assert.equal((await call('saveInvoice', { upload_id: 'done', invoice: INVOICE })).status, 409);
    assert.equal((await call('saveInvoice', { upload_id: 'pnl', invoice: INVOICE })).status, 404);
    assert.equal(s.writes.length, 0);
  } finally { s.restore(); }
});

test('invoices are refused when the module is off', async () => {
  const s = stub({ modules: ['guest_recovery'] });
  try {
    assert.equal((await call('saveInvoice', { upload_id: 'x', invoice: INVOICE })).status, 403);
    assert.equal((await call('savePriceAlertSettings', { price_alert_pct: '5' })).status, 403);
  } finally { s.restore(); }
});

test('the dashboard load carries the price alerts', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const s = stub({
    items: [{ ...ITEMS[0], restaurant_id: 'r1' }],
    lines: [
      { restaurant_id: 'r1', ...line('chicken', '2026-01-01', 80, 4) },
      { restaurant_id: 'r1', ...line('chicken', today, 92, 2) },
    ],
  });
  try {
    const res = await call('getFinanceData');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.price_alert_pct, 0.05);
    assert.equal(body.price_alerts.alerts.length, 1);
    assert.equal(body.price_alerts.alerts[0].monthly_impact, 24);
    assert.equal(body.vendor_items[0].aliases, undefined, 'aliases stay server-side');
  } finally { s.restore(); }
});
