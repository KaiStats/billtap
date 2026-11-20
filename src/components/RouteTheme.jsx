import { useLayoutEffect } from "react";
import { useLocation } from "react-router";
import { applyTheme } from "@/components/ThemeProvider";
import { themeForPath } from "../../shared/theme.js";

/**
 * Keeps <html>'s theme class in step with the route as people navigate.
 *
 * Layout effect, not a plain effect, so the class changes before the browser
 * paints the new page: moving from Groups (bright) to the owner dashboard
 * (dark) never shows one frame of a page in the other page's colours.
 * The rule itself is shared/theme.js.
 */
export default function RouteTheme() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    applyTheme(themeForPath(pathname));
  }, [pathname]);
  return null;
}
