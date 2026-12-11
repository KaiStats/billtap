import { useLayoutEffect, useState, useEffect } from "react";
import { useLocation } from "react-router";
import { applyTheme } from "@/components/ThemeProvider";
import { nightCapable, themeForPath } from "../../shared/theme.js";
import { getThemePreference, onThemePreferenceChange } from "@/lib/themePreference";

/**
 * Keeps <html>'s theme class in step with the route as people navigate, and
 * with the person's light/dark choice when they change it (ThemeSwitcher).
 *
 * Layout effect, not a plain effect, so the class changes before the browser
 * paints the new page: moving from Groups (bright) to the owner dashboard
 * (dark) never shows one frame of a page in the other page's colours.
 * The rule itself is shared/theme.js.
 */
export default function RouteTheme() {
  const { pathname } = useLocation();
  const [pref, setPref] = useState(getThemePreference);
  useEffect(() => onThemePreferenceChange(() => setPref(getThemePreference())), []);
  useLayoutEffect(() => {
    applyTheme(themeForPath(pathname), pref === "dark" && nightCapable(pathname), nightCapable(pathname));
  }, [pathname, pref]);
  return null;
}
