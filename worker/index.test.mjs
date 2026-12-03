/**
 * Routing contract for the Worker.
 *
 *   npm test
 *
 * The point of this file is drift: SPA_ROUTES in index.js has to stay in sync
 * with the <Route> table in src/App.jsx. Add a page there and forget here and
 * the new page starts serving 404s to Google while still looking fine in a
 * browser — which is exactly the kind of bug nobody notices for a month.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import worker, { PRERENDERED } from './index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Page routes an exclusion pattern must never swallow. */
const SPA_ROUTE_SAMPLE = ['/', '/restaurants', '/about', '/blog', '/privacy', '/terms', '/r/abc'];

/**
 * Minimal JSONC reader — strips comments without mangling the // inside string
 * values. Not a general parser; sufficient for wrangler.jsonc.
 */
function readJsonc(path) {
  const src = readFileSync(path, 'utf8');
  let out = '';
  let inString = false;
  let inLine = false;
  let inBlock = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const next = src[i + 1];

    if (inLine) {
      if (c === '\n') { inLine = false; out += c; }
      continue;
    }
    if (inBlock) {
      if (c === '*' && next === '/') { inBlock = false; i++; }
      continue;
    }
    if (inString) {
      if (c === '\\') { out += c + (next ?? ''); i++; continue; }
      if (c === '"') inString = false;
      out += c;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && next === '/') { inLine = true; i++; continue; }
    if (c === '/' && next === '*') { inBlock = true; i++; continue; }
    out += c;
  }
  return JSON.parse(out);
}

const html = (body = '<!doctype html><html>shell</html>') =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

const file = (type, body) =>
  new Response(body, { status: 200, headers: { 'content-type': type } });

/**
 * Stands in for the Cloudflare assets binding, including its SPA fallback.
 * `prerendered` controls whether the build produced static snapshots, so both
 * `npm run build` and `npm run build:static` are covered.
 */
function makeEnv({ prerendered = true } = {}) {
  const SNAPSHOTS = new Set([
    '/index-prerendered.html',
    '/restaurants.html',
    '/about.html',
    '/blog.html',
    '/changelog.html',
    '/privacy.html',
    '/terms.html',
  ]);
  return {
    // A named environment with its own app id. The Worker refuses to serve
    // without one now — see worker/lib/environment.js — because the only
    // sensible default for an unset BASE44_APP_ID would have been production's.
    ENVIRONMENT: 'development',
    BASE44_APP_ID: 'test_app_dev',
    PRODUCTION_APP_ID: 'test_app_prod',
    ASSETS: {
      fetch: (request) => {
        const path = new URL(request.url).pathname;

        // Model Cloudflare's html_handling, which is what made the root
        // snapshot unreachable in production: a request carrying ".html" is
        // redirected to the extensionless form, and the extensionless form is
        // what actually serves the file. Asking for "/index-prerendered.html"
        // gets a 301, not the document.
        if (SNAPSHOTS.has(path)) {
          return new Response(null, {
            status: 301,
            headers: { location: path.replace(/\.html$/, '') },
          });
        }
        if (SNAPSHOTS.has(`${path}.html`)) {
          return prerendered ? html(`<html>prerendered ${path}.html</html>`) : html();
        }

        switch (path) {
          case '/robots.txt': return file('text/plain', 'User-agent: *');
          case '/sitemap.xml': return file('application/xml', '<urlset/>');
          case '/assets/app-abc123.js': return file('application/javascript', '');
          case '/icons/icon-512.png': return file('image/png', '');
          case '/offline.html': return html('<html>offline</html>');
          default: return html(); // not_found_handling: single-page-application
        }
      },
    },
  };
}

const env = makeEnv();

const get = (path, e = env) => worker.fetch(new Request(`https://billtap.app${path}`), e);

test('serves the SPA shell for real routes', async () => {
  for (const path of ['/', '/restaurants', '/privacy', '/terms', '/about', '/dashboard']) {
    assert.equal((await get(path)).status, 200, path);
  }
});

test('every page in src/App.jsx is served as a page, not a 404', async () => {
  // The drift this file exists for, checked for real: each static <Route> in
  // the app must come back 200 (or redirect), or it boots fine in a browser
  // while reporting itself missing to crawlers and monitors.
  const app = readFileSync(join(ROOT, 'src/App.jsx'), 'utf8');
  const paths = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]).filter((p) => !p.includes(':') && p !== '*');
  assert.ok(paths.length > 20, 'parsed too few routes from App.jsx; the regex has drifted');
  const missing = [];
  for (const path of paths) {
    const { status } = await get(path);
    if (status !== 200 && !(status >= 300 && status < 400)) missing.push(`${path} -> ${status}`);
  }
  assert.deepEqual(missing, []);
});

