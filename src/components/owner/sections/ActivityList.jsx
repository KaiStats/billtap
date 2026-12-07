import { whenMs } from "@/lib/ownerTrend";
import { formatWhen } from "@/lib/ownerTime";
import { issueLabel } from "../../../../shared/guest-recovery.js";

/** Ratings as a list: stars, when, where they sat, what they said. */
export default function ActivityList({ ratings, tickets = {}, threshold = 3, compact = false }) {
  // BillTap 2.0 (Figma "21 · Live Activity"): one card of rows. What the
  // guest gave and what was wrong lead in ink; table and server under it; the
  // time and what BillTap did (paged you / sent to Google) on the right.
  return (
    <ul className={compact
      ? "mt-3 divide-y divide-card-edge"
      : "mt-4 rounded-2xl overflow-hidden divide-y divide-card-edge bg-card-fill border border-card-edge shadow-surface"}>
      {ratings.map((r) => {
        const t = tickets[r.id];
        const where = t ? [t.table && `Table ${t.table}`, t.server && `Server ${t.server}`].filter(Boolean).join(" · ") : "";
        const low = (r.stars || 0) <= threshold;
        return (
          <li key={r.id} data-activity={r.id} className={compact ? "py-3" : "px-4 py-3.5"}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-base font-bold text-ink">
                  <span className="sr-only">{`${r.stars} of 5 stars`}</span>
                  <span aria-hidden="true">{r.stars === 1 ? "1 star" : `${r.stars} stars`}</span>
                  {r.issue && <> · {issueLabel(r.issue)}</>}
                </p>
                {where && <p className="mt-0.5 text-sm text-ink-2">{where}</p>}
                {r.comment && !compact && <p className="mt-1 text-sm text-ink-2 break-words">&ldquo;{r.comment}&rdquo;</p>}
              </div>
              <div className="shrink-0 flex flex-col items-end gap-1.5">
                <span className="mono text-xs text-ink-2 whitespace-nowrap">{formatWhen(whenMs(r))}</span>
                {low && <Pill tone="bad">Alert sent</Pill>}
                {r.routed_to_google && <Pill tone="good">Sent to Google</Pill>}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A small status pill with a dot, as in the design's activity rows. */
function Pill({ tone, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${tone === "bad" ? "bg-danger-muted text-danger-muted-foreground" : "bg-success-muted text-success-muted-foreground"}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${tone === "bad" ? "bg-destructive" : "bg-success"}`} />
      {children}
    </span>
  );
}
