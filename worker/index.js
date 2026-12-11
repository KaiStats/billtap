/**
 * Worker entry point.
 *
 * wrangler.jsonc routes /api/* here first; everything else is served straight
 * from ./dist, with unmatched paths falling back to index.html so the SPA boots
 * on deep links.
 *
 * The route handlers live in worker/routes/*.js as plain modules taking
 * ({request, env}). They keep the Pages Functions signature they were written
 * against; this dispatches to them directly.
 *
 * They must NOT live in a top-level functions/ directory. Base44's repo sync
 * claims that path: it moved all of them into base44/functions/<name>/entry.ts
 * on its own, which broke every import here and registered Cloudflare handlers
 * as Base44 Deno functions. Keep Cloudflare code under worker/.
 */
import { THEME_COLOR, nightCapable, prefersNight, themeForPath } from '../shared/theme.js';
import { onRequestPost as restaurantLead } from './routes/restaurant-lead.js';
import { onRequestPost as waitlist } from './routes/waitlist.js';
import { onRequestPost as ratingAlert } from './routes/rating-alert.js';
import { onRequestPost as createCheckout } from './routes/create-checkout.js';
import { onRequestPost as billingPortal } from './routes/billing-portal.js';
import { onRequestPost as verifyCheckout } from './routes/verify-checkout.js';
import { onRequestPost as createProCheckout } from './routes/create-pro-checkout.js';
import { onRequestPost as stripeWebhook } from './routes/stripe-webhook.js';
import { onRequestPost as deleteAccount } from './routes/delete-account.js';
import { onRequestPost as invokeFunction } from './routes/functions.js';
import { onRequestPost as monthlyReport, scheduled as sendMonthlyReports } from './routes/monthly-report.js';
import { onRequestPost as scanReceipt } from './routes/scan-receipt.js';
import { onRequestGet as health } from './routes/health.js';
import { onRequestGet as restaurantSitemap } from './routes/restaurant-sitemap.js';
import { onRequestGet as errorLog } from './routes/error-log.js';
import { scheduled as nightlyBackup } from './routes/nightly-backup.js';
import { scheduled as applyRetention } from './routes/retention.js';
import { scheduled as reconcileBilling } from './routes/reconcile-billing.js';
import { sendGroupReminders } from './routes/fn/group-reminders.js';
import { rateLimit } from './lib/rate-limit.js';
import { assertEnvironmentIsolated } from './lib/environment.js';
import { errorResponse, requestId } from './lib/errors.js';
import { reportError } from './lib/report.js';
import { withCheckIn } from './lib/cron-monitor.js';

/** Where the app's own functions answer. */
const FN_PREFIX = '/api/fn/';

/**
 * The schedule that runs the retention pass rather than the backup.
 *
 * Must match an entry in wrangler.jsonc's triggers.crons exactly — Cloudflare
 * hands the scheduled handler the schedule string it fired for, and a typo here
 * means the retention job never runs while the backup quietly runs twice.
 * worker/index.test.mjs checks the two against each other.
 */
export const RETENTION_CRON = '30 9 * * *';
/**
 * Its own invocation, like the other two, for the same subrequest-budget
 * reason — this one makes an API call per subscribed restaurant. 10:00, after
 * the backup and the retention pass, so a plan change is never the reason a
 * night's snapshot differs from the row it was taken from.
 */
export const RECONCILE_CRON = '0 10 * * *';
/**
 * The month-end report, on the 1st at 10:15 — after the night's three jobs, so
 * it counts a month whose ratings are already backed up and reconciled.
 */
export const MONTHLY_REPORT_CRON = '15 10 1 * *';

/**
 * Weekly group reminders (worker/routes/fn/group-reminders.js). Daily, because
 * each group picks its own weekday; the job sends only to groups whose day it
 * is. 16:00 UTC is the same calendar day across the US, 8 or 9 in the morning
 * Pacific, and well clear of the 09:00-10:15 jobs.
 */
export const GROUP_REMINDER_CRON = '0 16 * * *';

/** The nightly backup: the first entry in triggers.crons, and the default branch below. */
export const BACKUP_CRON = '0 9 * * *';

