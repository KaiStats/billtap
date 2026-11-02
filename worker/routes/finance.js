/**
 * Financial Intelligence handlers, served at /api/fn/<name> beside the rest.
 *
 * Built as a factory because the ownership lookup and the paged reader live in
 * functions.js, and importing them from there would make the two modules import
 * each other. functions.js passes them in and spreads the result into HANDLERS.
 *
 * Every handler:
 *   - resolves the restaurant from the signed-in user, never from the body;
 *   - refuses unless the restaurant has the 'finance' module switched on;
 *   - answers 404 for anything that is not the caller's, so ids cannot be probed.
 *
 * The flow an owner sees:
 *   1. uploadFinancialDocument  file in → stored privately → Claude drafts the
 *                               month's figures → draft back to the screen.
 *   2. saveMonthlySnapshot      owner corrects and confirms → one row per month.
 *   3. generateCombinedInsights facts computed from confirmed months and guest
 *                               ratings → Claude writes them up, citing facts.
 *   getFinanceData loads all of it for the dashboard.
 *
 * Supplier invoices take a side path: uploadFinancialDocument with kind
 * 'invoice' drafts the invoice's lines, saveInvoice stores the lines the owner
 * confirmed and matched to products, and getFinanceData returns the price
 * rises shared/invoices.js finds among confirmed lines.
 */
import { json } from '../lib/email.js';
import { serviceRole, currentUser, backendName } from '../lib/data.js';
import { uploadObject, deleteObject } from '../lib/db.js';
import { isEntitled } from '../../shared/entitlement.js';
import { readFinancialDocument, readInvoice, writeCombinedInsights, claudeConfigured, ClaudeError } from '../lib/claude.js';
import {
  hasModule, isUploadKind, UPLOAD_MEDIA_TYPES, MAX_UPLOAD_BYTES, MONEY_FIELDS,
  normalizeMonth, validateSnapshot, combinedFacts, validateInsights, insightIsCurrent, monthBounds,
  validateTargets,
} from '../../shared/finance.js';
import {
  validateInvoice, suggestItems, priceAlerts, lineMismatch, normalizeDate, normalizeText, vendorKey,
  validateAlertPct, DEFAULT_PRICE_ALERT_PCT, INVOICE_IMAGE_TYPES,
} from '../../shared/invoices.js';

const BUCKET = 'finance-uploads';
const CLAUDE_STATUS = { not_configured: 503, rate_limited: 429, refused: 422, truncated: 502, bad_output: 502, bad_request: 400, upstream: 502 };

/** What travels to the browser: never the storage key. */
const uploadView = (u) => ({
  id: u.id, file_name: u.file_name, kind: u.kind, status: u.status,
  extracted: u.extracted ?? null, error: u.error ?? null, created_at: u.created_at,
  has_file: Boolean(u.storage_key),
});

const itemView = (i) => ({ id: i.id, vendor: i.vendor, vendor_key: i.vendor_key, name: i.name, unit: i.unit ?? null });

const SNAPSHOT_COLUMNS = ['month', ...MONEY_FIELDS.map((f) => f.id), 'covers', 'notes'];
const snapshotView = (s) => ({
  ...Object.fromEntries(SNAPSHOT_COLUMNS.map((c) => [c, s[c] ?? null])),
  // numeric comes back from PostgREST as a string or number; the browser gets numbers.
  ...Object.fromEntries(MONEY_FIELDS.map((f) => [f.id, s[f.id] == null ? null : Number(s[f.id])])),
  month: String(s.month).slice(0, 10),
  source_upload_ids: s.source_upload_ids || [],
  confirmed_at: s.confirmed_at,
});

