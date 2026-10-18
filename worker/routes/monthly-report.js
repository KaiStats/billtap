/**
 * POST /api/monthly-report
 *
 * Sends the month-end performance report. The aggregation happens where the data
 * lives; this endpoint owns delivery, so every BillTap email — alerts, leads and
 * reports alike — leaves from Cloudflare via Postmark as alerts@billtap.app.
 *
 * Guarded by a shared secret in X-Report-Secret. Without it anyone who found the
 * URL could send mail from your domain.
 *
 * Bindings: REPORT_WEBHOOK_SECRET (required), plus the usual email bindings.
 */
import { hasModule, kpis, insightIsCurrent, targetStatus } from '../../shared/finance.js';
import { json, esc, EMAIL_RE, sendEmail } from '../lib/email.js';
import { serviceRole } from '../lib/data.js';
import { isEntitled } from '../../shared/entitlement.js';
import { summarizeRecovery, worstPeriod, topIssueByPeriod, returnVisits } from '../../shared/guest-recovery.js';
import { mayRunScheduledWork, environmentName } from '../lib/environment.js';

const MAX_BODY_BYTES = 262144; // ~250KB — comfortably more than a few hundred restaurants

/** Constant-time-ish compare so a wrong secret can't be guessed by timing. */
function secretMatches(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const row = (k, v) => `
  <tr>
    <td style="padding:11px 12px 11px 0;color:#666;border-bottom:1px solid #eee">${esc(k)}</td>
    <td style="padding:11px 0;font-weight:700;text-align:right;border-bottom:1px solid #eee">${esc(v)}</td>
  </tr>`;

/**
 * The one line in this email that asks for anything.
 *
 * Owners talk to other owners, and this is the email they already open. The
 * link is tagged so /restaurants can file the lead as a referral rather than
 * as a cold visit. It promises nothing beyond the ordinary trial, because no
 * referral reward exists — offering one here would be a claim the product
 * cannot honour.
 */
export const REFERRAL_URL =
  'https://billtap.app/restaurants?utm_source=monthly_report&utm_medium=email&utm_campaign=owner_referral';
const REFERRAL_TEXT = 'Know an owner who would want this? Forward this email — they can try BillTap free for 30 days';

/**
 * What the footer says about low ratings.
 *
 * It used to read "reached you privately instead of Google", and the row above
 * it was "Caught before going public". Both described review gating — the
 * practice this product removed on purpose (RESTAURANTS_PAGE.md, "The threshold
 * does not hide the link"). Every guest is shown the Google button, the unhappy
 * ones included. What a low rating buys the operator is hearing about it first,
 * while the guest is still there, and that is what this says.
 */
export function lowRatingLine(caught) {
  const n = Number(caught);
  if (!(n > 0)) return 'No low ratings this month.';
  return `${n} unhappy guest${n === 1 ? '' : 's'} reached you the moment they rated, while there was still time to make it right.`;
}

/**
 * The guest recovery block, when the caller supplies it.
 *
 * Optional fields, so a payload built before recovery tracking existed sends
 * exactly the email it always did. `recovered` and `resolved` are counts of low
 * ratings (fully recovered, and given any outcome); the rate is only shown
 * when something was resolved — "0%" would claim every guest was lost when
 * the truth is nobody marked anything. `top_issues` is [{ label, count }],
 * the labels from shared/guest-recovery.js.
 */
export function recoveryRows(r) {
  const out = [];
  const recovered = Number(r.recovered);
  const resolved = Number(r.resolved);
  // The headline for the month: tables a manager recorded as fully recovered.
  if (Number.isFinite(recovered) && r.recovered != null) out.push(['Tables saved this month', recovered]);
  if (resolved > 0 && Number.isFinite(recovered)) {
    out.push(['Recovery rate', `${Math.round((recovered / resolved) * 100)}%`]);
  }
  const pickup = Number(r.pickup_minutes);
  if (Number.isFinite(pickup) && r.pickup_minutes != null) {
    out.push(['Median time to pick up', `${pickup} min`]);
  }
  const issues = Array.isArray(r.top_issues) ? r.top_issues : [];
  issues
    .filter((i) => i && typeof i.label === 'string' && Number(i.count) > 0)
    .slice(0, 5)
    .forEach((i, n) => out.push([`${n === 0 ? 'Top problem' : `Problem #${n + 1}`}: ${i.label.slice(0, 60)}`, Number(i.count)]));
  // The shift-level version: what keeps going wrong on which night.
  const shifts = Array.isArray(r.by_shift) ? r.by_shift : [];
  for (const s of shifts.slice(0, 3)) {
    if (s && typeof s.label === 'string' && typeof s.issue === 'string' && Number(s.count) > 0) {
      out.push([`${s.label.slice(0, 40)}: ${s.issue.slice(0, 40)}`, `${Number(s.count)} times`]);
    }
  }
  if (r.worst_period && typeof r.worst_period.label === 'string' && Number(r.worst_period.count) > 0) {
    out.push([`Most affected: ${r.worst_period.label.slice(0, 40)}`, `${Number(r.worst_period.count)} low ratings`]);
  }
  if (Number(r.unhappy_tracked) > 0) {
    out.push(['Unhappy guests who came back', `${Number(r.unhappy_returned) || 0} of ${Number(r.unhappy_tracked)}`]);
  }
  if (Number(r.returning) > 0) out.push(['Returning guests on your list', Number(r.returning)]);
  return out;
}

export async function onRequestPost({ request, env }) {
  const expected = env.REPORT_WEBHOOK_SECRET;
  if (!expected) {
    console.error('monthly-report: REPORT_WEBHOOK_SECRET is not configured');
    return json({ error: 'Not configured' }, 503);
  }
  if (!secretMatches(request.headers.get('X-Report-Secret') || '', expected)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: 'Payload too large' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  return json(await deliverReports(env, body));
}

/**
 * Sends finished reports. Shared by the webhook above and the monthly cron
 * below, so both apply the same entitlement and demo rules to every email.
 */
export async function deliverReports(env, body) {
  const reports = Array.isArray(body.reports) ? body.reports : [];
  if (reports.length === 0) return { ok: true, sent: 0 };

  let sent = 0;
  let skipped = 0;
  const failures = [];

  for (const r of reports) {
    if (!EMAIL_RE.test(String(r.to || ''))) {
      failures.push({ restaurant: r.restaurant_name || '(unnamed)', reason: 'bad_recipient' });
      continue;
    }

    /**
     * The monthly report is one of the three things $149 buys, so an unpaid
     * restaurant does not get one.
     *
     * Gated on `restaurant_id` when the caller supplies one. The monthly
     * generator below always does; a hand-built webhook payload without an id
     * still sends, since the rule cannot be applied to a restaurant it cannot
     * identify. `skipped` in the response is how anyone finds out it fired.
     */
    if (r.restaurant_id) {
      // Not `rows`: the report's own table rows are declared below and shadowing
      // them here reads like a bug even though the block scopes save it.
      const owner = await serviceRole(env).entity('Restaurant').filter({ id: String(r.restaurant_id) });
      if (owner[0] && !isEntitled(owner[0])) {
        skipped += 1;
        continue;
      }
      /**
       * A demo row is entitled — that is the whole point of the demo arm in
       * shared/entitlement.js — so the check above waves it straight through,
       * and this is the one place where "entitled" and "should receive this"
       * come apart.
       *
       * A month-end performance report for a demo is a summary of ratings the
       * operator tapped himself, on a restaurant that never signed up, sent to
       * the operator's own inbox. It reports nothing, and if the address on the
       * row were ever the prospect's it would be a report about a business's
       * guests to a business that has not heard of us.
       */
      if (owner[0]?.demo) {
        skipped += 1;
        continue;
      }
    }

    const label = r.label || body.window || 'Last month';
    const rows = [
      ['Average rating', r.average != null ? `${r.average} / 5` : 'No ratings yet'],
      ['Ratings collected', r.ratings ?? 0],
      ['Sent to Google', r.routed ?? 0],
      ['Low ratings you heard first', r.caught ?? 0],
      ...recoveryRows(r),
      ['New guest emails', r.new_contacts ?? 0],
      ['Total list size', r.list_size ?? 0],
    ];

    // Financial Intelligence, for restaurants that have it: the latest month
    // the owner confirmed and, when one exists for that month, its insights.
    const finance = r.finance && Array.isArray(r.finance.rows) ? r.finance : null;
    const financeHtml = finance ? `
        <p style="margin:26px 0 8px;color:#111;font-size:15px;font-weight:700">Finances — ${esc(finance.month_label || '')}</p>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px">
          ${finance.rows.map(([k, v]) => row(k, v)).join('')}
        </table>
        ${(finance.insights || []).map((i) => `
        <p style="margin:14px 0 0;font-size:14px;line-height:1.5"><strong>${esc(i.title)}</strong><br>${esc(i.body)}</p>`).join('')}
        ${(finance.insights || []).length ? '<p style="margin:10px 0 0;color:#888;font-size:12px">Insights are written by AI from the figures above. Things that happen in the same month are not proof one caused the other.</p>' : ''}` : '';
    const financeText = finance
      ? ['', `Finances — ${finance.month_label || ''}`, ...finance.rows.map(([k, v]) => `${k}: ${v}`),
        ...(finance.insights || []).flatMap((i) => ['', i.title, i.body])]
      : [];

    // Multi-room owners: every room's month side by side (combineRooms).
    const rooms = Array.isArray(r.rooms) && r.rooms.length > 1 ? r.rooms : null;
    const roomLine = (x) => `${x.ratings} rating${x.ratings === 1 ? '' : 's'}${x.average != null ? `, ${x.average} / 5` : ''}, ${x.caught} low, ${x.routed} to Google`;
    const roomsHtml = rooms ? `
        <p style="margin:26px 0 8px;color:#111;font-size:15px;font-weight:700">All rooms</p>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px">
          ${rooms.map((x) => row(x.name, roomLine(x))).join('')}
          ${r.rooms_total ? row('All rooms together', roomLine(r.rooms_total)) : ''}
        </table>` : '';
    const roomsText = rooms
      ? ['', 'All rooms', ...rooms.map((x) => `${x.name}: ${roomLine(x)}`), ...(r.rooms_total ? [`All rooms together: ${roomLine(r.rooms_total)}`] : [])]
      : [];

    const html = `
      <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:540px">
        <div style="background:#111827;border-radius:12px;padding:22px;margin-bottom:20px">
          <p style="margin:0 0 6px;color:#f0b429;font-size:12px;letter-spacing:.12em;text-transform:uppercase">${esc(label)}</p>
          <p style="margin:0;color:#fff;font-size:22px;font-weight:700">${esc(r.restaurant_name || 'Your restaurant')}</p>
        </div>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px">
          ${rows.map(([k, v]) => row(k, v)).join('')}
        </table>
        <p style="margin:22px 0 0;color:#888;font-size:12px;line-height:1.6">
          ${esc(lowRatingLine(r.caught))}
        </p>
        ${roomsHtml}
        ${financeHtml}
        <p style="margin:26px 0 0;padding-top:18px;border-top:1px solid #eee;color:#555;font-size:13px;line-height:1.6">
          ${esc(REFERRAL_TEXT)} at
          <a href="${REFERRAL_URL}" style="color:#b7791f">billtap.app/restaurants</a>.
        </p>
      </div>`;

    const text = [
      ...rows.map(([k, v]) => `${k}: ${v}`),
      '',
      lowRatingLine(r.caught),
      ...roomsText,
      ...financeText,
      '',
      `${REFERRAL_TEXT}: ${REFERRAL_URL}`,
    ].join('\n');

    const result = await sendEmail(env, {
      to: r.to,
      subject: `${r.restaurant_name || 'Your restaurant'} — ${label} report`,
      html,
      text,
    });

    if (result.ok) sent++;
    else failures.push({ restaurant: r.restaurant_name || '(unnamed)', reason: result.reason });
  }

  // `skipped` only when something was: an ordinary response is unchanged.
  return { ok: true, sent, failed: failures.length, failures, ...(skipped ? { skipped } : {}) };
}

// ── The generator ───────────────────────────────────────────────────────────
//
// What this endpoint waited for: something that computes each restaurant's
// month and hands it over. It runs from the 1st-of-the-month cron in
// worker/index.js, over the previous calendar month in UTC.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/** [start, end) of the calendar month before `now`, in epoch ms, plus its name. */
export function previousMonth(now = new Date()) {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return { start: startDate.getTime(), end, label: `${MONTHS[startDate.getUTCMonth()]} ${startDate.getUTCFullYear()}` };
}

const inWindow = (ms, { start, end }) => Number.isFinite(Number(ms)) && Number(ms) >= start && Number(ms) < end;

/**
 * One restaurant's report payload from its rows. Pure, so it is tested without
 * a database. The low-rating line uses the restaurant's own alert threshold —
 * the same number that decided whether the manager was paged.
 */
export function buildReport(restaurant, ratings, contacts, window, timeZone = 'America/Los_Angeles') {
  const month = ratings.filter((g) => inWindow(g.created_at, window));
  const threshold = Number(restaurant.rating_threshold ?? 3);
  const low = month.filter((g) => Number(g.stars) <= threshold);
  const recovery = summarizeRecovery(low);
  const avg = month.length ? month.reduce((n, g) => n + Number(g.stars || 0), 0) / month.length : null;
  return {
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    to: restaurant.alert_email,
    label: window.label,
    average: avg === null ? null : Math.round(avg * 10) / 10,
    stars_total: month.reduce((n, g) => n + Number(g.stars || 0), 0),
    ratings: month.length,
    routed: month.filter((g) => g.routed_to_google).length,
    caught: low.length,
    new_contacts: contacts.filter((c) => inWindow(c.first_seen, window)).length,
    list_size: contacts.length,
    // Only once something was caught: a quiet month keeps the short email.
    ...(low.length ? {
      recovered: recovery.recovered,
      resolved: recovery.resolved,
      tables_saved: recovery.tablesSaved,
      picked_up: recovery.pickedUp,
      pickup_minutes: recovery.pickupMinutes,
      top_issues: recovery.topIssues.map(({ label, count }) => ({ label, count })),
      by_shift: topIssueByPeriod(low, timeZone),
      ...(worstPeriod(low, timeZone) ? { worst_period: worstPeriod(low, timeZone) } : {}),
    } : {}),
    // This month's unhappy guests, checked against every later visit up to
    // now: a recovery in the last week of the month still gets its chance.
    ...(() => {
      const back = returnVisits(ratings, contacts, threshold, (g) => inWindow(g.created_at, window));
      return {
        returning: back.returning,
        ...(back.unhappyTracked ? { unhappy_tracked: back.unhappyTracked, unhappy_returned: back.unhappyReturned } : {}),
      };
    })(),
  };
}

/** Every page of a restaurant's rows for one entity. */
async function allRows(svc, entity, restaurantId) {
  const rows = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const page = await svc.entity(entity).filter(
      { restaurant_id: restaurantId },
      svc.queryOperators ? { limit: 1000, offset, order: 'created_date' } : undefined,
    );
    rows.push(...page);
    if (!svc.queryOperators || page.length < 1000) break;
  }
  return rows;
}

/**
 * The cron job. Production only, like every scheduled job here: staging must
 * never email a real restaurant. Restaurants with no alert email, unpaid or
 * demo rows are left out — deliverReports re-checks the last two anyway.
 */
/**
 * The finance block of the email: the latest confirmed month's ratios, and the
 * insights stored for that same month. No new model call here — the cron runs
 * for every restaurant at once, and the owner already saw these on screen.
 */
export function financeSection(snapshot, insight, targets = null) {
  if (!snapshot) return null;
  const month = String(snapshot.month).slice(0, 10);
  const k = kpis(snapshot);
  const pct = (v) => (v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
  const [y, m] = month.split('-').map(Number);
  return {
    month_label: `${MONTHS[m - 1]} ${y}`,
    rows: [
      ['Revenue', k.revenue == null ? 'n/a' : `$${Math.round(k.revenue).toLocaleString('en-US')}`],
      ['Prime cost (food, bev & labor)', pct(k.prime_cost_pct)],
      ['Labor', pct(k.labor_pct)],
      ['Net margin', pct(k.net_margin)],
      // The owner's own targets, one line each, only where one is set.
      ...targetStatus(k, targets).map((t) => [
        `${t.label} vs your ${pct(t.target)} target`,
        t.on_track ? 'On track' : `${t.direction === 'max' ? 'Over' : 'Under'} by ${(Math.abs(t.gap) * 100).toFixed(1)} pts`,
      ]),
    ],
    insights: insight && String(insight.month).slice(0, 10) === month
      ? (insight.insights || []).map((i) => ({ title: i.title, body: i.body }))
      : [],
  };
}

/**
 * Multi-room owners: the main restaurant's report gains an "All rooms" table
 * (each room's month, plus a total). Every room still gets its own full
 * report too, so nothing a room's email carried (recovery, finance, guest
 * list) is lost. Pure, so it is tested without a database.
 */
export function combineRooms(restaurants, reports) {
  const byId = new Map(restaurants.map((x) => [x.id, x]));
  for (const report of reports) {
    const restaurant = byId.get(report.restaurant_id);
    if (!restaurant || restaurant.parent_restaurant_id) continue;
    const rooms = reports.filter((x) => byId.get(x.restaurant_id)?.parent_restaurant_id === restaurant.id);
    if (!rooms.length) continue;
    const family = [report, ...rooms];
    const ratings = family.reduce((n, x) => n + (x.ratings || 0), 0);
    // From the raw star sums, so the total is exact rather than an average of
    // rounded averages.
    const stars = family.reduce((n, x) => n + (x.stars_total || 0), 0);
    report.rooms = family.map((x) => ({
      name: x.restaurant_name || '(unnamed)', ratings: x.ratings || 0, average: x.average, caught: x.caught || 0, routed: x.routed || 0,
    }));
    report.rooms_total = {
      ratings,
      average: ratings ? Math.round((stars / ratings) * 10) / 10 : null,
      caught: family.reduce((n, x) => n + (x.caught || 0), 0),
      routed: family.reduce((n, x) => n + (x.routed || 0), 0),
    };
  }
  return reports;
}

export async function scheduled(env, now = new Date()) {
  if (!mayRunScheduledWork(env)) return { skipped: 'environment', environment: environmentName(env) };
  const svc = serviceRole(env);
  const window = previousMonth(now);
  const restaurants = (await svc.entity('Restaurant').filter({}))
    .filter((x) => !x.demo && isEntitled(x) && EMAIL_RE.test(String(x.alert_email || '')));

  const reports = [];
  for (const restaurant of restaurants) {
    const [ratings, contacts] = await Promise.all([
      allRows(svc, 'GuestRating', restaurant.id),
      allRows(svc, 'GuestContact', restaurant.id),
    ]);
    /** @type {any} */
    const report = buildReport(restaurant, ratings, contacts, window, env.RESTAURANT_TZ || 'America/Los_Angeles');
    if (hasModule(restaurant, 'finance')) {
      // Isolated: a finance read that fails must not cost the restaurant its
      // guest report.
      try {
        // 13 months: the insight's freshness also depends on the same month last year.
        const recent = await svc.entity('MonthlySnapshot').filter({ restaurant_id: restaurant.id }, { order: '-month', limit: 13 });
        const [snapshot] = recent;
        const [insight] = await svc.entity('CombinedInsight').filter({ restaurant_id: restaurant.id }, { order: '-created_at', limit: 1 });
        const section = financeSection(snapshot, insightIsCurrent(insight, recent, restaurant.finance_targets || null) ? insight : null, restaurant.finance_targets);
        if (section) report.finance = section;
      } catch (error) {
        console.error('monthly-report: finance section skipped for', restaurant.id, error?.message);
      }
    }
    reports.push(report);
  }
  const result = await deliverReports(env, { reports: combineRooms(restaurants, reports), window: window.label });
  return { job: 'monthly-report', month: window.label, restaurants: reports.length, ...result };
}