/** POST-only endpoints owned by this app. */
const POST_ROUTES = {
  '/api/restaurant-lead': restaurantLead,
  // The landing page's consumer sign-up. See routes/waitlist.js: the form has
  // been reporting an error to every visitor since the Base44 SDK was removed.
  '/api/waitlist': waitlist,
  '/api/rating-alert': ratingAlert,
  '/api/create-checkout': createCheckout,
  // Stripe-hosted page where an owner cancels or updates their card.
  '/api/billing-portal': billingPortal,
  '/api/verify-checkout': verifyCheckout,
  // Consumer Pro. Authenticated, unlike the restaurant one above -- the plan
  // attaches to a person, so who it is for must come from a verified session.
  '/api/create-pro-checkout': createProCheckout,
  /**
   * Stripe telling us what happened, for both products.
   *
   * Not rate limited and not authenticated, because Stripe is neither: it
   * retries with backoff for days and carries no credential this app issued.
   * The HMAC on every delivery is the control -- see the route.
   */
  '/api/stripe-webhook': stripeWebhook,
  '/api/delete-account': deleteAccount,
  '/api/monthly-report': monthlyReport,
  // The receipt parse, straight to the model. See routes/scan-receipt.js for
  // why it no longer goes through Base44.
  '/api/scan-receipt': scanReceipt,
};

const json = (data, status) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/**
 * Every path the SPA actually renders. Keep in sync with the <Route> table in
 * src/App.jsx.
 *
 * Anything outside this list is a genuine miss. The assets binding still hands
 * back index.html — that is what not_found_handling: "single-page-application"
 * is for, and the QR deep links depend on it — but it does so with a 200, which
 * Search Console reports as a Soft 404 and which tells crawlers every typo is a
 * real page. Serving the same shell with a 404 status keeps the SPA booting
 * while being honest about what was found.
 */
const SPA_ROUTES = new Set([
  '/',
  '/about',
  '/blog',
  '/changelog',
  '/claim',
  '/restaurants',
  '/privacy',
  '/terms',
  '/security',
  '/icon-generator',
  // Internal component reference (src/pages/DesignSystem.jsx); noindex and
  // disallowed in robots.txt like the icon generator.
  '/design-system',
  // Internal design concepts (Dec 2026 review), noindex and disallowed in robots.txt.
  '/concepts/a',
  '/concepts/b',
  '/concepts/c',
  '/concepts/d',
  '/login',
  '/register',
  // Both redirect to /login now — there is no password to reset. They stay
  // listed because they are in Base44's old emails and in people's history, and
  // an unlisted path is served with a 404 status: the app would still boot and
  // still redirect, but the response would report itself as not found to
  // anybody watching, including crawlers.
  '/forgot-password',
  '/reset-password',
  '/home',
  '/new-receipt',
  '/dashboard',
  '/session-host',
  '/receipt-detail',
  '/profile',
  '/restaurant-dashboard',
  '/restaurant-dashboard/recovery',
  '/restaurant-dashboard/activity',
  '/restaurant-dashboard/finance',
  '/restaurant-dashboard/reports',
  '/restaurant-dashboard/locations',
  '/restaurant-dashboard/settings',
  // Both were routed in src/App.jsx but missing here, so they booted while
  // answering 404. Caught by the App.jsx drift test in index.test.mjs.
  '/reminders',
  '/flyer',
  // Listed for the same reason as everything else here — an unlisted path is
  // served with a 404 status, so the screen would boot and work while
  // reporting itself as missing. It carries noindex of its own; being a real
  // route and being crawlable are different questions.
  '/new',
  // Groups. /groups now redirects to /home in the app (one consumer app);
  // /g/<id> is in DYNAMIC_ROUTES below. /add picks a group for a new expense.
  '/groups',
  '/add',
  // Everyone you share groups with (src/pages/People.jsx).
  '/people',
  '/activity',
  // Your share of everything, over time (src/pages/Spending.jsx).
  '/spending',
]);

/**
 * Per-table guest links from the QR tents: /r/<slug>, and /r/<slug>/rate.
 *
 * The second is the pay-first entrance. A counter-service room never presents
 * a check, so there is no "I've paid" for the rating to hang off — the code
 * goes on the cup, the bag, the number tent or the receipt footer instead, and
 * it has to land on a screen that opens with the question rather than with a
 * button that photographs a bill. See src/pages/TableEntry.jsx and migration
 * 0026.
 *
 * Listed here for the reason everything in SPA_ROUTES is: an unlisted path is
 * served with a 404 status. The screen would boot and work while telling every
 * crawler — and every link preview — that the address printed on a thousand
 * coffee cups does not exist.
 */
