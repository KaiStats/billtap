/**
 * ── What this file is allowed to do ──────────────────────────────────────────
 *
 * A service worker is the only cache in the stack that outlives a deploy, an
 * eviction and a `Cache-Control` header. Everything else — Cloudflare's edge,
 * the browser's HTTP cache — takes its instructions from `public/_headers` and
 * obeys them. This does not. A response it stores is served until this file
 * decides otherwise, so every rule here has to agree with the one in _headers
 * or it silently replaces it.
 *
 * It did not agree. `caches.match(request)` first, network only on a miss,
 * applied to everything matching /\.(js|css|png|svg|ico|woff2?|ttf)$/ — which is
 * the hashed bundles AND /analytics.js, /fonts.js and every icon. Those last
 * ones keep their filenames across builds, which is exactly why _headers gives
 * them a day rather than a year. Under cache-first with a hand-written cache
 * name they got forever: once a diner had a copy, no deploy could replace it.
 *
 * That is not hypothetical for this repo. /fonts.js shipped a version that
 * blocked first render for thirteen seconds; the fix landed the same day. A
 * returning phone would have kept the broken one until somebody remembered to
 * edit the string on line 1 of this file.
 *
 * So the split below is by whether the URL is content-addressed, not by file
 * extension:
 *
 *   /assets/*  — Vite writes index-D_aMljtz.js. New content is a new URL, so
 *                cache-first is safe forever and is what makes a repeat visit
 *                instant. Matches `immutable` in _headers.
 *
 *   everything else — stale-while-revalidate: serve the cached copy, fetch a
 *                fresh one in the background for next time. A replaced logo or
 *                a fixed /fonts.js arrives on the second load rather than never.
 *                Matches `max-age=86400, stale-while-revalidate=604800`.
 *
 * ── And a bound on what it keeps ─────────────────────────────────────────────
 *
 * The runtime cache is separate from the precache and capped. Every deploy
 * mints new hashed filenames; under one unbounded cache a phone accumulated
 * every bundle this app has ever shipped, with nothing that ever removed one.
 */

// v5: the precache list changed, and every v4 cache in the wild is an empty
// one left behind by an install that could never finish.
// v6 (1 Dec 2026): v5 caches in the wild can hold the SPA shell stored under a
// bundle's name (see isCacheable). A new version deletes every v5 cache on
// activate, so each phone heals on its next visit.
const VERSION = 'v6';
const PRECACHE = `billtap-precache-${VERSION}`;
const RUNTIME = `billtap-runtime-${VERSION}`;
const CURRENT = new Set([PRECACHE, RUNTIME]);

/**
 * What has to be there when the network is not.
 *
 * `/` is deliberately absent, and used not to be. Navigations are network-first
 * and fall back to /offline.html — the shell was never read back, so precaching
 * it was one request per install that nothing consumed, plus one more URL that
 * could fail. `addAll` is atomic: a single 404 rejects the install and the
 * worker never activates, taking the offline page down with it.
 */
const PRECACHE_URLS = [
  /**
   * `/offline`, not `/offline.html`, because the assets binding 307s the latter
   * and a redirected response is the wrong thing to hold in a precache. The
   * extensionless form is the canonical URL Cloudflare serves the file at.
   */
  '/offline',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon.svg',
];

/**
 * A current build emits 57 files into dist/assets, and a single page fetches a
 * fraction of them — the chunk split in vite.config.js is what makes that true.
 * 150 is comfortably more than one build's worth plus the icons and images, so
 * a deploy evicts the previous build's chunks and nothing the live page is
 * using.
 *
 * Cache API keys come back in insertion order, so trimming from the front drops
 * the oldest, and whatever the current page just fetched is at the back. A miss
 * is a network fetch, not a failure.
 */
const RUNTIME_MAX_ENTRIES = 150;

/** Screens that open from the saved shell when offline; see the navigate branch. */
const APP_SHELL_PATH = /^\/(home|people|spending|add|g\/g_[A-Za-z0-9_-]+)\/?$/;
const APP_SHELL_KEY = '/__app-shell';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PRECACHE).then((cache) => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !CURRENT.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/** Content-addressed output: the filename changes when the bytes do. */
function isImmutable(url) {
  return url.pathname.startsWith('/assets/');
}

/** Things worth holding on to at all. Anything else is network-only. */
function isStatic(url) {
  return /\.(js|css|png|jpe?g|webp|svg|ico|woff2?|ttf)$/.test(url.pathname);
}

/**
 * What a static file's response must say it is. A script that comes back as
 * HTML is the SPA shell answering for a file that was not there.
 */
const EXPECTED_TYPE = [
  [/\.js$/, /javascript/],
  [/\.css$/, /css/],
  [/\.(woff2?|ttf)$/, /font|octet-stream/],
];

/** True when `response` is plainly not the kind of file `url` names. */
function isWrongType(url, response) {
  const type = (response && response.headers.get('content-type')) || '';
  const rule = EXPECTED_TYPE.find(([path]) => path.test(url.pathname));
  return Boolean(rule) && !rule[1].test(type);
}

/**
 * Only complete, same-origin, successful responses of the right type go in a
 * cache.
 *
 * Status alone was the whole check, and the SPA shell is a 200: on 1 Dec 2026
 * a bundle requested mid-deploy came back as index.html, cache-first stored it
 * under /assets/ActivityTab-….js, and every page importing it crashed on that
 * phone from then on. A response whose type does not match its name is never
 * stored.
 *
 * @param {Response} response
 * @param {URL} [url]
 */
function isCacheable(response, url) {
  if (!response || response.status !== 200 || response.type === 'opaque') return false;
  return !(url && isWrongType(url, response));
}

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length <= RUNTIME_MAX_ENTRIES) return;
  await Promise.all(keys.slice(0, keys.length - RUNTIME_MAX_ENTRIES).map((k) => cache.delete(k)));
}

