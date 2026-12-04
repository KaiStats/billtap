import { Star } from "lucide-react";
import { whenMs } from "@/lib/ownerTrend";
import { formatWhen } from "@/lib/ownerTime";
import { issueLabel } from "../../../../shared/guest-recovery.js";

/** Ratings as a list: stars, when, where they sat, what they said. */
export default function ActivityList({ ratings, tickets = {}, threshold = 3, compact = false }) {
  return (
    <ul className={compact ? "mt-3 space-y-2" : "mt-4 space-y-2"}>
      {ratings.map((r) => {
        const t = tickets[r.id];
        const where = t ? [t.table && `Table ${t.table}`, t.server && `Server ${t.server}`].filter(Boolean).join(" · ") : "";
        const low = (r.stars || 0) <= threshold;
        return (
          <li key={r.id} data-activity={r.id} className="p-3 rounded-xl" style={{ background: compact ? "transparent" : "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-0.5" role="img" aria-label={`${r.stars} of 5 stars`}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5" aria-hidden="true"
                    style={{ color: i < r.stars ? "#f0b429" : "var(--text-placeholder)", fill: i < r.stars ? "#f0b429" : "transparent" }} />
                ))}
              </span>
              <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>{formatWhen(whenMs(r))}</span>
              {where && <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{where}</span>}
              {low && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-danger-muted text-danger-muted-foreground">Alert sent</span>}
              {r.routed_to_google && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-success-muted text-success-muted-foreground">Sent to Google</span>}
            </div>
            {r.issue && <p className="mt-1 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--error-text)" }}>{issueLabel(r.issue)}</p>}
            {r.comment && !compact && <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>{r.comment}</p>}
          </li>
        );
      })}
    </ul>
  );
}
