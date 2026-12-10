import React from "react";

/**
 * What a list says before it has anything in it.
 *
 * One sentence about what will appear and when, and at most one action. A new
 * restaurant sees these on day one, so each one should read as "here is what
 * this becomes", never as an error or a blank box. BillTap 2.0 spec,
 * "States every screen defines".
 *
 * @param {{ children: any, icon?: any, action?: { label: string, onClick: () => void } | null,
 *   className?: string }} props
 */
export default function EmptyState({ children, icon: Icon = null, action = null, className = "" }) {
  return (
    <div
      className={`rounded-2xl px-4 py-5 flex items-start gap-3 bg-card-fill border border-dashed border-card-edge ${className}`}
    >
      {Icon ? <Icon className="w-5 h-5 shrink-0 mt-0.5 text-ink-3" aria-hidden="true" /> : null}
      <div className="min-w-0">
        <p className="text-sm text-ink-2">{children}</p>
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            className="mt-3 px-4 py-2 rounded-full text-sm font-semibold bg-primary text-primary-foreground"
          >
            {action.label}
          </button>
        ) : null}
      </div>
    </div>
  );
}
