import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * What a screen or a list says before it has anything in it — on both sides
 * of BillTap, diner and owner.
 *
 * One line saying what will appear here and when, an optional sentence more,
 * and at most one action. A new restaurant and a first-time diner both see
 * these on day one, so they read as "here is what this becomes", never as an
 * error or a blank box. (Errors are ErrorNotice's job.)
 *
 * `art` takes the <Illustration> the consumer screens already use; `icon` a
 * lucide icon for the denser owner screens. Neither is required.
 *
 * @param {{
 *   title: any,
 *   children?: any,
 *   icon?: any,
 *   art?: any,
 *   action?: any,
 *   compact?: boolean,
 *   className?: string,
 * }} props
 */
export default function EmptyState({ title, children, icon: Icon = null, art = null, action = null, compact = false, className = "" }) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-2xl border border-dashed border-card-edge bg-card-fill text-center",
        compact ? "px-4 py-5" : "px-6 py-10",
        className,
      )}
    >
      {art ? <div className="mx-auto mb-4 max-w-[180px]">{art}</div> : null}
      {!art && Icon ? (
        <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-secondary">
          <Icon className="size-5 text-ink-3" aria-hidden="true" />
        </span>
      ) : null}
      <p className="text-base font-semibold text-ink">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{children}</div> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}