const DYNAMIC_ROUTES = [/^\/r\/[^/]+$/, /^\/r\/[^/]+\/rate$/, /^\/g\/g_[A-Za-z0-9_-]{16,32}$/];

/**
 * The prefix a batch of printed cards used by mistake — see the redirect below.
 *
 * A slug is required. Bare `/f` and `/f/` match nothing here and go on 404ing,
 * which is right: there is no card that says just `/f`, so a request for one is
 * a crawler or a typo, and answering it with a redirect to `/r/` would invent a
 * destination nobody printed.
 *
 * Case-insensitive, and the slug is lowercased on the way out. LEGACY_REDIRECTS
 * already exists because capitalised paths reached this app in the wild, and a
 * printed card is read by more things than a browser — a QR decoder, an OCR, a
 * person typing it off a flyer, an SMS client that title-cases what it thinks
 * is a sentence. `/F/Slug` used to 404 outright, and getting past that only
 * to hand `/r/Slug` to a slug lookup that is byte-exact would have moved
 * the dead end rather than removed it: slugify() guarantees every stored slug is
 * lowercase, so anything else cannot match a row.
 */
const PRINT_PREFIX_REDIRECT = /^\/f\/([^/]+)\/?$/i;

/**
 * Real HTML files that are not SPA routes and must pass through untouched.
 *
 * Both spellings, and the second one is why the app had no service worker at
 * all. Cloudflare's assets binding strips `.html`, so `/offline.html` answers
 * 307 to `/offline` — and `/offline` was in none of the known-route sets, so
 * the block at the bottom of this file did what it does to any unrecognised
 * path and rewrote the binding's perfectly good 200 into a 404.
 *
 * The page itself was always there and always correct. But the service worker
 * precaches it, `cache.addAll` is atomic, and one 404 rejects the whole install
 * — so the worker never activated. No offline fallback, no runtime caching, and
 * no installable PWA, because Chrome requires an active worker with a fetch
 * handler before it will offer "Add to Home Screen". Measured in production:
 * `navigator.serviceWorker.getRegistrations()` returned zero and
 * `billtap-precache-v4` existed but was empty — the cache opened, the addAll
 * rejected, and nothing was ever put in it.
 *
 * The comment in public/service-worker.js predicted this exactly: "addAll is
 * atomic: a single 404 rejects the install and the worker never activates,
 * taking the offline page down with it."
 */
const STATIC_HTML = new Set(['/offline.html', '/offline']);

/**
 * Routes with a prerendered snapshot, written by scripts/prerender.mjs during
 * `npm run build:static`.
 *
 * Serving these means a crawler's first fetch contains the actual copy, headings
 * and metadata instead of an empty <div id="root">. Absent — after a plain
 * `npm run build` — every route falls through to the SPA shell and the site
 * works exactly as before, just without the head start.
 */
export const PRERENDERED = {
  '/': '/index-prerendered.html',
  '/restaurants': '/restaurants.html',
  '/about': '/about.html',
  '/blog': '/blog.html',
  '/blog/podium-alternative': '/blog-podium-alternative.html',
  '/blog/qr-without-pos-change': '/blog-qr-without-pos-change.html',
  '/blog/catch-1-star-early': '/blog-catch-1-star-early.html',
  '/blog/cost-of-one-lost-regular': '/blog-cost-of-one-lost-regular.html',
  '/blog/faster-checkout-more-turns': '/blog-faster-checkout-more-turns.html',
  '/new-restaurants': '/new-restaurants.html',
  '/guest-recovery-audit': '/guest-recovery-audit.html',
  '/changelog': '/changelog.html',
  '/privacy': '/privacy.html',
  '/terms': '/terms.html',
  '/security': '/security.html',
};

/**
 * The snapshots are reachable at their own .html paths, which would be
 * duplicate content — two URLs, identical page. The canonical tag inside each
 * one already points at the clean route; this makes it a redirect as well so
 * crawlers never have to reconcile the two.
 */
const PRERENDERED_ALIASES = Object.fromEntries(
  Object.entries(PRERENDERED).map(([route, file]) => [file, route]),
);

/**
 * Legacy capitalised paths. App.jsx redirects these client-side too, but a 301
 * at the edge consolidates link equity and saves a render.
 */
