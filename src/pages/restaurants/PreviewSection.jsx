/**
 * "What you see": the restaurant app's own screens, with sample numbers.
 *
 * BillTap 2.0 spec, Homepage table: the dashboard preview is rebuilt from the
 * real Overview components, and Financial Intelligence gets one screen. These
 * are the components the owner app renders (src/components/owner), not
 * pictures of them, so the preview cannot drift from the product — change a
 * StatTile and this changes with it.
 *
 * Every number is the sample restaurant's (content.js: SAMPLE_RESTAURANT,
 * REPORT_SAMPLE, FINANCE_SAMPLE), and each panel says so in words a visitor
 * reads before the numbers — "Sample numbers" — the rule every marketing
 * page follows (src/frontPage.test.mjs, src/restaurantsPreview.test.mjs). Not
 * a claim about any customer's results: there is no customer here to quote.
 *
 * The issue card is live: "I'm handling it" and the outcome buttons work, on
 * local state only. Nothing is sent anywhere.
 */
import { useState } from "react";
import StatTile from "@/components/owner/StatTile";
import IssueCard from "@/components/owner/IssueCard";
import TrendChart from "@/components/owner/TrendChart";
import { trendSummary } from "@/lib/ownerTrend";
import { SAMPLE_RESTAURANT, FINANCE_SAMPLE } from "./content";
import { Reveal } from "./widgets";

/** Eight weeks of a sample restaurant's average rating, oldest first. */
const SAMPLE_WEEKS = [
  { label: "Oct 5", value: 4.3, count: 41 },
  { label: "Oct 12", value: 4.4, count: 47 },
  { label: "Oct 19", value: 4.2, count: 52 },
  { label: "Oct 26", value: 4.5, count: 44 },
  { label: "Nov 2", value: 4.6, count: 49 },
  { label: "Nov 9", value: 4.4, count: 55 },
  { label: "Nov 16", value: 4.7, count: 51 },
  { label: "Nov 23", value: 4.6, count: 38 },
];

/** One unhappy guest, as the dashboard lists them. Same table as the story above. */
const SAMPLE_ISSUE = {
  id: "sample-issue",
  stars: 2,
  issue: "slow_service",
  comment: "Waited 25 minutes for mains.",
  // Fixed, not "now": a preview that printed today's date would read as live.
  created_at: "2026-11-21T19:42:00",
  recovery_status: null,
};
const SAMPLE_TICKET = { table: "12", server: "Ana", number: "1047", total: "86.40" };

function SampleLabel() {
  return (
    <span className="rst-eyebrow px-2.5 py-1 rounded-full"
      style={{ background: "rgba(240,180,41,.16)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.4)" }}>
      Sample numbers
    </span>
  );
}

function Panel({ title, children, id }) {
  return (
    <div data-sample-panel={id} className="h-full rounded-2xl p-5 sm:p-6"
      style={{ background: "hsl(var(--background))", border: "1px solid var(--card-edge)", boxShadow: "var(--card-shadow)" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold" style={{ color: "var(--text-tertiary)" }}>{SAMPLE_RESTAURANT}</p>
          <h3 className="text-lg font-bold">{title}</h3>
        </div>
        <SampleLabel />
      </div>
      {children}
    </div>
  );
}

export default function PreviewSection() {
  const [issue, setIssue] = useState(SAMPLE_ISSUE);
  const setStatus = (_id, status) => setIssue((r) => ({
    ...r,
    recovery_status: status,
    recovery_claimed_at: r.recovery_claimed_at || "2026-11-21T19:45:00",
  }));

  return (
    <section id="screens" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
      <Reveal>
        <p className="rst-eyebrow" style={{ color: "var(--notice-text)" }}>What you see</p>
        <h2 className="mt-3 font-display text-3xl sm:text-5xl leading-[1.05]">Your dashboard, the night it pays for itself.</h2>
        <p className="mt-4 max-w-2xl text-base font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          These are the real screens, filled in with a sample restaurant. Tap &ldquo;I&apos;m handling it&rdquo; on the card:
          that is what your manager does when the alert comes in.
        </p>
      </Reveal>

      <div className="mt-10 grid lg:grid-cols-[1.35fr_1fr] gap-5">
        <Reveal>
          <Panel id="overview" title="Overview">
            <div className="mt-5 grid grid-cols-2 gap-3">
              <StatTile size="md" label="Average rating" value="4.6" hint="212 ratings" tone="brand" />
              <StatTile size="md" label="Went to Google" value="64" hint="Tapped through to your listing" tone="good" />
              <StatTile size="md" label="Paged you" value="3" hint="Heard before they left" tone="bad" />
              <StatTile size="md" label="Guest emails" value="88" hint="Your list" tone="info" />
            </div>
            <h4 className="mt-6 text-sm font-bold">Needs you now</h4>
            <div className="mt-2">
              <IssueCard rating={issue} ticket={SAMPLE_TICKET} onSetStatus={setStatus} />
            </div>
            <h4 className="mt-6 text-sm font-bold">How guests feel</h4>
            <div className="mt-2">
              <TrendChart points={SAMPLE_WEEKS} title="Average rating" unit="stars" summary={trendSummary(SAMPLE_WEEKS)} />
            </div>
          </Panel>
        </Reveal>

        <Reveal delay={0.08}>
          <Panel id="finance" title="Financial Intelligence">
            <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
              An optional add-on. Upload the month&apos;s P&amp;L; you confirm the figures and these follow.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              {/* "61.2% of sales": the figure is the tile's number, the rest
                  its caption, so it does not wrap inside a half-width tile. */}
              {FINANCE_SAMPLE.map(([label, value]) => {
                const [figure, ...rest] = value.split(" ");
                return <StatTile key={label} size="md" label={label} value={figure} hint={rest.join(" ") || undefined} />;
              })}
            </div>
            <p className="mt-5 text-sm" style={{ color: "var(--text-secondary)" }}>
              Each month sits beside that month&apos;s guest ratings, so a bad week in the kitchen and a bad week on
              the numbers show up in one place.
            </p>
            <p className="mt-4 text-xs" style={{ color: "var(--text-tertiary)" }}>
              A sample month for a sample restaurant: illustrative numbers, not a customer&apos;s results.
            </p>
          </Panel>
        </Reveal>
      </div>
    </section>
  );
}
