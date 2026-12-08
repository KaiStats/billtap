import { useMemo } from "react";
import { Link } from "react-router";
import { AlertTriangle, TrendingUp } from "lucide-react";
import FinanceModule from "@/components/FinanceModule";
import RestaurantReport from "@/components/RestaurantReport";
import StatTile from "@/components/owner/StatTile";
import IssueCard from "@/components/owner/IssueCard";
import EmptyState from "@/components/owner/EmptyState";
import TrendChart from "@/components/owner/TrendChart";
import { whenMs, weeklyAverage, trendSummary } from "@/lib/ownerTrend";
import { reviewLift } from "@/lib/reviewLift";
import { shareCardLines, drawShareCard, shareCardImage } from "@/lib/shareCard";
import ActivityList from "./ActivityList";
import BillingCard from "./BillingCard";
import FinanceLocked from "./FinanceLocked";
import { SectionLabel } from "@/components/ui/section-label";

/** Overview: the numbers, who needs you now, the trend, today, and the money. */
export default function OverviewSection({
  restaurant, ratings, contacts, tickets, stats, plan, billing, startCheckout, openPortal,
  recoveryOn, financeOn, financeTrial, startFinanceTrial, recoveryBusy, setRecovery, events = {}, addNote,
}) {
  // The Overview's trend and its "today" line.
  const trend = useMemo(() => weeklyAverage(ratings, 8), [ratings]);
  const today = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const alertAt = restaurant?.rating_threshold ?? 3;
    const rows = ratings.filter((r) => whenMs(r) >= start.getTime());
    return { n: rows.length, low: rows.filter((r) => (r.stars || 0) <= alertAt).length, google: rows.filter((r) => r.routed_to_google).length };
  }, [ratings, restaurant]);
  // The outcome, not the activity. Null when there is no baseline to compare
  // against — see src/lib/reviewLift.js.
  const lift = useMemo(() => reviewLift(restaurant), [restaurant]);

  /**
   * The results, as something an operator can hand to another operator.
   *
   * Restaurants talk to restaurants, and this panel is the artifact that
   * conversation needs. A GM who can only describe it from memory refers
   * nobody; a GM with a picture on their phone refers the place next door.
   *
   * The card names the restaurant, because a peer's first question is "whose
   * numbers are these" and an anonymous chart answers nothing.
   */
  const shareLift = async () => {
    if (!lift) return;
    const lines = shareCardLines({
      title: restaurant?.name,
      fairness: null,
    });
    lines.headline = `+${lift.countDelta} Google reviews`;
    lines.sub = lift.ratingDelta
      ? `${lift.countStart} → ${lift.countNow} reviews, ${lift.ratingStart?.toFixed(1)} → ${lift.ratingNow?.toFixed(1)} stars.`
      : `${lift.countStart} → ${lift.countNow} reviews since we started using BillTap.`;
    lines.stats = [
      { label: "Before", value: String(lift.countStart) },
      { label: "Now", value: String(lift.countNow) },
      ...(lift.ratingNow !== null ? [{ label: "Stars", value: lift.ratingNow.toFixed(1) }] : []),
    ];

    const blob = await drawShareCard(lines);
    await shareCardImage({
      blob,
      text: `${restaurant?.name || "We"} went from ${lift.countStart} to ${lift.countNow} Google reviews with BillTap.`,
    });
  };

  // Stripe sends the owner back to /restaurant-dashboard (Overview), so the
  // answer about their payment has to show there, not only under Settings.
  const billingNews = ["verifying", "cancelled", "failed", "not_yours", "portal_failed"].includes(billing);
  const openLow = stats.low.filter((r) => !r.recovery_status).sort((a, b) => whenMs(b) - whenMs(a));
  const latest = ratings.slice().sort((a, b) => whenMs(b) - whenMs(a));

  return (<>
        {billingNews && (<>
        {/* Billing */}
        <BillingCard restaurant={restaurant} plan={plan} billing={billing} startCheckout={startCheckout} openPortal={openPortal} />

        </>)}
        {/* BillTap 2.0 (Figma "24 · Overview (desktop)"): on a laptop the
            guests who need you and the four numbers sit side by side, so
            neither pushes the other below the fold. Stacked on a phone. */}
        <div className={recoveryOn ? "lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-6 lg:items-start" : ""}>
          {/* Who needs you right now */}
          {recoveryOn && (
            <section className="mt-8 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="font-display text-xl font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-error-ink" aria-hidden="true" /> Needs you now
                </h2>
                <Link to="/restaurant-dashboard/recovery" className="text-sm font-semibold underline text-link">
                  All of Guest Recovery
                </Link>
              </div>
              {openLow.length === 0 ? (
                <EmptyState className="mt-3">No unhappy guest is waiting on you. When one rates you low, they land here and you&apos;re paged.</EmptyState>
              ) : (
                <div className="mt-4 space-y-3">
                  {openLow.slice(0, 3).map((r) => (
                    <IssueCard key={r.id} rating={r} ticket={tickets[r.id]}
                      busy={recoveryBusy === r.id} onSetStatus={setRecovery}
                      events={events[r.id]} onAddNote={addNote} />
                  ))}
                  {openLow.length > 3 && (
                    <p className="text-sm text-ink-2">
                      {openLow.length - 3} more waiting in <Link to="/restaurant-dashboard/recovery" className="underline font-semibold text-link">Guest Recovery</Link>.
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Numbers. After the people: the design puts "who needs you now"
              first, because a number can wait and a guest cannot. */}
          <div className={`mt-8 grid grid-cols-2 gap-3 ${recoveryOn ? "lg:mt-[6.4rem]" : "lg:grid-cols-4"}`}>
            <StatTile label="Average rating" tone="neutral"
              value={stats.n ? stats.avg.toFixed(1) : "—"}
              hint={`${stats.n} rating${stats.n === 1 ? "" : "s"}`} />
            <StatTile label="Went to Google" tone="good" value={stats.routed} hint="Tapped through to your listing" />
            <StatTile label="Paged you" tone="bad" value={stats.low.length} hint="Heard before they left" />
            <StatTile label="Guest emails" tone="info" value={contacts.length} hint="Your list" />
          </div>
        </div>

        {/*
          What actually happened to their listing.

          The four numbers above are activity — how many guests rated, how many
          tapped through. This is the outcome, and it is the one an operator
          decides renewal on. See src/lib/reviewLift.js for why it renders
          nothing at all rather than assuming a baseline.
        */}
        {lift ? (
          <div className="mt-3 p-5 rounded-2xl bg-success-muted border border-success/20">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <SectionLabel as="div">Your Google listing since BillTap</SectionLabel>
                <div className="mt-2 flex items-baseline gap-3 flex-wrap">
                  {lift.countDelta !== null && (
                    <span className={`mono text-3xl font-bold ${lift.countDelta < 0 ? "text-error-ink" : "text-owed"}`}>
                      {lift.countDelta > 0 ? "+" : ""}{lift.countDelta} review{Math.abs(lift.countDelta) === 1 ? "" : "s"}
                    </span>
                  )}
                  {lift.ratingDelta !== null && lift.ratingDelta !== 0 && (
                    <span className={`text-lg font-bold ${lift.ratingDelta < 0 ? "text-error-ink" : "text-owed"}`}>
                      {lift.ratingDelta > 0 ? "+" : ""}{lift.ratingDelta.toFixed(1)} stars
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm text-ink-2">
                  {lift.countDelta !== null && <>{lift.countStart} → {lift.countNow} reviews. </>}
                  {lift.ratingDelta !== null && <>{lift.ratingStart?.toFixed(1)} → {lift.ratingNow?.toFixed(1)} stars. </>}
                </div>
              </div>
              {/* Stale is not hidden. A hand-typed number that nobody has
                  refreshed in a month should say so rather than be presented
                  as though it were live. */}
              {lift.stale && (
                <div className="text-xs font-semibold px-3 py-1.5 rounded-full bg-warning-muted text-notice-ink">
                  {lift.ageDays === null ? "Update your numbers" : `${lift.ageDays} days old — update below`}
                </div>
              )}
            </div>

            {/*
              Operators talk to operators.

              This panel is the artifact one GM shows another, and until now it
              could only be described from memory. Exporting it turns a happy
              restaurant into a referral without anyone from BillTap in the
              room — which is the only B2B channel that scales without more
              door-knocking.

              Only offered once there is something real to show: a stale or
              flat result exported to a peer is worse than no export at all.
            */}
            {lift.countDelta > 0 && !lift.stale && (
              <button
                onClick={shareLift}
                className="mt-4 h-11 px-4 rounded-xl font-semibold text-sm bg-card-fill border border-success/30 text-owed"
              >
                Share these results
              </button>
            )}
          </div>
        ) : null}


        {/* How guests feel, and what happened today */}
        <section className="mt-10 grid lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-notice-ink" aria-hidden="true" /> How guests feel
            </h2>
            <div className="mt-3">
              <TrendChart points={trend} title="Average rating" unit="stars" summary={trendSummary(trend)} />
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Today</h2>
              <Link to="/restaurant-dashboard/activity" className="text-sm font-semibold underline text-link">Live Activity</Link>
            </div>
            <p className="mt-1 text-sm text-ink-2">
              {today.n === 0 ? "No ratings yet today." : `${today.n} rating${today.n === 1 ? "" : "s"} today: ${today.low} paged you, ${today.google} went to Google.`}
            </p>
            <ActivityList ratings={latest.slice(0, 5)} tickets={tickets} threshold={restaurant.rating_threshold ?? 3} compact />
          </div>
        </section>

        {/* The money */}
        {financeOn ? (
          <FinanceModule view="overview" ratings={ratings} threshold={restaurant?.rating_threshold ?? 3} />
        ) : (
          <FinanceLocked restaurant={restaurant} financeOn={financeOn} financeTrial={financeTrial} startFinanceTrial={startFinanceTrial}>
            <p>See your food, labor and prime cost beside your guest ratings, from the P&amp;L you already get.</p>
          </FinanceLocked>
        )}

        {/* What changed this month, computed on the server (plan step 4.2). */}
        <RestaurantReport />
  </>);
}