/**
 * Headers that only work when sent as real headers.
 *
 * index.html carries a <meta http-equiv="Content-Security-Policy">, but browsers
 * ignore frame-ancestors delivered that way — it logs a console warning and the
 * site stays framable. Clickjacking protection has to come from a header, so it
 * is set here for HTML responses.
 *
 * Deliberately not touching the resource directives (script-src, img-src, ...).
 * Those already work from the meta tag, and a header CSP would intersect with
 * it, where one mistake silently blocks the Base44 data layer or the pixels.
 */
const HTML_SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  /**
   * Permissions-Policy has exactly the frame-ancestors problem described above,
   * and index.html has been carrying it as a <meta http-equiv> the whole time.
   *
   * No browser reads Permissions-Policy from a meta tag — it is defined as a
   * response header and only ever parsed as one. So the camera, microphone and
   * geolocation locks the app believed it had were not applied on any request
   * ever served. Unlike the CSP next to it, nothing warned: the tag is simply
   * ignored, and a scanner reading the HTML reports it as present.
   *
   * The value is a superset of the meta's. This app calls neither getUserMedia
   * nor the geolocation API anywhere in src/ — verified, not assumed — so
   * denying them costs nothing and means a future dependency cannot quietly
   * start asking a diner for their camera at a restaurant table.
   */
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  /**
   * HTTP Strict Transport Security.
   *
   * Without it, the first request of a session is the one that is not
   * protected: somebody types billtap.app, the browser tries http://, and
   * anything between them and Cloudflare gets to answer first. On a
   * restaurant's shared wifi — which is where this product is used, by people
   * who have never visited before and are typing the domain off a table tent —
   * that is the realistic attack, not a certificate forgery.
   *
   * Two years, subdomains included, and preload NOT requested. The omission is
   * the deliberate part: `preload` gets the domain baked into browser binaries
   * and is slow and awkward to reverse, while max-age simply expires. This is
   * reversible by removing the line and waiting, which is the property worth
   * keeping while the app is still moving.
   *
   * Safe here because the site is Cloudflare-fronted and HTTPS-only already;
   * nothing is served over plain HTTP that this would break. Set on HTML
   * responses, which is where a browser first learns the policy.
   */
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

/** Returns a copy of `response` with the HTML security headers applied. */
/**
 * The consumer app's pages are painted bright (shared/theme.js). index.html
 * ships with class="dark" so every other page paints right before React
 * mounts; for a bright page that would be a navy flash on every cold load, and
 * a cold load from a shared group link or a split QR is how most people arrive.
 * So the class and the browser-chrome colour are swapped here, on the way out.
 *
 * A plain text replace: the shell is a few kilobytes, and the match is on the
 * exact markup, so a page whose shell changes shape fails safe (stays dark,
 * which RouteTheme then corrects) rather than half-rewritten. The ETag goes,
 * because one asset now has two bodies; a 304 against the wrong one would
 * bring the flash back.
 */
export async function withPageTheme(response, route, request = null) {
  if (themeForPath(route) !== 'bright' || response.status !== 200) return response;
  // The person's dark-theme choice, on the pages that have one (shared/theme.js).
  const consumer = nightCapable(route);
  const night = consumer && prefersNight(request?.headers?.get('cookie'));
  // "consumer" carries the redesign's light values (.bright.consumer): the
  // consumer app only, never the owner app or the guest flow at a restaurant.
  const cls = ['bright', consumer && 'consumer', night && 'night'].filter(Boolean).join(' ');
  const html = await response.text();
  const body = html
    .replace('<html lang="en" class="dark">', `<html lang="en" class="${cls}">`)
    .replace(`<meta name="theme-color" content="${THEME_COLOR.dark}" />`, `<meta name="theme-color" content="${night ? THEME_COLOR.night : THEME_COLOR.bright}" />`);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  // Two bodies for one URL on these pages, by cookie: never let anything in
  // between hand one person's theme to another.
  if (nightCapable(route)) headers.append('Vary', 'Cookie');
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

function withSecurityHeaders(response, status = response.status) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(HTML_SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, { status, statusText: response.statusText, headers });
}

const LEGACY_REDIRECTS = {
  '/About': '/about',
  '/Blog': '/blog',
  '/Changelog': '/changelog',
  '/Claim': '/claim',
  '/Restaurants': '/restaurants',
  '/Home': '/home',
  '/NewReceipt': '/new-receipt',
  '/Dashboard': '/dashboard',
  '/SessionHost': '/session-host',
  '/ReceiptDetail': '/receipt-detail',
  '/Profile': '/profile',
  // The consumer page moved to / on 20 Nov 2026 (Home + Social). Old links,
  // QR codes and search results keep working; the browser keeps any #pricing.
  '/split-bills': '/',
  '/split-bills/new': '/',
};

