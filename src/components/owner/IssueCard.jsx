import React, { useEffect, useRef, useState } from "react";
import { Check, Mail, Star } from "lucide-react";
import { NOTE_MAX, OUTCOMES, issueLabel, outcomeLabel } from "../../../shared/guest-recovery.js";
import { formatWhen } from "@/lib/ownerTime";
import StatusChip from "./StatusChip.jsx";
import { BorderBeam } from "@/components/magicui/border-beam";

/**
 * One unhappy guest, and what the manager does about it.
 *
 * Shown in three places: the Overview's "Needs you now", the Guest Recovery
 * list, and the live preview on /restaurants. Three copies would drift.
 *
 * The id stays `rating-<id>`: the alert email and text link to
 * /restaurant-dashboard?rating=<id>, and the dashboard scrolls to that id.
 *
 * Phase 3D redesign (Dec 2026), read top to bottom the way a manager does
 * mid-shift: how bad (stars, the problem, when), where (table, server, check),
 * what they said (their words, as a quote), then one obvious next step.
 *   - Not picked up: a full-width "I'm handling it". The outcomes sit below it
 *     under "What happened?", because "Guest had left" is often the first and
 *     only thing to record.
 *   - `settled` (handled before this page opened; RecoverySection decides): the
 *     outcomes fold behind "Change outcome", so a list of finished guests reads
 *     as a log, not a wall of buttons.
 *   - Notes open on demand; the history is always shown.
 *
 * White with a red edge while someone still needs to act, a quiet edge once
 * it is settled, gold for the guest an alert link was about (`focused`).
 *
 * `ticket` is where they sat — table, server, check number, total — from the
 * split the rating came from. Absent for a rating that did not come from a
 * split, and then the line is simply not drawn.
 *
 * `events` is what happened to it, oldest first (migration 0042). `onAddNote`
 * saves a note and resolves to { ok } or { ok: false, error }; the note joins
 * the list only once the server has it, and on a failure the text stays.
 *
 * @param {{ rating: any, ticket?: { table?: string|null, server?: string|null,
 *   number?: string|null, total?: string|null }, focused?: boolean, busy?: boolean,
 *   settled?: boolean,
 *   onSetStatus: (ratingId: string, status: string) => void,
 *   events?: Array<{ id?: string|null, kind: string, status?: string, note?: string, created_at?: number|null }>,
 *   onAddNote?: (ratingId: string, note: string) => Promise<{ ok: boolean, error?: string }> }} props
 */
