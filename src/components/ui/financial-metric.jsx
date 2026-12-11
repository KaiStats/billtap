import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * One labelled money figure, set as type rather than boxed (premium redesign,
 * Dec 2026): a quiet sentence-case label over the figure in Inter Tight with
 * tabular numerals. Put several side by side with `divide-x divide-hairline`
 * and they read as one row of facts.
 *
 * The figure arrives already formatted (shared/group-ledger.js formatCents or
 * Money). This component sets it and nothing else, so it can never disagree
 * with the sum behind it.
 *
 * `tone` names what the number IS to the reader; the label always says it in
 * words too, so colour is never the only signal. A new figure replays a short
 * rise (animate-value-tick, CSS, off under reduced motion); the text is the
 * final value from the first frame.
 *
 * @param {{
 *   label: React.ReactNode,
 *   figure: string,
 *   tone?: "default" | "owed" | "owe" | "muted",
 *   size?: "sm" | "md" | "lg" | "hero",
 *   hint?: React.ReactNode,
 *   className?: string,
 * }} props
 */
function FinancialMetric({ label, figure, tone = "default", size = "md", hint, className }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <p
        key={figure}
        className={cn(
          "figure mt-1 inline-block max-w-full truncate animate-value-tick",
          {
            sm: "text-lg font-semibold",
            md: "text-xl sm:text-2xl font-semibold",
            lg: "text-2xl sm:text-[28px] font-semibold",
            hero: "text-[44px] leading-none sm:text-[56px] font-medium",
          }[size],
          { default: "text-ink", owed: "text-owed", owe: "text-owe", muted: "text-ink-3" }[tone],
        )}
      >
        {figure}
      </p>
      {hint && <p className="mt-1 text-[13px] text-ink-3">{hint}</p>}
    </div>
  )
}

export { FinancialMetric }
