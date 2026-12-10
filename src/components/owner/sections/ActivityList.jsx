import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { whenMs } from "@/lib/ownerTrend";
import { formatWhen } from "@/lib/ownerTime";
import { issueLabel } from "../../../../shared/guest-recovery.js";
import { Pill as UiPill } from "@/components/ui/pill";

/** Ratings as a list: stars, when, where they sat, what they said. */
export default function ActivityList({ ratings, tickets = {}, threshold = 3, compact = false }) {
  // BillTap 2.0 (Figma "21 · Live Activity"): one card of rows. What the
  // guest gave and what was wrong lead in ink; table and server under it; the
  // time and what BillTap did (paged you / sent to Google) on the right.
  // Magic UI (BillTap 2.0, owner screens only): a rating that arrives while
  // the list is open slides in at the top, and a screen reader hears it. What
  // was there when the list first drew never moves. Reduced motion: it just
  // appears.
  const reduced = useReducedMotion();
  const seen = useRef(/** @type {Set<string> | null} */ (null));
  if (seen.current === null) seen.current = new Set(ratings.map((r) => r.id));
  const fresh = ratings.filter((r) => !seen.current.has(r.id));
  useEffect(() => { ratings.forEach((r) => seen.current.add(r.id)); });
  const heard = fresh.length === 1
    ? `New rating: ${fresh[0].stars} of 5 stars${fresh[0].issue ? `, ${issueLabel(fresh[0].issue)}` : ""}.`
    : fresh.length > 1 ? `${fresh.length} new ratings.` : "";

  return (
    <>
    <p role="status" className="sr-only">{heard}</p>
    <ul className={compact
      ? "mt-3 divide-y divide-card-edge"
      : "mt-4 rounded-2xl overflow-hidden divide-y divide-card-edge bg-card-fill border border-card-edge shadow-surface"}>
      {ratings.map((r) => {
        const t = tickets[r.id];
        const where = t ? [t.table && `Table ${t.table}`, t.server && `Server ${t.server}`].filter(Boolean).join(" · ") : "";
        const low = (r.stars || 0) <= threshold;
        const isNew = !seen.current.has(r.id);
        return (
          <motion.li key={r.id} data-activity={r.id} data-new={isNew ? "true" : undefined} className={compact ? "py-3" : "px-4 py-3.5"}
            initial={isNew && !reduced ? { opacity: 0, y: -12 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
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
          </motion.li>
        );
      })}
    </ul>
    </>
  );
}

/** A small status pill with a dot, as in the design's activity rows. */
function Pill({ tone, children }) {
  return (
    <UiPill tone={tone === "bad" ? "danger" : "success"} dot className="py-0.5 font-bold whitespace-nowrap">
      {children}
    </UiPill>
  );
}