export default function IssueCard({ rating: r, ticket = null, focused = false, busy = false, settled = false, onSetStatus, events = [], onAddNote }) {
  const [showOutcomes, setShowOutcomes] = useState(!settled);
  const where = ticket
    ? [ticket.table && `Table ${ticket.table}`, ticket.server && `Server ${ticket.server}`,
       ticket.number && `Check #${ticket.number}`, ticket.total && `$${ticket.total}`].filter(Boolean).join(" · ")
    : "";
  const edge = focused
    ? "border-2 border-primary"
    : settled ? "border border-card-edge" : "border border-destructive/60";
  const outcomesId = `outcomes-${r.id}`;
  // Magic UI (BillTap 2.0, owner screens only): a beam travels the red edge
  // while nobody has picked the guest up, and stops the moment someone taps
  // "I'm handling it". Motion means "still waiting on you", nothing else.
  const waiting = !settled && !r.recovery_status;

  return (
    <article id={`rating-${r.id}`} className={`relative p-4 sm:p-5 rounded-2xl bg-card-fill shadow-surface ${edge}`}>
      {waiting && <BorderBeam size={90} duration={7} borderWidth={2} colorFrom="#E5484D" colorTo="#F0B429" />}
      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
        <span className="flex items-center gap-0.5" role="img" aria-label={`${r.stars} of 5 stars`}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Star
              key={i}
              className={`w-4 h-4 ${i < r.stars ? "fill-primary stroke-ink" : "fill-transparent stroke-ink-3"}`}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          ))}
        </span>
        {r.issue && (
          <span className="text-sm font-bold text-ink">{issueLabel(r.issue)}</span>
        )}
        <span className="ml-auto mono text-xs text-ink-2 whitespace-nowrap">{formatWhen(r.created_at)}</span>
      </div>

      {where && <p className="mt-2 text-sm text-ink-2" data-ticket>{where}</p>}
      {r.comment && (
        <blockquote className="mt-3 pl-3 border-l-2 border-card-edge text-lg leading-snug text-ink break-words">
          {r.comment}
        </blockquote>
      )}

      {/* Claim it, then record what happened. */}
      <div className="mt-4 pt-4 border-t border-card-edge">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusChip status={r.recovery_status} claimedAt={r.recovery_claimed_at} />
          {settled && (
            <button
              type="button"
              onClick={() => setShowOutcomes((v) => !v)}
              aria-expanded={showOutcomes}
              aria-controls={outcomesId}
              className="ml-auto text-sm font-semibold text-link underline-offset-2 hover:underline"
            >
              {showOutcomes ? "Done" : "Change outcome"}
            </button>
          )}
        </div>

        {!r.recovery_status && (
          <button
            type="button"
            onClick={() => onSetStatus(r.id, "handling")}
            disabled={busy}
            className="mt-3 w-full sm:w-auto sm:px-10 h-12 rounded-xl text-base font-semibold disabled:opacity-50 bg-primary text-ink shadow-surface"
          >
            I&apos;m handling it
          </button>
        )}

        {showOutcomes && (
          <div id={outcomesId} className="mt-3">
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">What happened?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {OUTCOMES.map((o) => {
                const on = r.recovery_status === o.id;
                return (
                  <button
                    type="button"
                    key={o.id}
                    onClick={() => onSetStatus(r.id, o.id)}
                    disabled={busy}
                    aria-pressed={on}
                    className={`inline-flex items-center justify-center gap-1.5 px-4 min-h-11 rounded-full text-sm font-semibold border disabled:opacity-50 ${on
                      ? "bg-ink text-card-fill border-ink"
                      : "bg-card-fill text-ink border-card-edge hover:border-ink/30"}`}
                  >
                    {on && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {(events.length > 0 || onAddNote) && (
        <RecoveryHistory ratingId={r.id} events={events} onAddNote={onAddNote} />
      )}
      {r.guest_email && (
        <a href={`mailto:${r.guest_email}`} className="mt-3 inline-flex items-center gap-2 min-h-11 text-sm font-semibold text-link underline underline-offset-2 break-all">
          <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
          Reply to {r.guest_email}
        </a>
      )}
    </article>
  );
}

/** What happened to this guest, and a note box that opens on demand. */
function RecoveryHistory({ ratingId, events, onAddNote }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const box = useRef(/** @type {HTMLTextAreaElement|null} */ (null));
  const boxId = `note-${ratingId}`;

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    const note = text.trim();
    if (!note || saving || !onAddNote) return;
    setSaving(true);
    setError("");
    const result = await onAddNote(ratingId, note);
    setSaving(false);
    if (result?.ok) {
      setText("");
      setOpen(false);
    } else {
      setError(result?.error || "Couldn't save the note. Try again.");
    }
  };

  return (
    <div className="mt-4 pt-4 border-t border-card-edge" data-recovery-history>
      {events.length > 0 && (
        <>
          <h4 className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">History</h4>
          <ol className="mt-2 space-y-3">
            {events.map((ev, i) => (
              <li key={ev.id || i} className="text-sm" data-event={ev.kind}>
                <span className="block mono text-xs text-ink-2">{formatWhen(ev.created_at)}</span>
                {ev.kind === "note"
                  ? <span className="block whitespace-pre-wrap break-words text-ink">{ev.note}</span>
                  : <span className="block text-ink-2">Marked <strong className="text-ink">{outcomeLabel(ev.status)}</strong></span>}
              </li>
            ))}
          </ol>
        </>
      )}
      {onAddNote && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-controls={`${boxId}-form`}
          aria-expanded="false"
          className={`${events.length > 0 ? "mt-3 " : ""}h-11 px-4 rounded-xl text-sm font-semibold text-ink bg-card-fill border border-card-edge hover:bg-secondary`}
        >
          Add a note
        </button>
      )}
      {onAddNote && open && (
        <form id={`${boxId}-form`} onSubmit={submit} className={events.length > 0 ? "mt-3" : ""}>
          <label htmlFor={boxId} className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-2">Your note</label>
          <textarea
            ref={box}
            id={boxId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={NOTE_MAX}
            rows={3}
            placeholder="What you offered, what they said"
            className="mt-1 w-full rounded-xl px-3 py-2.5 text-base text-ink bg-card-fill border border-input placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          />
          {error && <p role="alert" className="mt-1 text-sm text-error-ink">{error}</p>}
          <div className="mt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving || !text.trim()}
              className="h-11 px-4 rounded-xl text-sm font-semibold bg-primary text-ink disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save note"}
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); setError(""); }}
              disabled={saving}
              className="h-11 px-4 rounded-xl text-sm font-semibold text-ink-2 hover:bg-secondary"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
