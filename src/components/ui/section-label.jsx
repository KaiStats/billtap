import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * The BillTap 2.0 section label: "YOU'RE OWED", "WHAT HAPPENED?",
 * "BILLTAP FOR RESTAURANTS". Small, bold, uppercase, tracked, ink-2, which
 * passes 4.5:1 on paper and on white.
 *
 * Renders a <p> by default; pass `as="h2"` (or h3) when the label is the
 * heading of what follows, so it is announced as one.
 *
 * @param {React.HTMLAttributes<HTMLElement> & { as?: any, htmlFor?: string }} props
 */
function SectionLabel({ as: Comp = "p", className, ...props }) {
  return (
    <Comp
      className={cn("text-xs font-bold uppercase tracking-[0.06em] text-ink-2", className)}
      {...props}
    />
  )
}

export { SectionLabel }
