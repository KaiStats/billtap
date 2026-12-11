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

import { THEME_COLOR, themeForPath } from '../shared/theme.js';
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
  assert.ok(body.includes('<html lang="en" class="bright">'));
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
