/**
 * The bright/dark split (shared/theme.js, .bright in src/index.css).
 *
 * What these hold: consumer pages, the owner app and (since BillTap 2.0
 * phase 5) the pages an owner is sold with are bright; the Worker's
 * first-paint rewrite matches the shell it is rewriting, so
 * it cannot silently stop working; every token the dark theme defines is also
 * defined by the bright one (a missing one falls back to :root's grey shadcn
 * defaults and looks broken only on the light pages); and a QR code always
 * sits on white, because on the bright theme "foreground" is ink and a QR with
 * a dark border does not scan.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { THEME_COLOR, nightCapable, prefersNight, themeForPath } from '../shared/theme.js';
import { withPageTheme } from '../worker/index.js';

const ROOT = join(import.meta.dirname, '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');

test('every page is bright, a 404 included; only the icon generator and the /restaurants website are dark', () => {
  for (const p of ['/restaurant-dashboard', '/new', '/home', '/groups', '/g/g_abcdefghijklmnop', '/claim', '/new-receipt', '/receipt-detail', '/session-host', '/dashboard', '/profile', '/reminders', '/r/mariposa', '/r/mariposa/rate', '/groups/', '/', '/about', '/blog', '/blog/podium-alternative', '/changelog', '/privacy', '/terms', '/security', '/login', '/register',
    // Phase 5 (26 Nov 2026): the pages an owner is sold with, and the prints.
    '/new-restaurants', '/flyer', '/tent/x', '/guest-recovery-audit']) {
    assert.equal(themeForPath(p), 'bright', p);
  }
  // Phase 6 (29 Nov 2026): an unlisted path is a 404 or a redirect to a
  // bright page, so it is bright too ("light only").
  for (const p of ['/gx', '/rr', '/tentx', '/flyers', '/no-such-page', '/About', '/split-bills']) {
    assert.equal(themeForPath(p), 'bright', p);
  }
  assert.equal(themeForPath('/icon-generator'), 'dark', 'internal tool, never restyled');
  // 11 Dec 2026 (Kai): the restaurant website went back to its 20 Nov look.
  for (const p of ['/restaurants', '/restaurants/']) assert.equal(themeForPath(p), 'dark', p);
});

test('the first-paint rewrite matches the shell exactly, swaps class and colour, and drops the ETag', async () => {
  const html = read('index.html');
  assert.ok(html.includes('<html lang="en" class="dark">'), 'index.html changed shape; update withPageTheme');
  assert.ok(html.includes(`<meta name="theme-color" content="${THEME_COLOR.dark}" />`), 'theme-color changed; update THEME_COLOR');

  const res = new Response(html, { status: 200, headers: { 'content-type': 'text/html', etag: '"abc"' } });
  const out = await withPageTheme(res, '/groups');
  const body = await out.text();
  assert.ok(body.includes('<html lang="en" class="bright consumer">'));
  assert.ok(body.includes(`<meta name="theme-color" content="${THEME_COLOR.bright}" />`));
  assert.equal(out.headers.get('etag'), null, 'one asset, two bodies: no ETag');

  const dark = new Response(html, { status: 200, headers: { etag: '"abc"' } });
  const same = await withPageTheme(dark, '/icon-generator');
  assert.equal(same, dark, 'a dark page is passed through untouched');
});

/** Custom properties declared directly inside a selector's block in index.css. */
function tokens(css, selector) {
  const start = css.indexOf(`  ${selector} {`);
  assert.ok(start >= 0, `${selector} block not found`);
  let depth = 0; let i = css.indexOf('{', start);
  const from = i;
  for (; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) break;
  }
  return new Set([...css.slice(from, i).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}

test('every token the dark theme sets, the bright theme sets too', () => {
  const css = read('src/index.css');
  const dark = tokens(css, '.dark');
  const bright = tokens(css, '.bright');
  const missing = [...dark].filter((t) => !bright.has(t));
  assert.deepEqual(missing, [], 'these fall back to :root grey on the bright pages');
});

test('a QR code always sits on solid white', () => {
  for (const f of ['src/pages/SessionHost.jsx', 'src/components/groups/ShareSheet.jsx']) {
    const src = read(f);
    for (const m of src.matchAll(/<div className="([^"]*)"[^>]*>\s*<QRCode/g)) {
      assert.match(m[1], /\bbg-white\b/, `${f}: a QR container must be bg-white, found "${m[1]}"`);
    }
  }
});

