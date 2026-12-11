/**
 * The person's light/dark choice for the consumer app (premium redesign, Dec 2026).
 *
 * Light unless they pick dark: the app never follows the phone's setting on its
 * own, so a guest who scans a table code and never chose anything sees exactly
 * what they always saw. Which pages honour the choice is shared/theme.js
 * (nightCapable).
 *
 * Kept in two places on purpose. localStorage is what the app reads. The
 * cookie carries the same word to the Worker, which paints the first frame in
 * the right theme before any script runs (withPageTheme in worker/index.js), so
 * a dark-mode person never sees a white flash on a cold load.
 */
import { THEME_COOKIE } from "../../shared/theme.js";

const KEY = "billtap-theme";
const EVENT = "billtap-theme-change";

/** @returns {"light" | "dark"} */
export function getThemePreference() {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** @param {"light" | "dark"} value */
export function setThemePreference(value) {
  const next = value === "dark" ? "dark" : "light";
  try { localStorage.setItem(KEY, next); } catch { /* private mode: this visit only */ }
  // A year, the whole site, never sent to another site.
  document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new Event(EVENT));
}

/** Calls `fn` whenever the choice changes, in this tab or another. Returns the unsubscribe. */
export function onThemePreferenceChange(fn) {
  const onStorage = (e) => { if (e.key === KEY) fn(); };
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}
