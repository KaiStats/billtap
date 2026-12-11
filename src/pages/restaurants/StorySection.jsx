/**
 * The demo loop and the guest recovery loop.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Link } from "react-router";

import { DemoLoop, Reveal } from "./widgets";

export default function StorySection() {
  return (
    <>
      {/* ── Demo loop ── */}
      <section id="demo" className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20">
        <p className="rst-eyebrow mb-6" style={{ color: "var(--notice-text)" }}>See it in 20 seconds</p>
        <DemoLoop />
      </section>

      {/* ── The Guest Recovery Loop ──────────────────────────
          The category line: guest recovery, not review software. Every step
          named here is something the product does today — the alert carries
          the table and the guest's own words (worker/routes/rating-alert.js).
          The outcome step is the dashboard's "I'm handling it" and outcome
          buttons (updateGuestRecovery, migration 0027). */}
      <section id="recovery" className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-12 sm:pt-16 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>The Guest Recovery Loop</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            This isn&apos;t review software. It&apos;s how you stop losing guests you never knew were unhappy.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            Slow mains, a cold plate, a missing side, a rough interaction. Most unhappy guests
            don&apos;t complain. They pay, they leave — and then they never come back, post it
            online, or tell their friends. You can&apos;t personally watch every table in a
            dinner rush. BillTap watches them for you.
          </p>
        </Reveal>

        <Reveal delay={0.06}>
          <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              ["Guest rates the visit", "One tap, as they finish — at the table or the counter."],
              ["Unhappy? Asked what went wrong", "In their own words, while it's fresh."],
              ["Your manager is alerted", "With the table and the comment, often while the guest is still there."],
              ["You recover the table", "Tap \u201cI\u2019m handling it,\u201d walk over, then mark how it went."],
              ["Every guest can still review you", "Same Google button for everyone. Genuine, never gated."],
              ["You see what keeps going wrong", "Top problems and your recovery rate, in the dashboard and the monthly report."],
            ].map(([t, d], n) => (
              <li key={t} className="p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
                <p className="text-xs font-bold" style={{ color: "var(--notice-text)" }}>{String(n + 1).padStart(2, "0")}</p>
                <p className="mt-2 font-semibold leading-snug">{t}</p>
                <p className="mt-2 text-sm font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>{d}</p>
              </li>
            ))}
          </ol>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="mt-10 p-7 sm:p-9 rounded-2xl" style={/** @type {any} */ ({ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)", "--error-text": "hsl(var(--danger-muted-foreground))" })}>
            <p className="rst-eyebrow" style={{ color: "var(--error-text)" }}>Ask yourself</p>
            <ul className="mt-5 grid sm:grid-cols-2 gap-x-8 gap-y-3">
              {[
                "How many guests left unhappy last week without telling anyone?",
                "Why didn't they say something while they were here?",
                "Which complaint keeps coming back — and on which shift?",
                "How did you find out about your last 1-star review?",
              ].map((q) => (
                <li key={q} className="font-display text-[1.25rem] leading-snug" style={{ color: "var(--text-primary)" }}>{q}</li>
              ))}
            </ul>
            <p className="mt-6 text-sm font-light" style={{ color: "var(--text-secondary)" }}>
              If the honest answer is &ldquo;I don&apos;t know,&rdquo; that&apos;s the leak.{" "}
              <Link to="/guest-recovery-audit" className="underline underline-offset-4" style={{ color: "var(--notice-text)" }}>
                Take the 5-minute Guest Recovery Audit →
              </Link>
            </p>
          </div>
        </Reveal>
      </section>

      {/* ── Order of the page ────────────────────────────────
          Hero, the 20-second demo, what it is, then the price and the form.
          Trust, the FAQ and the folded detail follow for anyone who wants
          more before deciding. Pricing used to sit seventh, behind three
          explanatory sections; the split walkthrough that was one of them
          now lives in the folded detail below. */}
    </>
  );
}