export default {
  /**
   * Cron entry point. wrangler.jsonc's triggers.crons decides when.
   *
   * The backup lives here rather than in base44/functions because Base44 blocks
   * backend functions on this app's plan — a nightly job there would never run,
   * which is part of why the previous one had not.
   */
  async scheduled(event, env, ctx) {
    /**
     * One job per invocation, dispatched on which schedule fired.
     *
     * They both used to run from the 09:00 firing, back to back through
     * waitUntil. That is one Worker invocation, and a Worker invocation has one
     * subrequest budget — so the two jobs were spending from the same pot. Both
     * spend in bulk: the backup pages every entity, and the retention pass does
     * a write and a storage delete per session plus the orphan sweep. Whichever
     * ran second would be the one that ran out, at 09:00, with nobody watching.
     *
     * Separate schedules in wrangler.jsonc give them separate invocations and
     * separate budgets. 09:00 backup, 09:30 retention — in that order so a
     * restore taken from the night's snapshot holds the data as it was before
     * the guest names were removed.
     *
     * An unrecognised cron runs the backup. A schedule added to wrangler.jsonc
     * and not wired up here should not silently do nothing, and the backup is
     * the safe thing to do twice.
     */
    if (event?.cron === MONTHLY_REPORT_CRON) {
      ctx.waitUntil(
        withCheckIn(env, { slug: 'monthly-report', schedule: MONTHLY_REPORT_CRON }, () => sendMonthlyReports(env))
          .then((summary) => {
            console.log(JSON.stringify({ at: new Date().toISOString(), ...summary }));
          })
          .catch((error) => {
            console.error(JSON.stringify({
              at: new Date().toISOString(), job: 'monthly-report', level: 'error', message: error?.message || String(error),
            }));
            reportError(env, ctx, error, { id: requestId(), route: 'cron/monthly-report' });
          }),
      );
      return;
    }

    if (event?.cron === GROUP_REMINDER_CRON) {
      ctx.waitUntil(
        withCheckIn(env, { slug: 'group-reminders', schedule: GROUP_REMINDER_CRON }, () => sendGroupReminders(env))
          .then((summary) => {
            console.log(JSON.stringify({ at: new Date().toISOString(), ...summary }));
          })
          .catch((error) => {
            console.error(JSON.stringify({
              at: new Date().toISOString(), job: 'group-reminders', level: 'error', message: error?.message || String(error),
            }));
            reportError(env, ctx, error, { id: requestId(), route: 'cron/group-reminders' });
          }),
      );
      return;
    }

    if (event?.cron === RECONCILE_CRON) {
      ctx.waitUntil(
        withCheckIn(env, { slug: 'reconcile-billing', schedule: RECONCILE_CRON }, () => reconcileBilling(env))
          .then((summary) => {
            console.log(JSON.stringify({ at: new Date().toISOString(), ...summary }));
          })
          .catch((error) => {
            console.error(JSON.stringify({
              at: new Date().toISOString(), job: 'reconcile-billing', level: 'error', message: error.message,
            }));
            reportError(env, ctx, error, { id: requestId(), route: 'cron/reconcile-billing' });
          }),
      );
      return;
    }

    if (event?.cron === RETENTION_CRON) {
      ctx.waitUntil(
        withCheckIn(env, { slug: 'retention', schedule: RETENTION_CRON }, () => applyRetention(env))
          .then((summary) => {
            console.log(JSON.stringify({ at: new Date().toISOString(), job: 'retention', ...summary }));
          })
          .catch((error) => {
            // Logged, never rethrown. An exception out of a scheduled handler
            // marks the whole invocation failed, and the useful half of that
            // signal is already in this line.
            console.error(JSON.stringify({
              at: new Date().toISOString(),
              job: 'retention',
              level: 'error',
              message: error?.message || String(error),
            }));
            reportError(env, ctx, error, { id: requestId(), route: 'cron/retention' });
          }),
      );
      return;
    }

    /**
     * The backup, and the reason its failure has to leave this Worker.
     *
     * It throws on purpose — an unconfigured or partial backup must mark the
     * invocation failed rather than report success. But "the invocation is
     * marked failed" is a number on a Cloudflare dashboard nobody opens at
     * 09:00, and the moment it matters is Incident 3, where the first question
     * is how old the last good snapshot is. A backup that has been failing for
     * three weeks and a backup that ran last night look identical from here.
     *
     * So the same reporter the request path uses (worker/lib/report.js, added
     * for exactly this class of invisible failure) is given the exception
     * before it is rethrown. Still a no-op without a DSN, still incapable of
     * failing anything: the rethrow below happens either way.
     */
    ctx.waitUntil(
      withCheckIn(env, { slug: 'nightly-backup', schedule: BACKUP_CRON }, () => nightlyBackup(env)).catch((error) => {
        reportError(env, ctx, error, { id: requestId(), route: 'cron/nightly-backup' });
        throw error;
      }),
    );
  },

  /**
   * `ctx` is here for waitUntil, which the audit trail needs.
   *
   * worker/lib/audit.js must never make the caller wait on a bookkeeping write
   * and must never fail an action by failing to record it — see the header
   * there. Without a ctx to hand it, every audited action would either block on
   * the insert or drop it.
   */
  async fetch(request, env, ctx) {
    /**
     * The outermost boundary, and it did not exist.
     *
     * Everything below this line was individually careful — the environment
     * check has a catch, the POST table has a catch, invokeFunction has a catch
     * — and nothing caught the gaps between them. `new URL(request.url)`,
     * `rateLimit`, `Response.redirect` on a malformed target, and every
     * `env.ASSETS.fetch` call sat outside all of it, so a throw from any of
     * them left the Worker entirely.
     *
     * What a caller gets then is Cloudflare's 1101 page: no message, no request
     * id, no structured log line, and — since Layer 12 — no Sentry event
     * either, because every one of those is produced by errorResponse and
     * errorResponse is what never ran. The most important failure in the
     * application was the one it could say least about.
     *
     * One try, wrapping the whole handler, is the fix. Every inner catch stays:
     * they produce better messages than this can, and this is the floor rather
     * than the plan.
     */
    const outerId = requestId();
    try {
      return await serve(request, env, ctx, outerId);
    } catch (error) {
      return errorResponse(error, {
        id: outerId,
        route: `unhandled ${new URL(request.url).pathname}`,
        env,
        ctx,
        request,
      });
    }
  },
};

