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
 * the white, black and gold look with it. /restaurants and everything else an
 * owner is sold with stays dark and separate.
 */

/** Exact consumer paths. */
const BRIGHT_EXACT = new Set([
  '/home',
  '/groups',
  '/add',
  '/people',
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
]);

/** Consumer path prefixes. */
const BRIGHT_PREFIXES = ['/g/', '/r/', '/blog/'];

/** @returns {'bright' | 'dark'} */
export function themeForPath(pathname) {
  const raw = String(pathname || '/');
  const path = raw.length > 1 && raw.endsWith('/') ? raw.slice(0, -1) : raw;
  if (BRIGHT_EXACT.has(path)) return 'bright';
  if (BRIGHT_PREFIXES.some((p) => path.startsWith(p))) return 'bright';
  return 'dark';
}

/** The browser chrome colour (address bar, PWA status bar) for each theme. */
export const THEME_COLOR = { bright: '#fff9ee', dark: '#0b0b0d' };
