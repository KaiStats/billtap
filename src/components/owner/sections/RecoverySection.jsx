import { useRef } from "react";
import { Link } from "react-router";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import StatTile from "@/components/owner/StatTile";
import IssueCard from "@/components/owner/IssueCard";
import EmptyState from "@/components/owner/EmptyState";
import { whenMs } from "@/lib/ownerTrend";
import LockedSection from "./LockedSection";

/** Statuses that still need someone: nobody yet, somebody on it, or a follow-up owed. */
const WAITING = new Set([null, undefined, "", "handling", "follow_up"]);

/**
 * Guest Recovery: who rated you low, and what happened next.
 *
 * Phase 3D (Dec 2026): the list comes first. A manager opens this mid-shift to
 * find the guest who needs them, and seven stat tiles used to stand between
 * them and the first card on a phone. Now:
 *   1. Needs attention: nobody yet, being handled, or follow-up needed. The
 *      guest an alert link was about leads, then newest first.
 *   2. Handled: an outcome is recorded. Their outcome buttons fold away.
 *   3. How recovery is going: the same seven numbers, below the work.
 *
 * Which list a guest sits in is decided when the page opens and then held, so
 * a card a manager just marked "Recovered" stays under their thumb instead of
 * jumping to the other list. It moves on the next visit.
 */
export default function RecoverySection({ recoveryOn, stats, tickets, focusRating, recoveryBusy, setRecovery, events = {}, addNote }) {
  // Where each guest stood when the page opened (see above): id -> waiting?
  // A guest not in it arrived later, so it goes by its live status — a new
  // low rating must never land under "Handled".
  const atOpen = useRef(/** @type {Map<string, boolean>|null} */ (null));
  if (!atOpen.current && stats.low.length) {
    atOpen.current = new Map(stats.low.map((r) => [r.id, WAITING.has(r.recovery_status)]));
  }
  const isWaiting = (r) => atOpen.current?.get(r.id) ?? WAITING.has(r.recovery_status);

  const ordered = stats.low.slice()
    .sort((a, b) => Number(b.id === focusRating) - Number(a.id === focusRating)
      || Number(isWaiting(b)) - Number(isWaiting(a))
      || whenMs(b) - whenMs(a))
    .slice(0, 12);
  const waiting = ordered.filter(isWaiting);
  const handled = ordered.filter((r) => !isWaiting(r));

  const card = (r, settled) => (
    <div key={r.id}>
      {r.id === focusRating && (
        <p className="mb-1.5 text-xs font-bold uppercase tracking-[0.06em] text-notice-ink">From your alert</p>
      )}
      <IssueCard rating={r} ticket={tickets[r.id]} focused={r.id === focusRating} settled={settled && r.id !== focusRating}
        busy={recoveryBusy === r.id} onSetStatus={setRecovery}
        events={events[r.id]} onAddNote={addNote} />
    </div>
  );

  if (!recoveryOn) {
    return (
      <LockedSection title="Guest Recovery isn't on your plan">
        {/* Was "…and keep it off Google". Promising to keep reviews off Google is
            the review suppression the FTC rule and Google's policy prohibit,
            and it is not what the product does: every guest is offered the
            same Google link (RatingCapture). The value is the second chance. */}
        <p>Guest Recovery pages you the moment a guest rates you low, so you can make it right while they&apos;re still at the table.</p>
        <p className="mt-2">Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll add it, or pick a plan under <Link to="/restaurant-dashboard/settings" className="underline font-semibold text-link">Settings</Link>.</p>
      </LockedSection>
    );
  }

  // BillTap 2.0 (Figma "25 · Guest Recovery (desktop)"): on a laptop the
  // work is the wide column and "How recovery is going" is a rail beside it
  // that stays in view while you scroll the cards. Stacked on a phone, the
  // numbers below the work as before.
  return (<div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-8 lg:items-start">
    <div className="min-w-0">
    <section className="mt-8" aria-labelledby="recovery-waiting">
      <div className="flex items-center gap-2">
        <h2 id="recovery-waiting" className="font-display text-xl font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-error-ink" aria-hidden="true" /> Needs attention
        </h2>
        {waiting.length > 0 && (
          <span className="rounded-full min-w-6 px-2 py-0.5 text-center text-xs font-bold bg-danger-muted text-error-ink" data-waiting-count>
            {waiting.length}
          </span>
        )}
      </div>
      {stats.low.length === 0 ? (
        <EmptyState className="mt-3">
          Nothing yet. Low ratings land here the moment they happen, and you&apos;re paged at the same time.
        </EmptyState>
      ) : waiting.length === 0 ? (
        <EmptyState className="mt-3" icon={CheckCircle2}>
          All caught up. Nobody is waiting on you.
        </EmptyState>
      ) : (
        <div className="mt-4 space-y-4 max-w-3xl">{waiting.map((r) => card(r, false))}</div>
      )}
    </section>

    {handled.length > 0 && (
      <section className="mt-10" aria-labelledby="recovery-handled">
        <h2 id="recovery-handled" className="font-display text-xl font-bold">Handled</h2>
        <p className="mt-1 text-sm text-ink-2">An outcome is recorded. Change it if it turned out differently.</p>
        <div className="mt-4 space-y-4 max-w-3xl">{handled.map((r) => card(r, true))}</div>
      </section>
    )}
    </div>

    {stats.low.length > 0 && (
      <section className="mt-10 lg:mt-8 lg:sticky lg:top-6" aria-labelledby="recovery-numbers">
        <h2 id="recovery-numbers" className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">How recovery is going</h2>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-3 max-w-3xl">
          <StatTile size="md" label="Unhappy guests caught" value={stats.recovery.low} tone="bad"
            hint={stats.recovery.pickupMinutes !== null ? `Median pick-up ${stats.recovery.pickupMinutes} min` : "Tap “I’m handling it” to start the clock"} />
          <StatTile size="md" label="Tables saved" value={stats.recovery.tablesSaved}
            hint={stats.recovery.partial ? `+${stats.recovery.partial} partly recovered` : "Recorded as recovered"} tone="good" />
          <StatTile size="md" label="Recovery rate"
            value={stats.recovery.recoveryRate === null ? "—" : `${Math.round(stats.recovery.recoveryRate * 100)}%`}
            hint={stats.recovery.resolved ? `of ${stats.recovery.resolved} with an outcome` : "Mark outcomes above"} />
          <StatTile size="md" label="Top problem" value={stats.recovery.topIssues[0]?.count ?? "—"}
            hint={stats.recovery.topIssues[0]?.label || "Guests can now pick one"} />
          <StatTile size="md" label="When it happens" value={stats.worst?.count ?? "—"}
            hint={stats.worst ? stats.worst.label : "Shows once a shift repeats"} />
          <StatTile size="md" label="Unhappy guests who came back" tone="good"
            value={stats.back.unhappyTracked ? `${stats.back.unhappyReturned} of ${stats.back.unhappyTracked}` : "—"}
            hint="Counted when they leave an email and rate again" />
          <StatTile size="md" label="Returning guests" value={stats.back.returning} hint="On your list, more than one visit" />
        </div>
      </section>
    )}
  </div>);
}
