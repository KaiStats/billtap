import { useEffect } from "react";
import { THEME_COLOR, themeForPath } from "../../shared/theme.js";

/**
 * Puts each page in its theme: "bright" for the consumer app, "dark" for
 * everything a restaurant sees. The rule is shared/theme.js.
 *
 * ── Why this is per page and not per phone ──────────────────────────────────
 *
 * This used to follow the OS (`apply(mq.matches)` plus a listener), and that
 * was wrong, badly so, because there was no light theme to switch to: pages
 * painted their own chrome in hard-coded dark hex while the shadcn tokens only
 * went dark under `.dark`. On a phone in light mode the class came off and
 * --foreground resolved to near-black on a near-black page. Scanned receipt
 * items, prices, the bill title: all in the DOM, none readable.
 *
 * Then it was dark, always. Now the consumer pages are built on tokens and
 * have a real light theme (.bright in src/index.css), so the theme is chosen by
 * the page, never by the OS: a page is either designed for a theme or it is
 * not, and the phone's setting cannot know which.
 *
 * The Worker sets the right class on the HTML it serves, so the first paint is
 * correct before React mounts; this keeps it correct afterwards, and
 * RouteTheme keeps it correct on navigation.
 */
export function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.toggle("bright", theme === "bright");
  root.classList.toggle("dark", theme !== "bright");

  // iOS status bar: dark text on the light pages, the page's own colour
  // showing through on the dark ones.
  let meta = /** @type {HTMLMetaElement|null} */ (document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'));
  if (!meta) {
    meta = /** @type {HTMLMetaElement} */ (document.createElement("meta"));
    meta.name = "apple-mobile-web-app-status-bar-style";
    document.head.appendChild(meta);
  }
  meta.content = theme === "bright" ? "default" : "black-translucent";

  const color = /** @type {HTMLMetaElement|null} */ (document.querySelector('meta[name="theme-color"]'));
  if (color) color.content = THEME_COLOR[theme === "bright" ? "bright" : "dark"];
}

export default /** @param {{ children?: any, [key: string]: any }} props */
function ThemeProvider({ children }) {
  useEffect(() => {
    applyTheme(themeForPath(window.location.pathname));
  }, []);

  return children;
}