/**
 * The handler proper. Split out so the boundary above is one unmissable line
 * rather than an indentation change across four hundred lines of routing.
 */
/**
 * /assets/* — Vite's content-hashed bundles — with a real 404 for a missing one.
 *
 * ── What happened (1 Dec 2026) ─────────────────────────────────────────────
 *
 * /assets/* used to skip the Worker (run_worker_first "!/assets/*") to save an
 * invocation per file. With not_found_handling "single-page-application", a
 * request for a bundle that did not exist came back as index.html with a 200,
 * and public/_headers gives every /assets/* response
 * "Cache-Control: public, max-age=31536000, immutable". During a deploy, a
 * page from the new version can ask for a new bundle from an edge still
 * serving the old one, for a few seconds. One such request cached the SPA shell
 * at Cloudflare's edge as /assets/ActivityTab-D3JrCEMl.js for a year, and the
 * service worker cached it on phones forever. Every page importing that file
 * (the restaurant table page, every group, Spending) showed "Something went
 * wrong" until the cache was purged.
 *
 * Now: a real file passes through untouched, with its own headers. The SPA
 * shell can never answer for /assets/*: it becomes a 404 marked no-store, so
 * neither the edge nor a phone keeps it and the next request, after the
 * rollout settles, gets the real file. One Worker invocation per bundle is the
 * price; an outage that outlives the deploy by a year is the alternative.
 *
 * @param {Request} request
 * @param {any} env
 */
const IMMUTABLE = 'public, max-age=31536000, immutable';