test('trailing slashes resolve to the same route', async () => {
  assert.equal((await get('/restaurants/')).status, 200);
});

test('per-table QR deep links boot the SPA', async () => {
  assert.equal((await get('/r/rosewood-table-4')).status, 200);
});

test('the pay-first rating link boots the SPA, and reports itself as real', async () => {
  // The address on a coffee cup at a counter-service place, where there is no
  // check to split and no "I've paid" for the rating to hang off. An unlisted
  // path still renders — the assets binding falls back to the shell — while
  // answering 404, which is what every link preview and every crawler would
  // then repeat about a code printed a thousand times.
  assert.equal((await get('/r/rosewood-table-4/rate')).status, 200);
  // And the shape stays tight: one extra segment, not a wildcard under /r/.
  assert.equal((await get('/r/rosewood-table-4/rate/extra')).status, 404);
  assert.equal((await get('/r/rosewood-table-4/anything-else')).status, 404);
});

test('static files pass through untouched', async () => {
  for (const path of ['/robots.txt', '/sitemap.xml', '/assets/app-abc123.js', '/icons/icon-512.png', '/offline.html']) {
    assert.equal((await get(path)).status, 200, path);
  }
});

test('legacy capitalised paths 301 at the edge', async () => {
  const res = await get('/Restaurants');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://billtap.app/restaurants');
});

test('legacy redirects preserve the query string', async () => {
  const res = await get('/Restaurants?utm_source=flyer');
  assert.equal(res.headers.get('location'), 'https://billtap.app/restaurants?utm_source=flyer');
});

