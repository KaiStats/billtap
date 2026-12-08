/**
 * Navigation bar and hero.
 *
 * BillTap 2.0 (Figma "28 · /restaurants (desktop)" and "30 · … (phone)"): a
 * paper hero, the promise in one line, and the alert the manager actually
 * gets beside it. It used to be a full-bleed photograph on the ink surface;
 * the photographs further down (the image band, "Perfect for") keep theirs.
 *
 * The card on the right is the real dashboard IssueCard with a sample guest,
 * labelled as one, and "I'm handling it" works on it, as it does on the
 * preview further down. Copy guards in src/csp.test.mjs read every file in
 * this folder.
 */
import { useState } from "react";
import { Link } from "react-router";
import { Phone } from "lucide-react";
import { Logo } from "@/components/MarketingChrome";
import IssueCard from "@/components/owner/IssueCard";
import { SelfServeLink } from "./widgets";
import { DotPattern } from "@/components/magicui/dot-pattern";

/** The same table and words as the preview below, so the page tells one story. */
const HERO_ISSUE = {
  id: "hero-sample",
  stars: 2,
  issue: "slow_service",
  comment: "Waited 25 minutes for mains.",
  // Fixed, not "now": a sample that printed today's date would read as live.
  created_at: "2026-11-21T19:42:00",
  recovery_status: null,
};
const HERO_TICKET = { table: "12" };

export default function HeroSection({ chooseIntent }) {
  const [issue, setIssue] = useState(HERO_ISSUE);
  const setStatus = (_id, status) => setIssue((r) => ({
    ...r,
    recovery_status: status,
    recovery_claimed_at: r.recovery_claimed_at || "2026-11-21T19:45:00",
  }));

  return (
    <>
      {/* ── Nav ─────────────────────────────────────────────── */}
      <nav aria-label="Main" className="sticky top-0 z-50 bg-background/90 backdrop-blur-xl border-b border-card-edge">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-2">
          <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5 min-h-11 text-ink no-underline">
            <Logo size={32} alt="" />
            <span className="font-display font-bold text-xl tracking-[-0.02em]">BillTap</span>
          </Link>
          <div className="flex items-center gap-1">
            <Link to="/" className="inline-flex items-center min-h-11 px-3 rounded-xl text-[15px] font-medium text-ink hover:bg-secondary">For diners</Link>
            <Link to="/login?next=/restaurant-dashboard" className="inline-flex items-center min-h-11 px-3 rounded-xl text-[15px] font-medium text-ink hover:bg-secondary">Sign in</Link>
            {/* Every "Start free trial" opens the two-field form, before any
                login wall. Ink, not gold: the hero's button is the gold one. */}
            <button type="button" onClick={() => chooseIntent("trial")}
              className="hidden sm:inline-flex items-center min-h-11 ml-1 px-4 rounded-xl text-[15px] font-semibold bg-ink text-white">
              Start free trial
            </button>
          </div>
        </div>
      </nav>

      {/* ── Hero ────────────────────────────────────────────── */}
      <header className="relative isolate overflow-hidden border-b border-card-edge">
        {/* Magic UI DotPattern, faded toward the edges. The alert card beside
            the headline carries its own beam while it waits (IssueCard). */}
        <DotPattern className="-z-10 text-ink/[0.12] [mask-image:radial-gradient(ellipse_70%_70%_at_30%_40%,#000_30%,transparent_75%)]" />
        <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-12 pb-14 lg:pt-16 lg:pb-20 grid gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">BillTap for restaurants</p>
            {/*
              One sentence now, where it was two lines in two faces. Still the
              same promise: the problem this solves that nothing else in the
              room does is the unhappy guest who leaves without a word, at the
              table or at the counter.
            */}
            <h1 className="mt-3 font-display font-bold tracking-[-0.035em] leading-[1.04] text-ink text-[clamp(2.2rem,4.6vw,3.6rem)]">
              Find out when a guest is unhappy, while they&apos;re still at the table.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">
              BillTap emails your manager the moment a guest rates a visit low, with the table and what went wrong. It works at the counter too. Every guest can still leave an honest Google review.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <button type="button" onClick={() => chooseIntent("trial")}
                className="inline-flex items-center h-12 px-6 rounded-xl text-base font-semibold bg-primary text-ink shadow-surface">
                Start 30-day free trial
              </button>
              <a href="#how-it-works"
                className="inline-flex items-center h-12 px-6 rounded-xl text-base font-semibold bg-card-fill border border-card-edge text-ink hover:bg-secondary">
                See how it works
              </a>
            </div>
            <p className="mt-4 text-sm text-ink-2">Takes 20 seconds. No credit card required. Cancel anytime.</p>
            <button type="button" onClick={() => chooseIntent("demo")}
              className="mt-2 inline-flex items-center min-h-11 text-sm font-semibold text-link underline underline-offset-4">
              Or see it with your name on it
            </button>
            <a href="tel:+17028440938" className="flex items-center gap-2 min-h-11 text-sm font-medium text-ink">
              <Phone className="w-3.5 h-3.5 text-ink-2" aria-hidden="true" />
              Rather talk to a person? Call the founder: (702) 844-0938
            </a>
            <SelfServeLink />
          </div>

          <div className="min-w-0 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">What your manager sees</p>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-secondary border border-card-edge text-ink">Sample alert</span>
            </div>
            <IssueCard rating={issue} ticket={HERO_TICKET} onSetStatus={setStatus} />
          </div>
        </div>
      </header>
    </>
  );
}