function decodeBase64(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return null;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function financeHandlers({ findOrAdoptRestaurant, ownerView }) {
  /** Owner + module check shared by every handler. Returns { error } or { user, svc, restaurant }. */
  async function owner(env, request) {
    if (backendName(env) !== 'supabase') return { error: json({ error: 'Finance needs the Supabase backend', code: 'unavailable' }, 503) };
    const user = await currentUser(env, request);
    if (!user) return { error: json({ error: 'Unauthorized' }, 401) };
    const svc = serviceRole(env);
    const restaurant = await findOrAdoptRestaurant(svc, user, undefined, request);
    if (!restaurant) return { error: json({ error: 'No restaurant' }, 404) };
    if (!hasModule(restaurant, 'finance')) {
      return { error: json({ error: 'Financial Intelligence is not switched on for this restaurant', code: 'module_off' }, 403) };
    }
    // The same entitlement every other paid feature reads: trial, active, or
    // inside the past-due grace period. A lapsed restaurant keeps its rows but
    // cannot add to them or read them until it resubscribes.
    if (!isEntitled(restaurant)) {
      return { error: json({ error: 'Your plan has ended. Resubscribe to see your finances.', code: 'plan_inactive' }, 402) };
    }
    return { user, svc, restaurant };
  }

  const claudeFailure = (err) => {
    if (err instanceof ClaudeError) {
      return json({ error: err.message, code: err.code }, CLAUDE_STATUS[err.code] || 502);
    }
    throw err;
  };

  return {
    /**
     * A restaurant still on its free trial switches Finance on for the rest of
     * that trial. Paid restaurants change plan through checkout instead, so a
     * $149 subscriber cannot unlock the $249 module from here.
     */
    async startFinanceTrial({ env, request }) {
      if (backendName(env) !== 'supabase') return json({ error: 'Finance needs the Supabase backend', code: 'unavailable' }, 503);
      const user = await currentUser(env, request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const svc = serviceRole(env);
      const restaurant = await findOrAdoptRestaurant(svc, user, undefined, request);
      if (!restaurant) return json({ error: 'No restaurant' }, 404);
      if (hasModule(restaurant, 'finance')) return json({ ok: true, modules: restaurant.modules });
      if ((restaurant.plan ?? 'trial') !== 'trial' || !isEntitled(restaurant)) {
        return json({ error: 'Choose the Financial Intelligence or Full platform plan to add Finance.', code: 'upgrade_needed' }, 402);
      }
      const modules = [...new Set([...(Array.isArray(restaurant.modules) ? restaurant.modules : ['guest_recovery']), 'finance'])];
      await svc.entity('Restaurant').update(restaurant.id, { modules });
      return json({ ok: true, modules });
    },

    /**
     * Delete an uploaded file. The original is removed from storage; the row
     * stays as a record that it existed, marked discarded with no key. A
     * confirmed month built from it is the owner's own figures and is kept.
     */
    async removeFinancialUpload({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;
      const id = typeof body?.upload_id === 'string' ? body.upload_id : '';
      const row = id ? (await svc.entity('FinancialUpload').filter({ id }))[0] : null;
      if (!row || row.restaurant_id !== restaurant.id) return json({ error: 'Upload not found' }, 404);
      if (row.storage_key) await deleteObject(env, BUCKET, row.storage_key);
      await svc.entity('FinancialUpload').update(row.id, {
        storage_key: null,
        status: row.status === 'confirmed' ? 'confirmed' : 'discarded',
      });
      return json({ ok: true, upload_id: row.id });
    },

    async getFinanceData({ env, request }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;
      const timeZone = env.RESTAURANT_TZ || 'America/Los_Angeles';
      const today = new Date().toLocaleDateString('en-CA', { timeZone });
      const since = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const [snapshots, uploads, insights, items, lines] = await Promise.all([
        svc.entity('MonthlySnapshot').filter({ restaurant_id: restaurant.id }, { order: '-month', limit: 24 }),
        svc.entity('FinancialUpload').filter({ restaurant_id: restaurant.id }, { order: '-created_at', limit: 20 }),
        svc.entity('CombinedInsight').filter({ restaurant_id: restaurant.id }, { order: '-created_at', limit: 1 }),
        svc.entity('VendorItem').filter({ restaurant_id: restaurant.id }, { order: 'created_at', limit: 1000 }),
        svc.entity('InvoiceLine').filter(
          { restaurant_id: restaurant.id, invoice_date: { gte: since }, item_id: { not: 'is.null' } },
          { select: 'item_id,invoice_date,unit_price,quantity,unit,created_at', order: '-invoice_date', limit: 5000 },
        ),
      ]);
      const alertPct = restaurant.price_alert_pct == null ? DEFAULT_PRICE_ALERT_PCT : Number(restaurant.price_alert_pct);
      return json({
        restaurant: ownerView(restaurant),
        snapshots: snapshots.map(snapshotView),
        uploads: uploads.map(uploadView),
        // Dropped once the month it describes was re-confirmed with new figures.
        latest_insight: insights[0] && insightIsCurrent(insights[0], snapshots, restaurant.finance_targets || null)
          ? { month: String(insights[0].month).slice(0, 10), facts: insights[0].facts, insights: insights[0].insights, created_at: insights[0].created_at }
          : null,
        // The owner's own targets, as fractions; {} when none are set.
        targets: restaurant.finance_targets && typeof restaurant.finance_targets === 'object' ? restaurant.finance_targets : {},
        claude_configured: claudeConfigured(env),
        // The zone month boundaries are drawn in, so Overview matches insights
        // and the monthly report.
        time_zone: timeZone,
        vendor_items: items.map(itemView),
        price_alert_pct: alertPct,
        price_alerts: priceAlerts({ lines, items, threshold: alertPct, today }),
      });
    },

    /** The owner's alert threshold, in percent; blank goes back to the default. */
    async savePriceAlertSettings({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;
      const checked = validateAlertPct(body?.price_alert_pct);
      if (!checked.ok) return json({ error: checked.error, fields: { price_alert_pct: checked.error } }, 400);
      await svc.entity('Restaurant').update(restaurant.id, { price_alert_pct: checked.value });
      return json({ price_alert_pct: checked.value ?? DEFAULT_PRICE_ALERT_PCT });
    },

    /**
     * The owner confirms an invoice draft: every line checked, each one matched
     * to a product, a new product, or left untracked. Confirmed once; a second
     * confirm of the same upload is refused rather than doubling its lines.
     */
    async saveInvoice({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;

      const uploadId = typeof body?.upload_id === 'string' ? body.upload_id : '';
      const upload = uploadId ? (await svc.entity('FinancialUpload').filter({ id: uploadId }))[0] : null;
      if (!upload || upload.restaurant_id !== restaurant.id || upload.kind !== 'invoice') {
        return json({ error: 'Invoice not found' }, 404);
      }
      if (upload.status === 'confirmed') return json({ error: 'This invoice is already confirmed', code: 'already_confirmed' }, 409);

      const checked = validateInvoice(body?.invoice);
      if (!checked.ok) return json({ error: 'Some lines need fixing', fields: checked.errors }, 400);
      const { invoice } = checked;
      const key = vendorKey(invoice.vendor);

      // Only this restaurant's products, and only this vendor's.
      const items = await svc.entity('VendorItem').filter({ restaurant_id: restaurant.id, vendor_key: key }, { limit: 1000 });
      const byId = new Map(items.map((i) => [i.id, i]));
      const bad = invoice.lines.findIndex((l) => l.item_id && !byId.has(l.item_id));
      if (bad !== -1) return json({ error: 'Some lines need fixing', fields: { [`lines.${bad}`]: 'Unknown product for this vendor' } }, 400);

      const now = Date.now();
      // New products first; two lines naming the same new product share one.
      const created = new Map();
      for (const l of invoice.lines) {
        if (!l.new_item) continue;
        const nameKey = `${normalizeText(l.new_item.name)}|${normalizeText(l.unit)}`;
        if (!created.has(nameKey)) {
          const row = await svc.entity('VendorItem').create({
            restaurant_id: restaurant.id, vendor: invoice.vendor, vendor_key: key,
            name: l.new_item.name, unit: l.unit, aliases: [], created_at: now,
          });
          created.set(nameKey, row);
          byId.set(row.id, row);
        }
        l.item_id = created.get(nameKey).id;
      }

      // Remember each description against its product, so the next invoice is matched for the owner.
      const newAliases = new Map();
      for (const l of invoice.lines) {
        if (!l.item_id) continue;
        const alias = normalizeText(l.description);
        const item = byId.get(l.item_id);
        if (!alias || (item.aliases || []).includes(alias)) continue;
        if (!newAliases.has(l.item_id)) newAliases.set(l.item_id, new Set(item.aliases || []));
        newAliases.get(l.item_id).add(alias);
      }
      for (const [id, set] of newAliases) await svc.entity('VendorItem').update(id, { aliases: [...set] });

      const rows = invoice.lines.map((l) => ({
        restaurant_id: restaurant.id, upload_id: upload.id, item_id: l.item_id || null,
        vendor: invoice.vendor, invoice_date: invoice.invoice_date, invoice_number: invoice.invoice_number,
        description: l.description, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price,
        extended: l.extended, created_at: now,
      }));
      await svc.entity('InvoiceLine').create(rows);
      await svc.entity('FinancialUpload').update(upload.id, { status: 'confirmed' });
      return json({
        ok: true,
        upload_id: upload.id,
        lines: rows.length,
        tracked: rows.filter((r) => r.item_id).length,
        mismatches: invoice.lines.map((l, i) => ({ line: i, ...lineMismatch(l) })).filter((m) => m.diff !== undefined),
      });
    },

    /** The owner sets or clears their own targets. Percent in, fractions stored. */
    async saveFinanceTargets({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;
      const checked = validateTargets(body?.targets);
      if (!checked.ok) return json({ error: 'Some targets need fixing', fields: checked.errors }, 400);
      await svc.entity('Restaurant').update(restaurant.id, { finance_targets: checked.targets });
      return json({ targets: checked.targets });
    },

    async uploadFinancialDocument({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { user, svc, restaurant } = o;

      const fileName = typeof body?.file_name === 'string' ? body.file_name.trim().slice(0, 200) : '';
      const mediaType = body?.media_type;
      const kind = body?.kind;
      if (!fileName) return json({ error: 'file_name is required' }, 400);
      if (!isUploadKind(kind)) return json({ error: 'Unknown document kind' }, 400);
      const accepted = kind === 'invoice' ? [...UPLOAD_MEDIA_TYPES, ...INVOICE_IMAGE_TYPES] : UPLOAD_MEDIA_TYPES;
      if (!accepted.includes(mediaType)) {
        return json({ error: kind === 'invoice' ? 'Upload a PDF, CSV or photo' : 'Upload a PDF or CSV file' }, 400);
      }
      const bytes = decodeBase64(body?.base64);
      if (!bytes || bytes.length === 0) return json({ error: 'The file could not be read' }, 400);
      if (bytes.length > MAX_UPLOAD_BYTES) return json({ error: 'Files are limited to 8 MB' }, 413);
      if (!claudeConfigured(env)) return json({ error: 'Document reading is not set up yet', code: 'not_configured' }, 503);

      const now = Date.now();
      // Stored first, and a storage failure does not stop the read: the owner
      // still gets their figures, the row just has no original attached.
      let storageKey = null;
      try {
        const ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mediaType] || 'csv';
        storageKey = await uploadObject(env, BUCKET, `${restaurant.id}/${now}-${crypto.randomUUID()}.${ext}`, bytes, mediaType);
      } catch (err) {
        console.error('finance upload store failed:', err?.message);
      }

      let extracted = null;
      let failure = null;
      try {
        if (kind === 'invoice') {
          const { result, model } = await readInvoice(env, { base64: body.base64, mediaType, fileName });
          const items = result.vendor
            ? await svc.entity('VendorItem').filter({ restaurant_id: restaurant.id, vendor_key: vendorKey(result.vendor) }, { limit: 1000 })
            : [];
          const suggested = suggestItems(result.lines, items, result.vendor);
          extracted = {
            ...result,
            invoice_date: normalizeDate(result.invoice_date),
            // The product each line matched last time, and whether its printed total adds up.
            lines: (result.lines || []).map((l, i) => ({ ...l, suggested_item_id: suggested[i], mismatch: lineMismatch(l) })),
            model,
          };
        } else {
          const { result, model } = await readFinancialDocument(env, { base64: body.base64, mediaType, kind, fileName });
          extracted = { ...result, period_month: normalizeMonth(result.period_month), model };
        }
      } catch (err) {
        if (!(err instanceof ClaudeError)) throw err;
        failure = err;
      }

      let row;
      try {
        row = await svc.entity('FinancialUpload').create({
        restaurant_id: restaurant.id,
        storage_key: storageKey,
        file_name: fileName,
        media_type: mediaType,
        size_bytes: bytes.length,
        kind,
        status: failure ? 'failed' : 'extracted',
        extracted,
        error: failure ? failure.code : null,
        created_by: user.id,
        created_at: now,
        });
      } catch (err) {
        // No row means nothing would ever find this file again, including
        // the 90-day retention sweep, so it goes now.
        if (storageKey) await deleteObject(env, BUCKET, storageKey).catch(() => {});
        throw err;
      }
      if (failure) return claudeFailure(failure);
      return json({ upload: uploadView(row) });
    },

    async saveMonthlySnapshot({ env, request, body }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { user, svc, restaurant } = o;

      const checked = validateSnapshot(body?.snapshot);
      if (!checked.ok) return json({ error: 'Some figures need fixing', fields: checked.errors }, 400);

      // Only this restaurant's uploads can be attached.
      const requested = Array.isArray(body?.upload_ids) ? body.upload_ids.filter((id) => typeof id === 'string').slice(0, 20) : [];
      const uploads = requested.length
        ? (await svc.entity('FinancialUpload').filter({ restaurant_id: restaurant.id }, { order: '-created_at', limit: 100 }))
          .filter((u) => requested.includes(u.id))
        : [];

      const existing = (await svc.entity('MonthlySnapshot').filter({ restaurant_id: restaurant.id, month: checked.snapshot.month }))[0];
      const now = Date.now();
      const fields = {
        ...checked.snapshot,
        // Kept across re-confirms: correcting a month by hand must not erase
        // which documents its figures came from.
        source_upload_ids: [...new Set([...(existing?.source_upload_ids || []), ...uploads.map((u) => u.id)])],
        confirmed_by: user.id,
        confirmed_at: now,
        updated_date: new Date(now).toISOString(),
      };
      const saved = existing
        ? await svc.entity('MonthlySnapshot').update(existing.id, fields)
        : await svc.entity('MonthlySnapshot').create({ restaurant_id: restaurant.id, ...fields });
      await Promise.all(uploads.map((u) => svc.entity('FinancialUpload').update(u.id, { status: 'confirmed' })));
      return json({ snapshot: snapshotView(saved || { ...existing, ...fields }) });
    },

    async generateCombinedInsights({ env, request }) {
      const o = await owner(env, request);
      if (o.error) return o.error;
      const { svc, restaurant } = o;

      const timeZone = env.RESTAURANT_TZ || 'America/Los_Angeles';
      // 13 months back, so the same month last year can be compared when it was confirmed.
      const snapshots = await svc.entity('MonthlySnapshot').filter({ restaurant_id: restaurant.id }, { order: '-month', limit: 13 });
      if (!snapshots.length) return json({ error: 'Confirm at least one month of figures first', code: 'no_snapshots' }, 400);
      // Only the ratings in the months being compared, read by date rather than
      // through the capped dashboard history, so a busy restaurant's recent
      // months are never the ones cut off.
      // Ratings are only needed for the latest month and the one before it.
      const months = snapshots.slice(0, 2).map((s) => String(s.month).slice(0, 10)).sort();
      const from = monthBounds(months[0], timeZone).start;
      const to = monthBounds(months[months.length - 1], timeZone).end;
      const ratings = [];
      for (let offset = 0; offset < 50000; offset += 1000) {
        const page = await svc.entity('GuestRating').filter(
          { restaurant_id: restaurant.id, created_at: { gte: from, lt: to } },
          { select: 'stars,created_at,routed_to_google,recovery_status,issue', order: 'created_at', limit: 1000, offset },
        );
        ratings.push(...page);
        if (page.length < 1000) break;
      }
      const view = ownerView(restaurant);
      const { month, facts } = combinedFacts({
        snapshots: snapshots.map(snapshotView),
        ratings,
        threshold: view.rating_threshold,
        timeZone,
        targets: restaurant.finance_targets,
      });
      if (!month) return json({ error: 'Confirm at least one month of figures first', code: 'no_snapshots' }, 400);

      let written;
      try {
        written = await writeCombinedInsights(env, { restaurantName: view.name, month, facts });
      } catch (err) {
        return claudeFailure(err);
      }
      const insights = validateInsights(written.result?.insights, facts);
      const now = Date.now();
      await svc.entity('CombinedInsight').create({
        restaurant_id: restaurant.id, month, facts, insights, model: written.model, created_at: now,
      });
      return json({ month, facts, insights, created_at: now });
    },
  };
}

/**
 * Nightly: delete original finance files older than FINANCE_FILE_RETENTION_DAYS.
 *
 * The figures an owner confirmed live in monthly_snapshots and stay. The files
 * themselves can carry employee names and pay, which nothing here needs once
 * the month is confirmed, so they are not kept indefinitely. Rows keep their
 * extracted draft and lose only the storage key.
 */
export const FINANCE_FILE_RETENTION_DAYS = 90;

export async function purgeFinanceOriginals(env, svc, { now = Date.now(), limit = 100 } = {}) {
  const cutoff = now - FINANCE_FILE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const due = await svc.entity('FinancialUpload').filter(
    { created_at: { lt: cutoff }, storage_key: { not: 'is.null' } },
    { select: 'id,storage_key', order: 'created_at', limit },
  );
  let deleted = 0;
  let failed = 0;
  for (const row of due) {
    try {
      await deleteObject(env, BUCKET, row.storage_key);
      await svc.entity('FinancialUpload').update(row.id, { storage_key: null });
      deleted += 1;
    } catch (error) {
      console.error('finance retention: could not delete', row.id, error?.message);
      failed += 1;
    }
  }
  return { considered: due.length, deleted, failed };
}

/** Every stored original for one restaurant, before its rows are deleted. */
export async function removeFinanceFiles(env, svc, restaurantId) {
  const rows = await svc.entity('FinancialUpload').filter(
    { restaurant_id: restaurantId, storage_key: { not: 'is.null' } },
    { select: 'id,storage_key', limit: 500 },
  );
  for (const row of rows) await deleteObject(env, BUCKET, row.storage_key);
  return rows.length;
}
