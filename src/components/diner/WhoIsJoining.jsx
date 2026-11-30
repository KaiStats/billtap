import { Check, Clock } from "lucide-react";
import { Avatar } from "@/components/groups/ui";
import { t } from "../../../shared/i18n.js";

/**
 * The table, across the top of the bill: everyone in the split, their running
 * share, and whether their money is in.
 *
 * Two different payment facts get two different marks, as they always have on
 * this screen: a green tick is the host having confirmed the money arrived; an
 * amber clock is the diner saying they sent it, which the host still has to
 * check. They are spelled out for screen readers, never colour alone.
 *
 * Scrolls sideways rather than wrapping, so a table of ten does not push the
 * dishes off the first screen on a phone.
 *
 * @param {{
 *   participants: Array<{ participant_id: string, name?: string, amount_owed?: number, payment_status?: string }>,
 *   myId: string,
 *   showAmounts?: boolean,
 * }} props
 */
export default function WhoIsJoining({ participants, myId, showAmounts = true }) {
  const people = Array.isArray(participants) ? participants : [];
  if (people.length === 0) return null;

  // You first, then everyone else in the order they joined.
  const ordered = [
    ...people.filter((p) => p.participant_id === myId),
    ...people.filter((p) => p.participant_id !== myId),
  ];

  return (
    <section aria-labelledby="who-joining-title" className="rounded-2xl p-3" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)", boxShadow: "var(--card-shadow)" }}>
      <h2 id="who-joining-title" className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {people.length === 1 ? t("At the table") : t("At the table · {n}", { n: people.length })}
      </h2>
      {/* tabIndex: a row that scrolls must be reachable from the keyboard,
          or anyone past the fifth face cannot get to the rest (axe:
          scrollable-region-focusable). */}
      <ul
        tabIndex={0}
        aria-labelledby="who-joining-title"
        className="mt-2 flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 snap-x rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="who-joining"
      >
        {ordered.map((p) => {
          const me = p.participant_id === myId;
          const name = me ? t("You") : (p.name || t("Guest"));
          const paid = p.payment_status === "paid";
          const sent = p.payment_status === "pending_verification";
          const owes = Number(p.amount_owed) || 0;
          return (
            <li key={p.participant_id} className="snap-start shrink-0 w-16 flex flex-col items-center text-center">
              <span className="relative">
                <span
                  className="inline-flex rounded-full"
                  style={me ? { boxShadow: "0 0 0 2px hsl(var(--card)), 0 0 0 4px hsl(var(--primary))" } : undefined}
                >
                  <Avatar id={p.participant_id} name={p.name || "?"} size={40} />
                </span>
                {(paid || sent) && (
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center ${paid ? "bg-success text-white" : "bg-warning text-foreground"}`}
                    style={{ boxShadow: "0 0 0 2px hsl(var(--card))" }}
                  >
                    {paid ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : <Clock className="w-2.5 h-2.5" strokeWidth={3} />}
                  </span>
                )}
              </span>
              <span className={`mt-1.5 w-full truncate text-xs ${me ? "font-bold text-foreground" : "font-medium text-foreground/80"}`}>{name}</span>
              {showAmounts && (
                <span className="mono text-xs tabular-nums text-muted-foreground">${owes.toFixed(2)}</span>
              )}
              {paid && <span className="sr-only">{t("Confirmed by the host")}</span>}
              {sent && <span className="sr-only">{t("Sent — waiting for the host to confirm")}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
