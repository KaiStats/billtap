import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * A screen's title block (premium redesign, Dec 2026): an optional small line
 * above, the title in Inter Tight, an optional line below, and up to a few
 * actions on the right. The title is the page's one <h1>. `wrap` lets a long
 * title take two lines instead of losing its end.
 *
 * @param {{
 *   title: React.ReactNode,
 *   eyebrow?: React.ReactNode,
 *   subtitle?: React.ReactNode,
 *   leading?: React.ReactNode,
 *   actions?: React.ReactNode,
 *   size?: "page" | "compact",
 *   wrap?: boolean,
 *   className?: string,
 * }} props
 */
function PageHeader({ title, eyebrow, subtitle, leading, actions, size = "page", wrap = false, className }) {
  return (
    <header className={cn("flex items-center gap-3", className)}>
      {leading}
      <div className="min-w-0 flex-1">
        {eyebrow && <p className="text-[13px] font-medium text-ink-3">{eyebrow}</p>}
        <h1
          className={cn(
            "font-display font-bold tracking-tight text-ink leading-[1.12]",
            wrap ? "line-clamp-2 break-words" : "truncate",
            size === "page" ? "text-[28px] sm:text-[32px] lg:text-[36px]" : "text-xl sm:text-2xl",
          )}
        >
          {title}
        </h1>
        {subtitle && <div className="mt-1 text-sm text-ink-2">{subtitle}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

export { PageHeader }
