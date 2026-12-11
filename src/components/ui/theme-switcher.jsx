import * as React from "react"
import { Moon, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import { getThemePreference, onThemePreferenceChange, setThemePreference } from "@/lib/themePreference"
import { SegmentedControl } from "@/components/ui/segmented"
import { t } from "../../../shared/i18n.js"

/**
 * Light or dark, for the consumer app (premium redesign, Dec 2026). The choice
 * is remembered on this device (src/lib/themePreference.js) and applied by
 * RouteTheme on the pages that have a dark theme (shared/theme.js).
 *
 * `compact` is one 44px icon button that flips it (a switch, so a screen reader
 * hears "Dark theme, on/off"); otherwise it is a two-option segmented control.
 *
 * @param {{ compact?: boolean, className?: string }} props
 */
function ThemeSwitcher({ compact = false, className }) {
  const [pref, setPref] = React.useState(getThemePreference)
  React.useEffect(() => onThemePreferenceChange(() => setPref(getThemePreference())), [])
  const dark = pref === "dark"

  if (compact) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={dark}
        aria-label={t("Dark theme")}
        onClick={() => setThemePreference(dark ? "light" : "dark")}
        className={cn(
          "press inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:text-ink hover:bg-canvas-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        {dark ? <Sun className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" /> : <Moon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
      </button>
    )
  }

  return (
    <SegmentedControl
      label={t("Theme")}
      size="sm"
      value={pref}
      onChange={(v) => setThemePreference(/** @type {"light" | "dark"} */ (v))}
      className={cn("w-full [&>button]:flex-1 [&>button]:px-2", className)}
      options={[
        { value: "light", label: <span className="inline-flex items-center gap-1.5"><Sun className="h-4 w-4" aria-hidden="true" />{t("Light")}</span> },
        { value: "dark", label: <span className="inline-flex items-center gap-1.5"><Moon className="h-4 w-4" aria-hidden="true" />{t("Dark")}</span> },
      ]}
    />
  )
}

export default ThemeSwitcher
