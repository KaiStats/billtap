/**
 * The app's navigation is defined once (src/lib/appNav.js) for the phone's
 * bottom bar, the tablet rail and the desktop sidebar (premium redesign, Dec
 * 2026). These pin where it is drawn and that every destination is a real
 * route, so a sidebar link can never 404 or skip the tab stacks.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { showsAppNav, sideItems, mobileTabs } from './lib/appNav.js';

const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');

test('the app navigation is drawn on the app, never on a guest split, the owner app or marketing', () => {
  for (const pathname of ['/home', '/g/g_abc', '/add', '/people', '/spending', '/dashboard', '/profile', '/new-receipt', '/receipt-detail']) {
    assert.equal(showsAppNav({ pathname }), true, pathname);
  }
  for (const pathname of ['/', '/claim', '/session-host', '/r/tk-1d8nyz', '/restaurants', '/restaurant-dashboard', '/new', '/flyer', '/tent/x', '/login', '/privacy', '/design-system']) {
    assert.equal(showsAppNav({ pathname }), false, pathname);
  }
  assert.equal(showsAppNav({ pathname: '/new-receipt', search: '?from=table' }), false, 'a guest from a table code');
});

test('every sidebar and tab destination is a route the app serves', () => {
  const paths = [...sideItems(), ...mobileTabs()].map((i) => i.path).filter((p) => p !== '#add');
  for (const p of paths) assert.match(app, new RegExp(`path="${p}"`), `${p} is not a route in App.jsx`);
});

test('the sidebar is loaded lazily, so a phone guest never downloads it', () => {
  assert.match(app, /const SideNav = lazy\(\(\) => import\('@\/components\/SideNav'\)\)/);
  assert.ok(!/import SideNav from/.test(app));
});
