import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * The BillTap 2.0 segmented control: a tinted track, the chosen option a
 * white card in ink. For a choice between a few values that changes what is
 * shown or how something is set (Monthly / Yearly, This month / All time).
 *
 * Each option is a toggle button with aria-pressed inside a labelled group.
 * When the options switch between panels of content, use Tabs instead, so the
 * panels are announced as tab panels.
 *
 * @param {{
 *   label: string,
 *   options: Array<{ value: string, label: React.ReactNode, lang?: string }>,
 *   value: string,
 *   onChange: (value: string) => void,
 *   className?: string,
 *   size?: "touch" | "sm",
 * }} props
 */
function SegmentedControl({ label, options, value, onChange, className, size = "touch" }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("inline-flex items-center gap-1 rounded-xl border border-card-edge bg-secondary p-1", className)}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            lang={o.lang}
            aria-pressed={on}
            onClick={() => { if (!on) onChange(o.value) }}
            className={cn(
              "press rounded-lg px-4 font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              size === "sm" ? "min-h-10 text-sm" : "min-h-11 text-sm",
              on ? "bg-card-fill text-ink shadow-surface" : "text-ink-2 hover:text-ink",
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export { SegmentedControl }