async function serveHashedAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const type = response.headers.get('content-type') || '';
  if (response.status === 200 && !type.includes('text/html')) {
    // Set here, not only in public/_headers: Cloudflare's docs do not promise
    // that _headers rules reach a response the Worker returns, and a bundle
    // without its year-long header is re-downloaded on every visit.
    const out = new Response(response.body, response);
    out.headers.set('Cache-Control', IMMUTABLE);
    return out;
  }
  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function serve(request, env, ctx, outerId) {
    // Hashed bundles first: they need nothing below, not even the environment
    // check, and a page that cannot load its code is the worst outcome here.
    const assetPath = new URL(request.url).pathname;
    if (assetPath.startsWith('/assets/')) return serveHashedAsset(request, env);

    // Before anything else: is this deployment allowed to touch the database it
    // has been handed? A non-production environment carrying production's app
    // id stops here rather than serving, because the alternative is a developer
    // writing rows into a live restaurant's bills and finding out later.
    //
    // Checked per request rather than at module load: a Worker that throws
    // while loading returns a 1101 with no message and nothing useful in the
    // logs, and the whole value of this check is the sentence it prints.
    try {
      assertEnvironmentIsolated(env);
    } catch (error) {
      console.error(`environment misconfigured: ${error?.message}`);
      return json({ error: 'Service misconfigured', detail: error?.message }, 500);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // Rate limiting runs first, before anything can short-circuit past it.
    //
    // It used to sit below the proxy branch, which returns for every
    // /api/apps/** path — so Base44's own auth endpoints, forwarded through
    // that proxy, were never checked. reset-password-request sends an email to
    // whatever address it is given and /auth/login is a password oracle; both
    // were unmetered. Returns null and lets the request through when the
    // binding is absent or the check itself throws, so this can only ever cost
    // an attacker, never a diner. See worker/lib/rate-limit.js.
    if (path.startsWith('/api/')) {
      const limited = await rateLimit(request, env, path);
      if (limited) return limited;
    }

    /**
     * The one URL an uptime monitor can be pointed at.
     *
     * Above the function dispatch and outside the POST tables because it is the
     * only GET under /api/, and before anything that touches the database
     * because a check that needs the database to answer cannot report that the
     * database is down.
     *
     * Left out of the rate limiter's list on purpose: a monitor polling every
     * thirty seconds is 2 requests a minute against a 60 budget, but every
     * monitor in the world shares a handful of source addresses, and an
     * availability check that reports 429 during an incident is worse than no
     * check. The shallow answer costs no subrequests, which is what makes that
     * safe; ?deep=1 costs one and is not what a monitor should poll.
     */
    if (path === '/api/health') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      return health({ request, env });
    }

    /**
     * The customers' pages, for crawlers only.
     *
     * Not under /api/, because a sitemap has to sit at a real path a crawler
     * will accept and robots.txt points at this URL directly. Above the rate
     * limiter for the same reason /api/health is: Googlebot arriving on its
     * own schedule is exactly the traffic a per-address limit would refuse,
     * and the route is edge-cached for an hour so a flood costs one read.
     */
    if (path === '/sitemap-restaurants.xml') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      return restaurantSitemap({ env });
    }

    /**
     * The error log, read back. Guarded by its own secret and 404 without one —
     * see routes/error-log.js for why it is 404 rather than 401.
     *
     * Above the rate limiter's reach for the same reason /api/health is: an
     * on-call engineer paging through failures during an incident is exactly
     * the traffic a per-address limit would refuse.
     */
    if (path === '/api/error-log') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
      return errorLog({ request, env });
    }

    // There was a proxy here forwarding /api/apps/** to Base44, because the SDK
    // was built with serverUrl: '' and issued every entity, auth and function
    // call same-origin under that prefix. Nothing in the browser speaks to
    // Base44 any more, so the prefix is gone and those paths 404 as JSON like
    // any other unmatched /api/ path.

    // The app's functions. These were Base44 backend functions until Base44
    // blocked them on this app's plan, at which point every one of them
    // answered "Functions are blocked" and no core operation worked.
    // src/api/functions.js is what calls them.
    if (path.startsWith(FN_PREFIX)) {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const name = path.slice(FN_PREFIX.length);
      // No slashes: the name indexes a handler table, not a filesystem.
      if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) return json({ error: 'Not found' }, 404);
      return invokeFunction({ request, env, ctx, name });
    }

    const handler = POST_ROUTES[path];
    if (handler) {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      // These handlers predate the error layer and each has its own catch. The
      // wrapper is here for what they do not catch — a throw during parsing, an
      // exhausted subrequest budget — which previously surfaced as Cloudflare's
      // own 1101 page: no message, no id, nothing to search for.
      // The id minted by the boundary above, not a second one. A request that
      // fails has exactly one identifier whether it failed inside a handler or
      // in the routing between them — otherwise the number a caller reads out
      // depends on where it broke, which is the one thing they cannot know.
      const id = outerId;
      try {
        const response = await handler({ request, env, ctx, requestId: id });
        const headers = new Headers(response.headers);
        headers.set('X-Request-Id', id);
        return new Response(response.body, { status: response.status, headers });
      } catch (error) {
        return errorResponse(error, { id, route: path, env, ctx, request });
      }
    }

    // An unmatched /api/* path must 404 as JSON. Falling through to the assets
    // binding would hand back index.html and turn a typo into a parse error.
    if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404);

    const legacy = LEGACY_REDIRECTS[path] || PRERENDERED_ALIASES[path];
    if (legacy) {
      return Response.redirect(new URL(legacy + url.search, url.origin).toString(), 301);
    }

    /**
     * Table tents that went to print with the wrong prefix.
     *
     * ── What happened ─────────────────────────────────────────────────────
     *
     * Cards and flyers were printed carrying `billtap.app/f/<slug>`. This app
     * has only ever served the `/r/` prefix — the routes in src/App.jsx, the
     * patterns in DYNAMIC_ROUTES above, and nothing anywhere in the repo has
     * ever emitted an `/f/` URL. So every one of those printed codes fell through
     * to the SPA shell, missed the known-route check below, and came back 404.
     * Not degraded: dead, since the first piece came off the press.
     *
     * The slug on the cards is correct. Only the letter in front of it is
     * wrong, which is why nothing needs reprinting.
     *
     * ── Why a redirect and not a second route ─────────────────────────────
     *
     * Adding `/f/:slug` alongside `/r/:slug` would be fewer moving parts and
     * it is the wrong shape. `/r/<slug>` is where the slug gets resolved and
     * the session gets attributed to the restaurant, and that attribution is
     * what drives contact capture, review routing and the low-rating alert.
     * Two URLs for one screen means two paths into that, and the second one
     * only exists because of a printing error. A 301 keeps one canonical
     * guest page and lets the wrong cards point at it.
     *
     * Handled at the edge rather than only in the client because the assets
     * binding answers before React does — the SPA route added alongside this
     * covers the dev server and in-app navigation, where nothing sits in
     * front of the app.
     *
     * The query string is carried across. Anything a card or a campaign hangs
     * on the end — `?table=12`, a utm — belongs to the page being redirected
     * to, and dropping it silently would lose whatever it was for.
     */
    const printed = path.match(PRINT_PREFIX_REDIRECT);
    if (printed) {
      return Response.redirect(
        new URL(`/r/${printed[1].toLowerCase()}${url.search}`, url.origin).toString(),
        301,
      );
    }

    // Treat /about/ and /about as the same route.
    const route = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

    // Prefer the prerendered snapshot when one was built for this route.
    const snapshot = PRERENDERED[route];
    if (snapshot && request.method === 'GET') {
      // Ask for the snapshot WITHOUT its .html extension.
      //
      // The assets binding runs html_handling, which redirects "/foo.html" to
      // "/foo" and serves foo.html for "/foo". Requesting the extension gets a
      // 301, not the file — this check then fails and the route silently falls
      // through to the SPA shell.
      //
      // That is invisible on every route except the root, because html_handling
      // maps "/restaurants" to restaurants.html by itself. "/" maps to
      // index.html, the shell, so the root snapshot was never reachable and /
      // shipped unprerendered while every other route looked fine.
      //
      // When the snapshot is absent the binding answers with the SPA shell
      // anyway (not_found_handling), which is precisely the fallback we want —
      // so this one call still covers both cases.
      const assetPath = snapshot.replace(/\.html$/, '');
      const hit = await env.ASSETS.fetch(new Request(new URL(assetPath, url.origin), request));
      if (hit.status === 200) return withSecurityHeaders(hit);
    }
    const known =
      SPA_ROUTES.has(route) ||
      STATIC_HTML.has(route) ||
      DYNAMIC_ROUTES.some((re) => re.test(route));

    const response = await env.ASSETS.fetch(request);

    // Only rewrite the status when the assets binding fell back to the SPA
    // shell for a path we do not serve. Real files — hashed bundles, icons,
    // robots.txt, sitemap.xml — come back with their own content type and are
    // passed through untouched.
    const isHtml = (response.headers.get('content-type') || '').includes('text/html');
    if (!isHtml) return response;

    // Unknown route: the assets binding fell back to the SPA shell with a 200.
    // Same body, honest status.
    if (!known && response.status === 200) return withSecurityHeaders(response, 404);

    return withSecurityHeaders(await withPageTheme(response, route, request));
}