test('every restaurant section is light, not only the Overview', () => {
  for (const p of ['/restaurant-dashboard/recovery', '/restaurant-dashboard/activity', '/restaurant-dashboard/finance',
    '/restaurant-dashboard/reports', '/restaurant-dashboard/locations', '/restaurant-dashboard/settings/']) {
    assert.equal(themeForPath(p), 'bright', p);
  }
});

// ── Premium redesign (Dec 2026): the consumer app's dark theme ──────────────

test('the dark consumer theme sets every token the light one does', () => {
  const css = read('src/index.css');
  const bright = tokens(css, '.bright');
  const night = tokens(css, '.bright.night');
  const missing = [...bright].filter((t) => !night.has(t));
  assert.deepEqual(missing, [], 'these keep their light value on a dark page');
});

test('dark is only for the consumer app: never a guest at a restaurant, an owner, or paper', () => {
  for (const p of ['/home', '/home/', '/groups', '/add', '/people', '/spending', '/dashboard', '/profile', '/reminders', '/g/g_abc123']) {
    assert.equal(nightCapable(p), true, p);
  }
  for (const p of ['/', '/r/tk-1d8nyz', '/r/tk-1d8nyz/rate', '/claim', '/new-receipt', '/receipt-detail', '/session-host',
    '/restaurants', '/restaurant-dashboard', '/restaurant-dashboard/recovery', '/new', '/flyer', '/tent/x', '/login', '/privacy']) {
    assert.equal(nightCapable(p), false, p);
  }
});

test('the dark choice is read from its own cookie and nothing else', () => {
  assert.equal(prefersNight('bt_theme=dark'), true);
  assert.equal(prefersNight('a=1; bt_theme=dark; b=2'), true);
  assert.equal(prefersNight('bt_theme=light'), false);
  assert.equal(prefersNight('xbt_theme=dark'), false);
  assert.equal(prefersNight('bt_theme=darker'), false);
  assert.equal(prefersNight(''), false);
  assert.equal(prefersNight(null), false);
});

test('first paint: dark when chosen on an app page, light on a guest page whatever was chosen', async () => {
  const html = read('index.html');
  const req = (cookie) => new Request('https://billtap.app/x', { headers: cookie ? { cookie } : {} });
  const page = async (route, cookie) => withPageTheme(new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }), route, req(cookie));

  const dark = await page('/home', 'bt_theme=dark');
  const body = await dark.text();
  assert.ok(body.includes('<html lang="en" class="bright consumer night">'));
  assert.ok(body.includes(`<meta name="theme-color" content="${THEME_COLOR.night}" />`));
  assert.match(dark.headers.get('vary') || '', /Cookie/i, 'one URL, two bodies: caches must key on the cookie');

  assert.ok((await (await page('/home', 'bt_theme=light')).text()).includes('<html lang="en" class="bright consumer">'));
  assert.ok((await (await page('/g/g_abc', null)).text()).includes('<html lang="en" class="bright consumer">'));
  // A guest who once chose dark in the app still gets the light split at a restaurant.
  assert.ok((await (await page('/claim', 'bt_theme=dark')).text()).includes('<html lang="en" class="bright">'));
});

test('the consumer redesign colours stay on consumer pages: owner app, guest flow and public pages get plain bright', async () => {
  // .bright.consumer in src/index.css restyles the consumer app (Dec 2026). The
  // owner app, the split at a restaurant and the public pages keep .bright as it
  // was until their own phase, so their first paint must not carry "consumer".
  const html = read('index.html');
  const page = async (route) => (await withPageTheme(new Response(html, { status: 200 }), route, new Request('https://billtap.app/x'))).text();
  for (const route of ['/restaurant-dashboard', '/new', '/r/some-place', '/claim', '/new-receipt', '/', '/login']) {
    assert.ok((await page(route)).includes('<html lang="en" class="bright">'), route);
  }
  for (const route of ['/home', '/groups', '/people', '/g/g_abc', '/concepts/d']) {
    assert.ok((await page(route)).includes('<html lang="en" class="bright consumer">'), route);
  }
});
