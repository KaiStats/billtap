import * as React from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * One line in a list of money movements (premium redesign, Dec 2026): a small
 * quiet mark, what it was, a line of who and where, and the amount in tabular
 * figures on the right. Made to sit on a hairline list (`divide-y
 * divide-hairline`), not in a card. A button when it opens something, so the
 * whole row is the target, at least 56px tall.
 *
 * @param {{
 *   icon?: React.ReactNode,
 *   title: React.ReactNode,
 *   meta?: React.ReactNode,
 *   amount?: React.ReactNode,
 *   amountClassName?: string,
 *   trailing?: React.ReactNode,
 *   onClick?: () => void,
 *   chevron?: boolean,
 *   className?: string,
 * }} props
 */
function TransactionRow({ icon, title, meta, amount, amountClassName, trailing, onClick, chevron = false, className }) {
  const body = (
    <>
      {icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-canvas-2 text-ink-2 [&_svg]:stroke-[1.75]">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{title}</span>
        {meta && <span className="mt-0.5 block truncate text-[13px] text-ink-2">{meta}</span>}
      </span>
      {amount != null && <span className={cn("amount shrink-0 text-[15px] font-medium text-ink", amountClassName)}>{amount}</span>}
      {trailing}
      {chevron && <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />}
    </>
  )
  const base = "flex w-full items-center gap-3.5 py-3 min-h-14 text-left"
  if (!onClick) return <div className={cn(base, className)}>{body}</div>
  return (
    <button
      type="button"
      data-no-constraint
      onClick={onClick}
      className={cn(base, "press transition-colors hover:bg-canvas-2/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring -mx-2 px-2 w-[calc(100%+1rem)] rounded-lg", className)}
    >
      {body}
    </button>
  )
}

export { TransactionRow }
