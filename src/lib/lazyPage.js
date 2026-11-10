import { lazy, createElement } from 'react';

/**
 * A lazy route that can be loaded before React mounts.
 *
 * ── Why plain lazy() was not enough ─────────────────────────────────────────
 *
 * The marketing routes are prerendered: the visitor's first paint is real HTML.
 * Then the bundle arrived, createRoot().render() replaced that HTML with the
 * Suspense fallback while the route's own chunk downloaded, and the page came
 * back with its entrance animation. Measured on a throttled phone, /restaurants
 * showed content at 0.6s, a spinner from 2.9s to 3.8s, then content again.
 *
 * preload() fetches the chunk and remembers the component, so the first render
 * is the page itself with no fallback in between. Until preload() has resolved
 * this behaves exactly like lazy().
 *
 * @param {() => Promise<{ default: import('react').ComponentType<any> }>} loader
 */
export function lazyPage(loader) {
  let Resolved = null;
  const Lazy = lazy(loader);
  /** @param {any} props */
  const Page = (props) => createElement(Resolved || Lazy, props);
  Page.preload = () => loader().then((m) => { Resolved = m.default; });
  return Page;
}

/**
 * Whether this boot is taking over a prerendered snapshot.
 *
 * Set by src/main.jsx before the first render and cleared by App on the first
 * navigation. While it is set, entrance animations are skipped (see "Snapshot
 * takeover" in src/index.css): the visitor has already watched this page
 * arrive once and must not watch it arrive again.
 */
export const isSnapshotBoot = () =>
  typeof document !== 'undefined' && document.documentElement.dataset.boot === 'snapshot';

export const endSnapshotBoot = () => {
  if (typeof document !== 'undefined') delete document.documentElement.dataset.boot;
};
