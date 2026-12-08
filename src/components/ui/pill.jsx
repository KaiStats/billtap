import * as React from "react"
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils"

/**
 * A status pill with an optional dot: "Alert sent", "Best value", "Sample
 * alert", "Settled". The words carry the meaning; the tint and the dot only
 * repeat it (WCAG 1.4.1). Each tone is a *-muted pair built to pass 4.5:1.
 *
 * Badge stays for the older, borderless tags; Pill is the 2.0 one.
 */
const pillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
  {
    variants: {
      tone: {
        neutral: "bg-secondary border border-card-edge text-ink",
        success: "bg-success-muted text-success-muted-foreground",
        warning: "bg-warning-muted text-warning-muted-foreground",
        danger: "bg-danger-muted text-danger-muted-foreground",
        info: "bg-info-muted text-info-muted-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  }
)

const DOT = {
  neutral: "bg-primary",
  success: "bg-success",
  warning: "bg-primary",
  danger: "bg-destructive",
  info: "bg-info",
}

/** @param {React.HTMLAttributes<HTMLSpanElement> & { tone?: "neutral"|"success"|"warning"|"danger"|"info", dot?: boolean }} props */
function Pill({ tone = "neutral", dot = false, className, children, ...props }) {
  return (
    <span className={cn(pillVariants({ tone }), className)} {...props}>
      {dot ? <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[tone])} /> : null}
      {children}
    </span>
  )
}

export { Pill, pillVariants }
