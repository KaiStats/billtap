import { Link } from "react-router";
import { AlertTriangle } from "lucide-react";
import StatTile from "@/components/owner/StatTile";
import IssueCard from "@/components/owner/IssueCard";
import EmptyState from "@/components/owner/EmptyState";
import { whenMs } from "@/lib/ownerTrend";
import LockedSection from "./LockedSection";

/** Guest Recovery: who rated you low, and what happened next. */
export default function RecoverySection({ recoveryOn, stats, tickets, focusRating, recoveryBusy, setRecovery, events = {}, addNote }) {
  return recoveryOn ? (<>
        {/* Needs attention */}
        <section className="mt-8">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" style={{ color: "var(--error-text)" }} /> Needs attention
          </h2>
          {stats.low.length > 0 && (
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <StatTile label="Unhappy guests caught" value={stats.recovery.low} tone="bad"
                hint={stats.recovery.pickupMinutes !== null ? `Median pick-up ${stats.recovery.pickupMinutes} min` : "Tap “I’m handling it” to start the clock"} />
              <StatTile label="Tables saved" value={stats.recovery.tablesSaved}
                hint={stats.recovery.partial ? `+${stats.recovery.partial} partly recovered` : "Recorded as recovered"} tone="good" />
              <StatTile label="Recovery rate"
                value={stats.recovery.recoveryRate === null ? "—" : `${Math.round(stats.recovery.recoveryRate * 100)}%`}
                hint={stats.recovery.resolved ? `of ${stats.recovery.resolved} with an outcome` : "Mark outcomes below"} />
              <StatTile label="Top problem" value={stats.recovery.topIssues[0]?.count ?? "—"}
                hint={stats.recovery.topIssues[0]?.label || "Guests can now pick one"} />
              <StatTile label="When it happens" value={stats.worst?.count ?? "—"}
                hint={stats.worst ? stats.worst.label : "Shows once a shift repeats"} />
              <StatTile label="Unhappy guests who came back" tone="good"
                value={stats.back.unhappyTracked ? `${stats.back.unhappyReturned} of ${stats.back.unhappyTracked}` : "—"}
                hint="Counted when they leave an email and rate again" />
              <StatTile label="Returning guests" value={stats.back.returning} hint="On your list, more than one visit" />
            </div>
          )}
          {stats.low.length === 0 ? (
            <EmptyState className="mt-3">
              Nothing yet. Low ratings land here the moment they happen, and you&apos;re paged at the same time.
            </EmptyState>
          ) : (
            <div className="mt-4 space-y-3">
              {stats.low.slice()
                .sort((a, b) => Number(b.id === focusRating) - Number(a.id === focusRating) || whenMs(b) - whenMs(a))
                .slice(0, 12).map((r) => (
                <div key={r.id}>
                  {r.id === focusRating && (
                    <p className="mb-1.5 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--notice-text)" }}>From your alert</p>
                  )}
                  <IssueCard rating={r} ticket={tickets[r.id]} focused={r.id === focusRating}
                    busy={recoveryBusy === r.id} onSetStatus={setRecovery}
                    events={events[r.id]} onAddNote={addNote} />
                </div>
              ))}
            </div>
          )}
        </section>

      </>) : (
        <LockedSection title="Guest Recovery isn't on your plan">
          {/* Was "…and keep it off Google". Promising to keep reviews off Google is
              the review suppression the FTC rule and Google's policy prohibit,
              and it is not what the product does: every guest is offered the
              same Google link (RatingCapture). The value is the second chance. */}
          <p>Guest Recovery pages you the moment a guest rates you low, so you can make it right while they&apos;re still at the table.</p>
          <p className="mt-2">Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll add it, or pick a plan under <Link to="/restaurant-dashboard/settings" className="underline font-semibold" style={{ color: "var(--link-color)" }}>Settings</Link>.</p>
        </LockedSection>
  );
}
