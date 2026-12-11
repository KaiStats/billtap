/**
 * Which theme a page is painted in. One rule, read in two places:
 *
 *   worker/index.js       rewrites <html class="dark"> to "bright" on the
 *                         HTML it serves, so a cold load (a shared group link,
 *                         a split QR) never flashes navy before React mounts;
 *   src/components/RouteTheme.jsx  switches the class on client navigation.
 *
 * Everything a diner or a group member sees is "bright": warm paper, gold
 * actions, colourful categories. That includes the guest flow at a restaurant
 * (/r/<slug> and its rating screen), because it hands the diner straight to
 * the same split screens (/new-receipt, /claim) and back, and one meal should
 * not flip dark, bright, dark. Everything an OWNER sees or is sold with stays
 * "dark": /restaurants, the owner dashboard, demo setup (/new), printed-material
 * routes (/flyer, /tent). That split is a product decision (Nov 2026), not a
 * style accident: don't widen it here without deciding to restyle the
 * restaurant side.
 *
 * 20 Nov 2026 (owner's decision): / became the consumer front door (BillTap
 * Social and Home), and the public marketing, legal and sign-in pages moved to
 * the white, black and gold look with it.
 *
 * Later on 20 Nov 2026 (owner's decision, BillTap 2.0): EVERYTHING goes white,
 * gold and black, the restaurant side included, light only. It moves in
 * phases so no page is ever half converted: phase 1 moved the owner app
 * (/restaurant-dashboard, /new). The pages an owner is SOLD with — /restaurants,
 * /new-restaurants, /guest-recovery-audit, /flyer, /tent — stay dark until
 * phase 5 restyles them; their hand-built stylesheets are written for navy.
 */

/** Exact consumer paths. */
const BRIGHT_EXACT = new Set([
  '/home',
  '/groups',
  '/add',
  '/people',
  '/activity',
  '/spending',
  '/claim',
  '/new-receipt',
  '/receipt-detail',
  '/session-host',
  '/dashboard',
  '/profile',
  '/reminders',
  // The consumer front door and the public pages around it.
  '/',
  '/about',
  '/blog',
  '/changelog',
  '/privacy',
  '/terms',
  '/security',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  // BillTap 2.0 phase 1 (20 Nov 2026): the owner app — the dashboard with its
  // Guest Recovery and Finances tabs, and the demo setup an owner is shown.
  '/restaurant-dashboard',
  '/new',
  // BillTap 2.0 phase 5 (26 Nov 2026): the restaurant marketing pages and the
  // printable flyer. The table tent is a prefix (/tent/<slug>), below.
  // /restaurants left this list on 11 Dec 2026: see DARK_EXACT.
  '/new-restaurants',
  '/guest-recovery-audit',
  '/flyer',
]);

/** Consumer path prefixes. */
const BRIGHT_PREFIXES = ['/g/', '/r/', '/blog/', '/restaurant-dashboard/', '/tent/'];

/**
 * 29 Nov 2026, BillTap 2.0 phase 6: every page users reach is on the lists
 * above, so an unlisted path is a 404 or a redirect on its way somewhere
 * bright — and those are bright too ("light only", Kai, 20 Nov). The one page
 * left dark is the internal icon generator, which nobody outside sees.
 */
const DARK_EXACT = new Set([
  '/icon-generator',
  // 11 Dec 2026 (Kai): billtap.app/restaurants is the restaurant website, a
  // separate product from the billtap.app diner app, and it goes back to how
  // it was three weeks earlier (20 Nov 2026, f3903b5): the dark navy page.
  '/restaurants',
]);

/** @returns {'bright' | 'dark'} */
export function themeForPath(pathname) {
  const raw = String(pathname || '/');
  const path = raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw;
  if (BRIGHT_EXACT.has(path)) return 'bright';
  if (BRIGHT_PREFIXES.some((p) => path.startsWith(p))) return 'bright';
  if (DARK_EXACT.has(path)) return 'dark';
  return 'bright';
}

/**
 * Pages that follow the person's light/dark choice (premium redesign, Dec 2026).
 *
 * The consumer app only: Home, a group, adding an expense, Bills, Settle up,
 * Spending, Profile, reminders, and the internal design-system page. Everything
 * else stays light whatever was chosen: the diner flow from a restaurant's
 * table code (/r/, /claim, /new-receipt, /receipt-detail, /session-host) until
 * its own redesign phase, marketing and legal pages, the owner app, and
 * anything printed (/flyer, /tent). A guest who never chose sees what they
 * always saw.
 */
const NIGHT_EXACT = new Set(['/home', '/groups', '/add', '/activity', '/people', '/spending', '/dashboard', '/profile', '/reminders', '/design-system']);
// /concepts/: the internal design concepts, reviewed in both themes.
const NIGHT_PREFIXES = ['/g/', '/concepts/'];

/** @returns {boolean} whether this page is drawn in the dark theme when the person chose dark */
export function nightCapable(pathname) {
  const raw = String(pathname || '/');
  const path = raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw;
  return NIGHT_EXACT.has(path) || NIGHT_PREFIXES.some((p) => path.startsWith(p));
}

/** The cookie that carries the choice to the Worker, so the first paint is right. */
export const THEME_COOKIE = 'bt_theme';

/** Reads `bt_theme=dark` out of a Cookie header. Anything else is light. */
export function prefersNight(cookieHeader) {
  return /(?:^|;\s*)bt_theme=dark(?:;|$)/.test(String(cookieHeader || ''));
}

/** The browser chrome colour (address bar, PWA status bar) for each theme. */
export const THEME_COLOR = { bright: '#f7f8fa', dark: '#0b0b0d', night: '#090d18' };
