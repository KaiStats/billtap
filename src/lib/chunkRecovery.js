/**
 * One reload when a lazily loaded screen's code fails to arrive.
 *
 * A phone that opened the app before a deploy still runs the old index, which
 * names bundles the new deploy no longer serves. The next screen it opens asks
 * for one of those and gets a 404, and React.lazy throws "Failed to fetch
 * dynamically imported module" into the error boundary. A reload fetches the
 * current index and the right bundle names, which is what fixes it.
 *
 * Once per minute at most. If the reload does not help (the 1 Dec 2026 case,
 * where the bundle itself was bad at the edge), the error goes through to the
 * boundary and Sentry exactly as before, rather than reloading forever.
 */
const KEY = 'billtap-chunk-reload';
const WINDOW_MS = 60_000;

/**
 * @param {Window} win
 * @param {{ getItem(k: string): string|null, setItem(k: string, v: string): void }} storage
 * @param {() => number} [now]
 */
export function installChunkRecovery(win, storage, now = Date.now) {
  win.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try {
      last = Number(storage.getItem(KEY)) || 0;
    } catch {
      return; // no storage, no loop guard: let the boundary show the error
    }
    if (now() - last < WINDOW_MS) return;
    try {
      storage.setItem(KEY, String(now()));
    } catch {
      return;
    }
    event.preventDefault();
    win.location.reload();
  });
}