async function store(request, response) {
  if (!isCacheable(response, new URL(request.url))) return;
  const cache = await caches.open(RUNTIME);
  await cache.put(request, response);
  await trim(cache);
}

async function offline() {
  const cached = await caches.match('/offline');
  return cached || new Response('Offline', { status: 503 });
}

/**
 * The runtime copy, or the precached one as a seed.
 *
 * Order matters and a bare `caches.match()` gets it wrong. CacheStorage.match
 * walks the caches in creation order, so the precache — opened first, during
 * install — answers for anything in PRECACHE_URLS forever, and the fresher copy
 * that revalidation just wrote into the runtime cache is never reached. That
 * would have quietly exempted the icons and manifest.json from the very
 * refresh-on-next-load behaviour below, which is the bug this whole file exists
 * to remove.
 */
async function cached(request) {
  const runtime = await caches.open(RUNTIME);
  const hit = (await runtime.match(request)) || (await caches.match(request));
  // A copy whose type does not match its name (stored before isCacheable
  // checked types) is not a hit. Drop it and let the caller ask the network,
  // so a phone heals on its next load rather than waiting for a new version.
  if (hit && isWrongType(new URL(request.url), hit)) {
    await runtime.delete(request).catch(() => {});
    return undefined;
  }
  return hit;
}

/** Cache-first. Correct only where the URL changes with the content. */
async function cacheFirst(request, event) {
  const hit = await cached(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    event.waitUntil(store(request, response.clone()));
    return response;
  } catch {
    return offline();
  }
}

/**
 * Stale-while-revalidate. Fast like cache-first, but self-healing: the copy on
 * disk is always replaced by whatever the network says next, so a bad or
 * outdated unhashed asset survives exactly one more page load.
 */
async function staleWhileRevalidate(request, event) {
  const hit = await cached(request);
  const network = fetch(request)
    .then((response) => {
      event.waitUntil(store(request, response.clone()));
      return response;
    })
    .catch(() => null);

  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  return (await network) || offline();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Anything with a body, or belonging to someone else, is not ours to answer.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Split state, receipts, payments. Never stored, never served from a cache,
  // not even the stale-then-revalidate kind — an old total is worse than none.
  if (url.pathname.startsWith('/api/')) return;

  // This file decides when everything else is replaced, so it must never be
  // answered out of a cache it controls. `updateViaCache: 'none'` on the
  // registration and `no-cache` in _headers say the same thing to the layers
  // below; this says it here.
  if (url.pathname === '/service-worker.js') return;

  if (request.mode === 'navigate') {
    // Network-first: the HTML carries the references to the hashed bundles, so
    // a stale shell is how a browser ends up asking for a chunk that no longer
    // exists. Cached only as the offline fallback.
    //
    // The consumer app's own screens (Home, a group, People, Spending) keep
    // the last shell they were served, so with no signal they still open and
    // show the copy of each group the phone saved (src/pages/Group.jsx). Every
    // other page falls back to /offline as before.
    if (APP_SHELL_PATH.test(url.pathname)) {
      event.respondWith(
        fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(caches.open(RUNTIME).then((c) => c.put(APP_SHELL_KEY, copy)).catch(() => {}));
            }
            return res;
          })
          .catch(async () => (await caches.match(APP_SHELL_KEY)) || offline())
      );
      return;
    }
    event.respondWith(fetch(request).catch(() => offline()));
    return;
  }

  if (!isStatic(url)) return;

  event.respondWith(
    isImmutable(url) ? cacheFirst(request, event) : staleWhileRevalidate(request, event)
  );
});

// ── Push notifications (worker/routes/fn/group-push.js) ─────────────────────
//
// Only ever for a group this phone opted into. The message is encrypted to
// this phone (RFC 8291) and arrives here already decrypted by the browser.
// Opening it goes to the group; links are app-relative only, so a message can
// never send the phone somewhere else.

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch { msg = {}; }
  const url = typeof msg.url === 'string' && /^\/g\/g_[A-Za-z0-9_-]+$/.test(msg.url) ? msg.url : '/home';
  event.waitUntil(self.registration.showNotification(String(msg.title || 'BillTap').slice(0, 80), {
    body: String(msg.body || '').slice(0, 200),
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof msg.tag === 'string' ? msg.tag.slice(0, 64) : undefined,
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/home';
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) {
      if (new URL(c.url).pathname === url && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