test('unknown paths return a real 404, not a soft one', async () => {
  for (const path of ['/totally-made-up', '/restaurants/extra', '/nope.js']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('a 404 still carries the SPA shell so the app can render its own page', async () => {
  const res = await get('/totally-made-up');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /<html/);
});

test('unmatched API paths 404 as JSON, never as HTML', async () => {
  const res = await get('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('content-type'), 'application/json');
});

test('prerendered snapshots are served for the routes that have them', async () => {
  for (const [route, expected] of [
    ['/', '/index-prerendered.html'],
    ['/restaurants', '/restaurants.html'],
    ['/about', '/about.html'],
    ['/privacy', '/privacy.html'],
  ]) {
    const res = await get(route);
    assert.equal(res.status, 200, route);
    assert.match(await res.text(), new RegExp(`prerendered ${expected}`), route);
  }
});

test('a trailing slash still finds the snapshot', async () => {
  assert.match(await (await get('/restaurants/')).text(), /prerendered \/restaurants\.html/);
});

test('the ROOT route serves its snapshot', async () => {
  // Called out on its own because the root is the one route html_handling does
  // not rescue by itself. "/restaurants" resolves to restaurants.html on its
  // own, so the other routes looked correct even while the Worker's snapshot
  // lookup was requesting the ".html" path and getting a 301 back; "/" maps to
  // index.html — the SPA shell — so only the root exposed the bug, and it
  // shipped unprerendered in production.
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(
    await res.text(),
    /prerendered \/index-prerendered\.html/,
    '/ must serve dist/index-prerendered.html, not the SPA shell',
  );
});

test('without snapshots the routes fall back to the SPA shell', async () => {
  // i.e. after a plain `npm run build` rather than `npm run build:static`.
  const bare = makeEnv({ prerendered: false });
  const res = await get('/restaurants', bare);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /shell/);
});

test('snapshot .html paths 301 to the clean route', async () => {
  // Two URLs serving one page is duplicate content; the redirect settles it.
  const res = await get('/restaurants.html');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://billtap.app/restaurants');
});

test('every prerendered route is also a known SPA route', async () => {
  // A snapshot for a path the SPA cannot render would serve static HTML that
  // React then blanks on boot.
  for (const route of ['/', '/restaurants', '/about', '/blog', '/changelog', '/privacy', '/terms']) {
    assert.equal((await get(route)).status, 200, route);
  }
});

test('the build scripts share the Worker PRERENDERED table', () => {
  // prerender.mjs writes the snapshots and verify-dist.mjs checks them; if
  // either kept its own copy of the route list, the build could write files the
  // Worker never looks for, or pass a verification that checks nothing.
  assert.ok(Object.keys(PRERENDERED).length > 0, 'PRERENDERED must be exported and non-empty');

  for (const [route, file] of Object.entries(PRERENDERED)) {
    assert.ok(route.startsWith('/'), `route ${route} must be absolute`);
    assert.match(file, /^\/[\w./-]+\.html$/, `${route} must map to an .html file`);
  }

  for (const script of ['scripts/prerender.mjs', 'scripts/verify-dist.mjs']) {
    const src = readFileSync(join(ROOT, script), 'utf8');
    assert.match(
      src,
      /import \{ PRERENDERED \} from '\.\.\/worker\/index\.js'/,
      `${script} must import PRERENDERED rather than hardcode its own route list`,
    );
  }
});

test('wrangler.jsonc gates deploys on the dist verifier', () => {
  // Without this, `npx wrangler deploy` typed straight into a terminal skips
  // every check and can ship a dist/ whose prerender step failed — which is
  // exactly what happened once.
  const { build } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  assert.ok(build && build.command, 'wrangler.jsonc needs a build.command');
  assert.match(
    build.command,
    /verify-dist\.mjs/,
    `build.command must run the dist verifier (got "${build?.command}")`,
  );
});

test('HTML responses carry the anti-framing headers a meta tag cannot set', async () => {
  for (const path of ['/', '/restaurants', '/totally-made-up']) {
    const res = await get(path);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', path);
  }
});

test('non-HTML responses are passed through untouched', async () => {
  // Wrapping every asset would cost a copy for no benefit; only documents can
  // be framed.
  const res = await get('/assets/app-abc123.js');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-frame-options'), null);
});

/**
 * The deploy config is part of the routing contract.
 *
 * Every test above calls worker.fetch() directly, which proves the logic is
 * correct but says nothing about whether Cloudflare ever invokes it. With
 * not_found_handling: "single-page-application" the assets binding matches every
 * path, so unless run_worker_first is true the Worker only sees the routes named
 * in that list — and the 404s and 301s below it are dead code in production
 * while this file still reports all green. That is exactly what shipped once.
 */
test('wrangler.jsonc actually routes page requests through the Worker', () => {
  const { assets } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  const rwf = assets.run_worker_first;

  // Either `true`, or a list that starts from a catch-all and only subtracts.
  // What must never come back is a positive allow-list like ["/api/*"], which
  // is what originally left SPA_ROUTES and LEGACY_REDIRECTS unreachable in
  // production while this file still passed.
  if (rwf !== true) {
    assert.ok(
      Array.isArray(rwf),
      'run_worker_first must be true or an array of patterns',
    );
    assert.ok(
      rwf.includes('/*'),
      `run_worker_first is missing a "/*" catch-all (got ${JSON.stringify(rwf)}). ` +
        'Without it the Worker never sees page requests, because the SPA fallback ' +
        'matches every path first — so the 404 statuses, the 301s and the security ' +
        'headers all silently stop happening.',
    );
    const positives = rwf.filter((p) => !p.startsWith('!'));
    assert.deepEqual(
      positives,
      ['/*'],
      `every entry after the catch-all must be a negation, or coverage has holes: ` +
        `${JSON.stringify(positives)}`,
    );
    // Excluding a page route would silently disable its redirect/404/header path.
    for (const pattern of rwf.filter((p) => p.startsWith('!'))) {
      const prefix = pattern.slice(1).replace(/\*$/, '');
      for (const route of [...SPA_ROUTE_SAMPLE]) {
        assert.ok(
          !route.startsWith(prefix),
          `${pattern} excludes the page route ${route} from the Worker`,
        );
      }
    }
  }

  assert.equal(
    assets.not_found_handling,
    'single-page-application',
    'the QR deep links (/r/<slug>, /restaurants) depend on the SPA fallback',
  );
});

// ── Environment isolation, as configured rather than as described ───────────
//
// wrangler.jsonc said of both non-production environments: "No routes, so it
// publishes to a workers.dev subdomain and cannot answer for billtap.app. No
// crons." Neither was true. `routes` and `triggers` are inheritable, so
// `wrangler deploy --env staging` would have reassigned the apex custom domain
// away from the production Worker — the same outcome the file spends a
// paragraph warning about elsewhere, arrived at a quieter way.
//
// Meanwhile `vars` and `unsafe` are NOT inherited, so the two things that
// protect a non-production deployment were the ones that went missing:
// PRODUCTION_SUPABASE_URL, which assertEnvironmentIsolated compares against to
// refuse a staging deploy pointed at production's database, and the rate-limit
// binding.
//
// Wrangler prints all of this on every dry run. Nothing read it, so these
// assert it instead.

test('no non-production environment can take billtap.app', () => {
  const config = readJsonc(join(ROOT, 'wrangler.jsonc'));
  const envs = config.env || {};
  assert.ok(Object.keys(envs).length, 'expected staging and development to exist');

  for (const [name, env] of Object.entries(envs)) {
    assert.ok(
      Array.isArray(env.routes),
      `env.${name} must declare "routes" — omitting it INHERITS the top-level ` +
      'routes, which include the billtap.app custom domain, and deploying it ' +
      'reassigns the domain away from production',
    );
    assert.equal(
      env.routes.length,
      0,
      `env.${name} must have no routes; the printed QR codes point at production`,
    );
  }
});

test('every environment can perform its own isolation check', () => {
  // assertEnvironmentIsolated compares SUPABASE_URL against
  // PRODUCTION_SUPABASE_URL. It cannot compare against a variable that is not
  // there, and vars do not inherit — so a missing entry here does not weaken
  // the guard, it removes it.
  const config = readJsonc(join(ROOT, 'wrangler.jsonc'));
  const production = config.vars?.PRODUCTION_SUPABASE_URL;
  assert.ok(production, 'the top level must record which project is production');

  for (const [name, env] of Object.entries(config.env || {})) {
    assert.equal(
      env.vars?.PRODUCTION_SUPABASE_URL,
      production,
      `env.${name}.vars must repeat PRODUCTION_SUPABASE_URL — vars are not inherited, ` +
      'and without it the "you are pointed at production" check silently passes',
    );
    assert.ok(env.vars?.ENVIRONMENT, `env.${name}.vars must name its own ENVIRONMENT`);
  }
});

test('no non-production environment inherits the nightly cron', () => {
  // Harmless in itself — worker/lib/environment.js refuses scheduled work
  // outside production — but a job that is scheduled and then declines is not
  // the same as one that was never scheduled, and only one of them is what the
  // file claims.
  const config = readJsonc(join(ROOT, 'wrangler.jsonc'));
  for (const [name, env] of Object.entries(config.env || {})) {
    assert.ok(
      Array.isArray(env.triggers?.crons),
      `env.${name} must declare "triggers.crons" — it is inheritable`,
    );
    assert.equal(env.triggers.crons.length, 0, `env.${name} must not run production's crons`);
  }
});

test('the rate limiter is declared per environment, on its own namespace', () => {
  const config = readJsonc(join(ROOT, 'wrangler.jsonc'));
  const namespaces = new Set();

  const limiterOf = (scope, label) => {
    const binding = (scope.unsafe?.bindings || []).find((b) => b.name === 'API_RATE_LIMITER');
    assert.ok(binding, `${label} has no API_RATE_LIMITER — "unsafe" is not inherited`);
    return binding;
  };

  const top = limiterOf(config, 'the top level');
  namespaces.add(top.namespace_id);

  for (const [name, env] of Object.entries(config.env || {})) {
    const binding = limiterOf(env, `env.${name}`);
    assert.ok(
      !namespaces.has(binding.namespace_id),
      `env.${name} shares rate-limit namespace ${binding.namespace_id} with another ` +
      'environment, so a load test on one throttles a real restaurant on the other',
    );
    namespaces.add(binding.namespace_id);
  }
});

// ── Scheduled work ──────────────────────────────────────────────────────────
//
// The backup and the retention pass used to run from one 09:00 firing, back to
// back through waitUntil. That is one Worker invocation and therefore one
// subrequest budget shared between two jobs that both spend in bulk — the
// backup pages every entity, retention writes and deletes per session. Whichever
// ran second would be the one that ran out, overnight, unobserved.
//
// They have their own schedules now, and the handler dispatches on event.cron.
// A typo in either place means the retention job silently never runs while the
// backup runs twice, so these compare the two.

test('the retention schedule the handler looks for is one wrangler actually fires', async () => {
  const { RETENTION_CRON } = await import('../worker/index.js');
  const { triggers } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  assert.ok(Array.isArray(triggers?.crons), 'wrangler.jsonc must declare triggers.crons');
  assert.ok(
    triggers.crons.includes(RETENTION_CRON),
    `worker/index.js dispatches retention on "${RETENTION_CRON}", which is not in ` +
    `triggers.crons (${JSON.stringify(triggers.crons)}) — the job would never run`,
  );
});

test('the backup and the retention pass do not share an invocation', () => {
  const { triggers } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  assert.ok(
    triggers.crons.length >= 2,
    'both jobs on one schedule means one subrequest budget between them',
  );
  assert.equal(
    new Set(triggers.crons).size,
    triggers.crons.length,
    'duplicate schedules would fire the same invocation twice, not give it more budget',
  );
});

test('each scheduled firing runs exactly one job', async () => {
  const { RETENTION_CRON, default: worker } = await import('../worker/index.js');
  const ran = [];
  const ctx = { waitUntil: (p) => { ran.push(p); return p; } };
  // No bindings: both jobs decline early and neither throws out of the handler.
  const env = { ENVIRONMENT: 'development' };

  await worker.scheduled({ cron: RETENTION_CRON }, env, ctx);
  assert.equal(ran.length, 1, 'the retention firing starts one job');

  ran.length = 0;
  await worker.scheduled({ cron: '0 9 * * *' }, env, ctx);
  assert.equal(ran.length, 1, 'the backup firing starts one job');

  // Whatever those promises do, they must not reject out of the handler — a
  // rejection marks the invocation failed and loses the log line that says why.
  await Promise.allSettled(ran);
});

/**
 * A page that is prerendered but absent from the sitemap is a page built for
 * crawlers and then not shown to them.
 *
 * Found on the way into a promotion: eight routes were prerendered and seven
 * were listed. /security was the missing one — the page whose whole purpose is
 * being findable by somebody with a vulnerability to report.
 *
 * Checked rather than remembered, because the failure is silent in both
 * directions. Nothing 404s, nothing errors; the page simply never gets crawled,
 * and the only symptom is traffic that does not arrive.
 */
test('every prerendered route is in the sitemap', () => {
  const sitemap = readFileSync(join(ROOT, 'public', 'sitemap.xml'), 'utf8');
  const listed = new Set(
    [...sitemap.matchAll(/<loc>https:\/\/billtap\.app(\/[^<]*)<\/loc>/g)]
      // The home page is listed as "/" with a trailing slash; PRERENDERED keys
      // it as "/". Normalise so they compare.
      .map((m) => (m[1] === '/' ? '/' : m[1].replace(/\/$/, ''))),
  );

  const missing = Object.keys(PRERENDERED).filter((route) => !listed.has(route));
  assert.deepEqual(
    missing,
    [],
    `prerendered but not in public/sitemap.xml, so never crawled: ${missing.join(', ')}`,
  );
});

test('the sitemap lists nothing robots.txt forbids', () => {
  // The opposite mistake, and a worse one: submitting a URL in the sitemap that
  // the same site tells crawlers not to fetch is a Search Console error on
  // every one of them.
  const sitemap = readFileSync(join(ROOT, 'public', 'sitemap.xml'), 'utf8');
  const robots = readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8');
  const disallowed = [...robots.matchAll(/^Disallow:\s*(\S+)/gm)].map((m) => m[1]);
  const listed = [...sitemap.matchAll(/<loc>https:\/\/billtap\.app([^<]*)<\/loc>/g)].map((m) => m[1] || '/');

  for (const url of listed) {
    for (const rule of disallowed) {
      assert.ok(
        !(url === rule || url.startsWith(rule.endsWith('/') ? rule : `${rule}/`)),
        `sitemap lists ${url}, which robots.txt disallows via "${rule}"`,
      );
    }
  }
});

/**
 * The reconcile firing, checked the same way the other two are.
 *
 * `plan` could only move forward before this job existed — verify-checkout
 * wrote 'active' and nothing wrote anything else. A typo in either the cron
 * string or the dispatch would put that back, silently, and the symptom would
 * be cancelled restaurants keeping full service for as long as anyone looked.
 */
test('the reconcile schedule the handler looks for is one wrangler actually fires', async () => {
  const { RECONCILE_CRON } = await import('../worker/index.js');
  const { triggers } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  assert.ok(
    triggers.crons.includes(RECONCILE_CRON),
    `worker/index.js dispatches billing reconciliation on "${RECONCILE_CRON}", which is ` +
    `not in triggers.crons (${JSON.stringify(triggers.crons)}) — the job would never run`,
  );
});

test('the reconcile pass gets its own invocation, like the other two', async () => {
  // Its own subrequest budget: this one makes an API call per subscribed
  // restaurant, and sharing an invocation with the backup is how the second
  // job overnight becomes the one that runs out.
  const { RECONCILE_CRON, RETENTION_CRON, default: worker } = await import('../worker/index.js');
  const { triggers } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  assert.equal(new Set(triggers.crons).size, triggers.crons.length, 'no duplicate schedules');
  assert.notEqual(RECONCILE_CRON, RETENTION_CRON);

  const ran = [];
  const ctx = { waitUntil: (p) => { ran.push(p); return p; } };
  await worker.scheduled({ cron: RECONCILE_CRON }, { ENVIRONMENT: 'development' }, ctx);
  assert.equal(ran.length, 1, 'the reconcile firing starts exactly one job');
  await Promise.allSettled(ran);
});

// ── Cards printed with the wrong prefix ─────────────────────────────────────
//
// Table tents and flyers went to print carrying billtap.app/f/<slug>. This app
// has only ever served /r/<slug>: one route in src/App.jsx, one pattern in
// DYNAMIC_ROUTES, and nothing in the repo has ever emitted an /f/ URL. So every
// printed code fell through to the SPA shell, missed the known-route check and
// came back 404 — dead since the first piece came off the press, verified
// against production before this was written.
//
// The slug on the cards is right. Only the letter in front of it is wrong,
// which is why a redirect fixes it and nothing needs reprinting.

test('a card printed with /f/ reaches the guest page', async () => {
  const res = await get('/f/test-kitchen');
  assert.equal(res.status, 301, 'permanent: the cards are not being reprinted');
  assert.equal(res.headers.get('location'), 'https://billtap.app/r/test-kitchen');
});

test('the redirect carries the query string across', async () => {
  // A table number or a campaign tag on the end belongs to the page being
  // redirected to, and dropping it silently loses whatever it was for.
  const res = await get('/f/test-kitchen?table=12&utm_source=tent');
  assert.equal(res.headers.get('location'), 'https://billtap.app/r/test-kitchen?table=12&utm_source=tent');
});

test('a trailing slash on a printed card is not a dead end', async () => {
  // Nobody types these, but a QR encoder or a link unfurler may add one.
  const res = await get('/f/test-kitchen/');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://billtap.app/r/test-kitchen');
});

test('a slug with the punctuation slugs actually contain still redirects', async () => {
  // reserveSlug produces hyphens and digits, and demo slugs look like hr-a7f3kq.
  for (const slug of ['herb-and-rye-2', 'hr-a7f3kq', 'restaurant-9c2f']) {
    const res = await get(`/f/${slug}`);
    assert.equal(res.headers.get('location'), `https://billtap.app/r/${slug}`, slug);
  }
});

test('bare /f is still a 404, because no card says just that', async () => {
  // Redirecting it would invent a destination nobody printed. A request for it
  // is a crawler walking the path or somebody truncating a URL, and the honest
  // answer to both is that there is nothing there.
  for (const path of ['/f', '/f/']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('the printed prefix does not swallow a deeper path', async () => {
  // /f/<slug>/anything is not a card. Matching it would turn every nested typo
  // into a redirect to a slug that was never printed.
  assert.equal((await get('/f/test-kitchen/extra')).status, 404);
});

test('robots.txt allows a restaurant page and the printed prefix that redirects to it', () => {
  /**
   * This asserted the opposite until today, and the premise was wrong.
   *
   * `/r/<slug>` was disallowed under a comment calling these "one-off session
   * URLs". They are not — a session is `/claim?token=…` and expires, while
   * `/r/<slug>` is the permanent page printed on the table tents.
   * TableEntry.jsx said so in its own comment the whole time ("A real
   * restaurant's table-tent page is theirs and there is no reason to hide
   * it"); the two files disagreed and robots was winning.
   *
   * The cost was concrete: every social crawler honours robots, so a guest
   * sharing billtap.app/r/test-kitchen got a bare URL with no name and no image,
   * for a restaurant paying $149 a month.
   *
   * `/f/` follows it. It was disallowed only because its 301 target was, and
   * once the target is crawlable, blocking the source is the single thing that
   * would waste the redirect.
   */
  const robots = readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8');
  assert.match(robots, /^Allow: \/r\/$/m);
  assert.match(robots, /^Allow: \/f\/$/m, 'the 301 target is crawlable, so the source must be too');
  assert.ok(!/^Disallow: \/r\/$/m.test(robots), '/r/ must not be blocked');
  assert.ok(!/^Disallow: \/f\/$/m.test(robots), '/f/ must not be blocked');
});

test('the demo provisioning tool and the signed-in surface stay disallowed', () => {
  /**
   * The guard that has to survive the change above.
   *
   * Opening /r/ makes what is still closed matter more, not less. /new
   * publishes pages carrying real businesses' names, and every path below
   * renders nothing without a session — a crawler reaching any of them finds
   * an empty shell at best.
   *
   * Demo pages themselves are protected by noindex rather than by a
   * disallow, deliberately: a disallowed URL can be indexed from an external
   * link precisely because the crawler is never allowed to fetch it and read
   * the noindex. Allowing the crawl is what makes that tag work.
   */
  const robots = readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8');
  for (const path of ['/new', '/restaurant-dashboard', '/login', '/register', '/profile']) {
    assert.match(robots, new RegExp(`^Disallow: ${path}$`, 'm'), `${path} must stay blocked`);
  }
});

test('robots points crawlers at both sitemaps', () => {
  // Allowing /r/ lets a crawler fetch a restaurant page; only the generated
  // sitemap lets one find it, since nothing links there but a QR code.
  const robots = readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8');
  assert.match(robots, /^Sitemap: https:\/\/billtap\.app\/sitemap\.xml$/m);
  assert.match(robots, /^Sitemap: https:\/\/billtap\.app\/sitemap-restaurants\.xml$/m);
});

test('a card read with the wrong case still reaches the right page', async () => {
  /**
   * LEGACY_REDIRECTS exists because capitalised paths reach this app in the
   * wild, and a printed card is read by more things than a browser: a QR
   * decoder, an OCR, a person typing it off a flyer, an SMS client that
   * title-cases what it takes for a sentence. `/F/test-kitchen` used to 404.
   *
   * The slug is lowercased on the way out too. Getting past the 404 only to
   * hand `/r/Test-Kitchen` to a byte-exact slug lookup would move the dead end
   * rather than remove it — slugify() guarantees every stored slug is
   * lowercase, so anything else matches no row.
   */
  for (const path of ['/F/test-kitchen', '/f/Test-Kitchen', '/F/TEST-KITCHEN']) {
    const res = await get(path);
    assert.equal(res.status, 301, path);
    assert.equal(res.headers.get('location'), 'https://billtap.app/r/test-kitchen', path);
  }
});

/**
 * A missing hashed bundle must never come back as the SPA shell.
 *
 * 1 Dec 2026: during a deploy's rollout a page asked for a new bundle from an
 * edge still on the old version, got index.html with a 200 and the year-long
 * `immutable` header that public/_headers gives /assets/*, and Cloudflare and
 * the service worker kept it. The table pages, groups and Spending crashed
 * until the cache was purged.
 */
test('a missing /assets/ bundle is a no-store 404, never the SPA shell', async () => {
  const res = await get('/assets/ActivityTab-D3JrCEMl.js');
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(!(res.headers.get('content-type') || '').includes('text/html'));
  assert.ok(!(await res.text()).includes('<html'));
});

test('a real /assets/ bundle passes through untouched', async () => {
  const res = await get('/assets/app-abc123.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test('a missing bundle does not depend on the environment check', async () => {
  // Static files answer even when the deployment is misconfigured: a page that
  // cannot load its code is worse than an API that refuses.
  const broken = { ...env, BASE44_APP_ID: undefined, PRODUCTION_APP_ID: undefined, ENVIRONMENT: undefined };
  assert.equal((await get('/assets/app-abc123.js', broken)).status, 200);
});

test('wrangler.jsonc sends /assets/* through the Worker', () => {
  const { assets } = readJsonc(join(ROOT, 'wrangler.jsonc'));
  const rwf = assets.run_worker_first;
  if (rwf === true) return;
  assert.ok(
    !rwf.includes('!/assets/*'),
    '"!/assets/*" skips the Worker, and a missing bundle then comes back as the SPA ' +
      'shell with a 200 and a year-long immutable cache header (the 1 Dec 2026 outage).',
  );
});
