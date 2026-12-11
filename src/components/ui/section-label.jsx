import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * The section label: "You're owed", "What happened?". The body face, a step
 * smaller, semibold, sentence case and untracked. Tracked capitals read as a
 * generated template (Hallmark Floor 9), so labels say their words plainly.
 * ink-2 passes 4.5:1 on paper and on white. On the restaurant side
 * ([data-fluid-type]) index.css restores the original tracked capitals.
 *
 * Renders a <p> by default; pass `as="h2"` (or h3) when the label is the
 * heading of what follows, so it is announced as one.
 *
 * @param {React.HTMLAttributes<HTMLElement> & { as?: any, htmlFor?: string }} props
 */
function SectionLabel({ as: Comp = "p", className, ...props }) {
  return (
    <Comp
      className={cn("section-label text-sm font-semibold text-ink-2", className)}
      {...props}
    />
  )
}

export { SectionLabel }
