import React, { useState } from "react";
import { Star } from "lucide-react";
import { NOTE_MAX, OUTCOMES, issueLabel, outcomeLabel } from "../../../shared/guest-recovery.js";
import { formatWhen } from "@/lib/ownerTime";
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
 * `events` is what happened to it, oldest first (migration 0042): each status
 * the manager set and each note they wrote. `onAddNote` saves a note and
 * resolves to { ok } or { ok: false, error }; the note joins the list only
 * once the server has it, and on a failure the text stays in the box.
 *
 * @param {{ rating: any, ticket?: { table?: string|null, server?: string|null,
 *   number?: string|null, total?: string|null }, focused?: boolean, busy?: boolean,
 *   onSetStatus: (ratingId: string, status: string) => void,
 *   events?: Array<{ id?: string|null, kind: string, status?: string, note?: string, created_at?: number|null }>,
 *   onAddNote?: (ratingId: string, note: string) => Promise<{ ok: boolean, error?: string }> }} props
 */
export default function IssueCard({ rating: r, ticket = null, focused = false, busy = false, onSetStatus, events = [], onAddNote }) {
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
          {formatWhen(r.created_at)}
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
      {(events.length > 0 || onAddNote) && (
        <RecoveryHistory ratingId={r.id} events={events} onAddNote={onAddNote} />
      )}
      {r.guest_email && (
        <a href={`mailto:${r.guest_email}`} className="mt-2 inline-block text-sm font-semibold" style={{ color: "var(--money-owed)" }}>
          Reply to {r.guest_email}
        </a>
      )}
    </div>
  );
}

/** What happened to this guest, and a box to add to it. */
function RecoveryHistory({ ratingId, events, onAddNote }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const boxId = `note-${ratingId}`;

  const submit = async (e) => {
    e.preventDefault();
    const note = text.trim();
    if (!note || saving || !onAddNote) return;
    setSaving(true);
    setError("");
    const result = await onAddNote(ratingId, note);
    setSaving(false);
    if (result?.ok) setText("");
    else setError(result?.error || "Couldn't save the note. Try again.");
  };

  return (
    <div className="mt-3 pt-3 border-t border-card-edge" data-recovery-history>
      {events.length > 0 && (
        <>
          <h4 className="text-xs font-bold uppercase tracking-wide text-ink-3">History</h4>
          <ol className="mt-2 space-y-2">
            {events.map((ev, i) => (
              <li key={ev.id || i} className="text-sm" data-event={ev.kind}>
                <span className="block text-xs text-ink-3">{formatWhen(ev.created_at)}</span>
                {ev.kind === "note"
                  ? <span className="block whitespace-pre-wrap break-words text-ink">{ev.note}</span>
                  : <span className="block text-ink-2">Marked <strong className="text-ink">{outcomeLabel(ev.status)}</strong></span>}
              </li>
            ))}
          </ol>
        </>
      )}
      {onAddNote && (
        <form onSubmit={submit} className={events.length > 0 ? "mt-3" : ""}>
          <label htmlFor={boxId} className="block text-xs font-semibold text-ink-2">Add a note</label>
          <textarea
            id={boxId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder="What you offered, what they said"
            className="mt-1 w-full rounded-xl px-3 py-2 text-sm text-ink bg-card-fill border border-card-edge"
          />
          {error && <p role="alert" className="mt-1 text-sm text-error-ink">{error}</p>}
          <button
            type="submit"
            disabled={saving || !text.trim()}
            className="mt-2 px-4 py-2 rounded-full text-sm font-semibold bg-secondary text-ink disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save note"}
          </button>
        </form>
      )}
    </div>
  );
}
