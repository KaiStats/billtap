import React from "react";
import { Star } from "lucide-react";
import { OUTCOMES, issueLabel } from "../../../shared/guest-recovery.js";
import StatusChip from "./StatusChip.jsx";

/**
 * One unhappy guest, and what the manager does about it.
 *
 * Lifted out of RestaurantDashboard.jsx unchanged in what it does: the stars
 * and time, the issue they picked, their comment, where recovery stands, the
 * "I'm handling it" tap and the five outcomes, and the reply link when they
 * left an email. It is its own component because BillTap 2.0 shows it in three
 * places — the Overview's attention panel, the Guest Recovery list, and the
 * issue detail an alert link opens — and three copies would drift.
 *
 * The id stays `rating-<id>`: the alert email and text link to
 * /restaurant-dashboard?rating=<id>, and the dashboard scrolls to that id.
 *
 * White with a red edge rather than a red tint: the issue label and the
 * outcome sit on it, and on a tint they fell under 4.5:1. `focused` (the guest
 * an alert link was about) gets the gold edge.
 *
 * `ticket` is where they sat — table, server, check number, total — from the
 * split the rating came from (getRestaurantDashboardData's `tickets`). The
 * alert already said it; now the card does too. Absent for a rating that did
 * not come from a split, and then the line is simply not drawn.
 *
 * @param {{ rating: any, ticket?: { table?: string|null, server?: string|null,
 *   number?: string|null, total?: string|null }, focused?: boolean, busy?: boolean,
 *   onSetStatus: (ratingId: string, status: string) => void }} props
 */
export default function IssueCard({ rating: r, ticket = null, focused = false, busy = false, onSetStatus }) {
  const where = ticket
    ? [ticket.table && `Table ${ticket.table}`, ticket.server && `Server ${ticket.server}`,
       ticket.number && `Check #${ticket.number}`, ticket.total && `$${ticket.total}`].filter(Boolean).join(" · ")
    : "";
  return (
    <div
      id={`rating-${r.id}`}
      className="p-4 rounded-xl"
      style={{
        background: "var(--card-fill)",
        border: focused ? "2px solid #f0b429" : "1px solid hsl(var(--destructive) / .35)",
      }}
    >
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-0.5" role="img" aria-label={`${r.stars} of 5 stars`}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Star
              key={i}
              className="w-3.5 h-3.5"
              aria-hidden="true"
              style={{ color: i < r.stars ? "#f0b429" : "var(--text-placeholder)", fill: i < r.stars ? "#f0b429" : "transparent" }}
            />
          ))}
        </span>
        <span className="text-xs ml-1" style={{ color: "var(--text-tertiary)" }}>
          {r.created_at ? new Date(r.created_at).toLocaleString() : ""}
        </span>
      </div>
      {where && (
        <p className="mt-1.5 text-sm font-semibold" data-ticket style={{ color: "var(--text-primary)" }}>{where}</p>
      )}
      {r.issue && (
        <p className="mt-2 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--error-text)" }}>
          {issueLabel(r.issue)}
        </p>
      )}
      {r.comment && <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>{r.comment}</p>}

      {/* Guest recovery: claim it, then record what happened. */}
      <div className="mt-3 pt-3" style={{ borderTop: "1px solid var(--card-edge)" }}>
        <StatusChip status={r.recovery_status} claimedAt={r.recovery_claimed_at} />
        <div className="mt-2 flex flex-wrap gap-2">
          {!r.recovery_status && (
            <button
              type="button"
              onClick={() => onSetStatus(r.id, "handling")}
              disabled={busy}
              className="px-3 py-1.5 rounded-full text-xs font-bold disabled:opacity-50"
              style={{ background: "#f0b429", color: "var(--text-primary)" }}
            >
              I&apos;m handling it
            </button>
          )}
          {OUTCOMES.map((o) => (
            <button
              type="button"
              key={o.id}
              onClick={() => onSetStatus(r.id, o.id)}
              disabled={busy}
              aria-pressed={r.recovery_status === o.id}
              className="px-3 py-1.5 rounded-full text-xs font-semibold disabled:opacity-50"
              style={r.recovery_status === o.id
                ? { background: "var(--money-owed)", color: "#ffffff" }
                : { background: "hsl(var(--secondary))", color: "var(--text-secondary)" }}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {r.guest_email && (
        <a href={`mailto:${r.guest_email}`} className="mt-2 inline-block text-sm font-semibold" style={{ color: "var(--money-owed)" }}>
          Reply to {r.guest_email}
        </a>
      )}
    </div>
  );
}
