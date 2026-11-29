/**
 * The detail, folded: how it works, ROI, product, report and comparisons.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { QRCodeSVG } from "qrcode.react";
import { Check, X, Star, Bell, ExternalLink, ChevronDown,
} from "lucide-react";
import { GOLD, PILLARS, BULLETS, PERFECT_FOR, WITHOUT, WITH, REPORT_SAMPLE, FIRST_30, COMPARE, SAMPLE_RESTAURANT } from "./content";
import { RegularCalculator, RoleTabs, Flywheel, Img, PhoneFrame, Reveal } from "./widgets";

export default function DetailSection() {
  return (
    <>
      {/* ── The detail, folded ───────────────────────────────
          A business reviewer's order for the page: hero, demo, three steps,
          founding offer, pricing, objections, final call. Everything else is
          still here, one click away, so an owner who wants the detail gets it
          and one who doesn't reaches the price without scrolling past it. */}
      <section id="detail" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>The detail, for owners who want it</p>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            How splitting the check works for your guests
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── How the split actually works ──
          Each step is what the code does: guests claim items on /r/<slug>,
          settle up with whoever paid by Venmo, Cash App or Zelle (Claim.jsx),
          then RatingCapture asks for a rating and a low one emails the
          manager. No money passes through BillTap. */}
      <section id="how-split-works" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>No POS connection</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            How the split actually works
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            Your server runs the check exactly like tonight. Nothing changes at the register.
          </p>
        </Reveal>
        <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            ["Your server drops the check.", "One card or several, the same way you do now. BillTap never touches your payments, and you keep 100% of every check."],
            ["The table scans the code.", "One guest photographs the check, and everyone else joins from their own phone and taps the items they had. BillTap does the math: tax, tip, and who owes whom."],
            ["Friends settle with each other.", "Whoever paid gets paid back through Venmo, Cash App or Zelle. No app to download, no account to create."],
            ["Then they rate the visit.", "Five empty stars, and the guest picks one. A low rating emails your manager, often while that table is still in the room."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.06} className="h-full">
                <div className="rst-card h-full p-6">
                  <p className="font-display text-3xl" style={{ color: "var(--notice-text)" }}>{i + 1}</p>
                  <h3 className="mt-3 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
        <Reveal delay={0.1}>
          <p className="mt-8 max-w-3xl text-base leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>What this means for your staff:</span>{" "}
            no more &ldquo;can you split this five ways?&rdquo; at 9pm on a Friday. One check, one card, and the table sorts it out on their phones.
          </p>
          <p className="mt-4 max-w-3xl text-base leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>Splitting is optional.</span>{" "}
            Guests who&apos;d rather pay the usual way just do. Your restaurant is paid through your own
            POS exactly as it is today; any paying back happens between friends, so there&apos;s no payment
            dispute for your manager to sort out.
          </p>
        </Reveal>
        <Reveal delay={0.12}>
          <div className="mt-8 rst-card p-6" role="img"
            aria-label="Payment flow: the table pays your POS as usual. Friends pay the person who paid back through Venmo, Cash App, Zelle or cash. BillTap only does the math.">
            <div className="grid sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 text-center text-sm">
              <div className="rounded-xl p-4" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
                <p className="font-semibold" style={{ color: "var(--text-primary)" }}>Friends at the table</p>
                <p className="mt-1 font-light" style={{ color: "var(--text-secondary)" }}>See their share on BillTap</p>
              </div>
              <p aria-hidden="true" style={{ color: "var(--notice-text)" }}>Venmo · Cash App · Zelle · cash →</p>
              <div className="rounded-xl p-4" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
                <p className="font-semibold" style={{ color: "var(--text-primary)" }}>The guest who paid</p>
                <p className="mt-1 font-light" style={{ color: "var(--text-secondary)" }}>Gets paid back</p>
              </div>
              <p aria-hidden="true" style={{ color: "var(--notice-text)" }}>one or several cards →</p>
              <div className="rounded-xl p-4" style={{ background: "rgba(240,180,41,.1)", border: "1px solid rgba(240,180,41,.35)" }}>
                <p className="font-semibold" style={{ color: "var(--text-primary)" }}>Your POS</p>
                <p className="mt-1 font-light" style={{ color: "var(--text-secondary)" }}>Paid in full, as today</p>
              </div>
            </div>
            <p className="mt-4 text-xs text-center font-light" style={{ color: "var(--text-tertiary)" }}>
              No money passes through BillTap. It only does the math.
            </p>
          </div>
        </Reveal>
        <Reveal delay={0.14}>
          <dl className="mt-6 grid sm:grid-cols-2 gap-4 max-w-4xl">
            <div>
              <dt className="font-semibold" style={{ color: "var(--text-primary)" }}>Someone taps the wrong item?</dt>
              <dd className="mt-1 text-sm font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                They tap it again to take it back, and everyone&apos;s totals update live. Anything nobody claims
                shows as unclaimed, so the table can see what&apos;s left. Your server isn&apos;t involved.
              </dd>
            </div>
            <div>
              <dt className="font-semibold" style={{ color: "var(--text-primary)" }}>A guest doesn&apos;t have a payment app?</dt>
              <dd className="mt-1 text-sm font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                They still see exactly what they owe and can pay their friend in cash. The split works without
                any payment app.
              </dd>
            </div>
          </dl>
        </Reveal>
      </section>
          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            What one unhappy regular costs you (calculator)
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── One recovered regular ── */}
      <section id="roi" className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>The math</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              A guest who leaves unhappy doesn&apos;t cost you one check. It costs you every visit after it.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
              BillTap costs $149 a month. For most rooms, keeping one or two tables that would
              have walked out unhappy covers it.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <RegularCalculator />
          </Reveal>
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            Everything BillTap does, in four parts
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Four pillars ────────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-28">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PILLARS.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.07} className="h-full">
              <article className="group h-full flex flex-col overflow-hidden rst-card">
                <div className="relative overflow-hidden" style={{ aspectRatio: "3 / 2" }}>
                  {/* Gradient sits underneath, so a failed image still looks composed. */}
                  <div className="absolute inset-0" aria-hidden="true"
                    style={{ background: `linear-gradient(150deg, color-mix(in srgb, ${p.tone} 22%, transparent) 0%, var(--card-edge) 70%)` }} />
                  <Img name={p.img} alt={p.alt}
                    className="rst-zoom absolute inset-0 w-full h-full object-cover" />
                  <div className="absolute inset-0" aria-hidden="true"
                    style={{ background: "linear-gradient(180deg, rgba(11,11,13,0) 55%, rgba(11,11,13,.28) 100%)" }} />
                  <div className="absolute left-5 -bottom-5 w-10 h-10 rounded-xl flex items-center justify-center backdrop-blur-md"
                    style={{ background: `color-mix(in srgb, ${p.tone} 15%, transparent)`, border: `1px solid color-mix(in srgb, ${p.tone} 33%, transparent)` }}>
                    <p.icon className="w-[18px] h-[18px]" style={{ color: p.tone }} aria-hidden="true" />
                  </div>
                </div>

                <div className="flex-1 p-6 pt-9">
                  <p className="rst-eyebrow mb-3" style={{ color: p.tone }}>{p.kicker}</p>
                  {/* h2, not h3: these are the page's top-level claims and sit
                      directly under the h1 with no intervening section heading. */}
                  <h2 className="font-display text-[1.4rem] leading-[1.12] tracking-[-0.005em]">{p.title}</h2>
                  <p className="mt-3 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>{p.desc}</p>
                </div>
              </article>
            </Reveal>
          ))}
        </div>

        {/* Trust strip — type on the ink, no frames. See BULLETS. */}
        <Reveal delay={0.1}>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-2xl overflow-hidden"
            style={{ background: "rgba(240,180,41,.16)", border: "1px solid rgba(240,180,41,.3)" }}>
            {BULLETS.map((b) => (
              <div key={b.title} className="p-5 flex flex-col justify-end" style={{ background: "var(--card-fill)", minHeight: 148 }}>
                <b.icon className="w-4 h-4 mb-3" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                <p className="rst-eyebrow leading-normal" style={{ color: "var(--text-primary)" }}>{b.title}</p>
                <p className="mt-2 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>{b.desc}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            The actual screens
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── What it actually looks like ──────────────────────
          The gap this closes: every claim above this point was a sentence over
          a photograph of somebody in a restaurant. An owner deciding on $149 a
          month had not, at any point on this page, been shown the product. */}
      <section id="product" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Start to finish</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            What your guest sees. What you get.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            Three screens, start to finish. These are the real ones, filled in with a
            sample restaurant — there is no customer account to screenshot yet, and
            this page is not going to invent one.
          </p>
        </Reveal>

        {/*
          A snap-scrolling row on a phone, three across from `sm` up.

          Stacked, these three frames were about 1,400px of scroll on a 390px
          screen — this section, added to shorten the page, was the longest
          thing on it. Swiping sideways through them costs one frame's height
          instead of three and is how somebody holds a phone anyway. The row is
          a real overflow container with snap points, not a carousel widget:
          no state, no library, no autoplay, and it degrades to a plain
          horizontal scroll if snap is unsupported.
        */}
        <div className="rst-rail mt-12 flex gap-6 overflow-x-auto sm:overflow-visible sm:grid sm:grid-cols-3 sm:gap-8">
          {/* 1 — the table tent */}
          <Reveal delay={0.05}>
            <PhoneFrame
              label="On the table"
              caption="A printed tent, included. The guest scans it with their own camera — no app, no download, nothing to install.">
              <div className="flex-1 flex flex-col items-center justify-center px-5 text-center">
                <p className="rst-eyebrow" style={{ color: "var(--notice-text)" }}>Scan to split</p>
                <div className="mt-4 p-2.5 rounded-xl" style={{ background: "#fff" }}>
                  {/* A real code, pointing at this page — scannable off the screen. */}
                  <QRCodeSVG value="https://billtap.app/restaurants" size={96} level="M" fgColor="#0b0b0d" title="QR code that opens billtap.app/restaurants" />
                </div>
                <p className="mt-4 font-display text-[1.05rem] leading-tight" style={{ color: "var(--text-primary)" }}>
                  {SAMPLE_RESTAURANT}
                </p>
                <p className="mt-1.5 text-[10px] font-light" style={{ color: "var(--text-secondary)" }}>
                  Split the check · Pay your share
                </p>
              </div>
            </PhoneFrame>
          </Reveal>

          {/* 2 — the rating screen. Mirrors RatingCapture's "rate" phase. */}
          <Reveal delay={0.12}>
            <PhoneFrame
              label="After they pay"
              caption="One tap, every guest — not just the happy ones. Nothing is gated or hidden by rating.">
              <div className="flex-1 flex flex-col justify-center px-5 py-6 text-center">
                <p className="text-[15px] font-black" style={{ color: "#fff" }}>
                  How was {SAMPLE_RESTAURANT}?
                </p>
                <p className="mt-1.5 text-[11px]" style={{ color: "var(--card-edge)" }}>Takes one tap.</p>
                <div className="mt-6 flex justify-center gap-1" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} className="w-[26px] h-[26px]"
                      style={{ color: n <= 5 ? GOLD : "var(--card-edge)", fill: n <= 5 ? GOLD : "transparent" }} />
                  ))}
                </div>
                <div className="mt-7 py-3 rounded-2xl flex items-center justify-center gap-2"
                  style={{ background: GOLD, color: "#1a1200" }}>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="text-[12px] font-black">Review us on Google</span>
                </div>
                <p className="mt-4 text-[10px] leading-relaxed font-light" style={{ color: "var(--card-edge)" }}>
                  Every guest reaches this button, whatever they rated.
                </p>
              </div>
            </PhoneFrame>
          </Reveal>

          {/* 3 — the alert. Mirrors the alert in worker/routes/rating-alert.js. */}
          <Reveal delay={0.19}>
            <PhoneFrame
              label="On your phone, by email"
              caption="A low rating emails your manager right away, often while the guest is still sitting there — with the table number, so they know where to walk.">
              <div className="flex-1 flex flex-col justify-center px-4">
                <div className="rounded-2xl p-3.5 backdrop-blur-md"
                  style={{ background: "rgba(229,72,77,.13)", border: "1px solid rgba(229,72,77,.4)" }}>
                  <div className="flex items-center gap-1.5">
                    <Bell className="w-3 h-3" style={{ color: "var(--error-text)" }} aria-hidden="true" />
                    <span className="rst-eyebrow" style={{ color: "var(--error-text)", fontSize: 9 }}>BillTap · now</span>
                  </div>
                  <p className="mt-2.5 text-[12px] font-black leading-snug" style={{ color: "#fff" }}>
                    TABLE 12 — 2★ at {SAMPLE_RESTAURANT}
                  </p>
                  <p className="mt-2 text-[11px] leading-relaxed" style={{ color: "var(--card-edge)" }}>
                    &ldquo;Waited 25 min for the mains and nobody checked on us.&rdquo;
                  </p>
                  <p className="mt-2 text-[10px]" style={{ color: "var(--card-edge)" }}>
                    Reply: guest@example.com
                  </p>
                </div>
                <p className="mt-5 text-[10px] text-center leading-relaxed font-light"
                  style={{ color: "var(--card-edge)" }}>
                  Email, the moment it lands. Often while the guest is still there.
                </p>
              </div>
            </PhoneFrame>
          </Reveal>
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            Your guest email list
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Your guest list is clean ──
          Every line is checked against the code (Oct 13):
          - Opt-in is an optional, empty "Offers from <restaurant>" email field
            in RatingCapture, with its own state. A reply address typed into a
            complaint is NOT added; only marketing_opt_in puts a guest on the
            list. (Before Oct 13 the two shared one field; see RatingCapture.)
          - GuestContact stores restaurant_id, email, opted_in and first_seen,
            and the audit log records the opt-in. No table code is stored, so
            the page does not claim one.
          - BillTap sends guests no email at all, so there is no unsubscribe
            link to promise; the owner's own email tool carries it.
          - CSV export is on /restaurant-dashboard. */}
      <section id="guest-list" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Consent, built in</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your guest list is clean. Here&apos;s why.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            Every contact on your BillTap list asked to be there.
          </p>
        </Reveal>
        <ul className="mt-10 grid sm:grid-cols-2 gap-4">
          {[
            ["Opt-in only.", "Guests type their email into an optional offers field themselves. It starts empty, it's never needed to pay or review, and nobody is added just for scanning or leaving a comment."],
            ["Email only.", "Guests sign up to hear from you by email. BillTap collects email consent only and sends no texts, so the list was never built on texting consent."],
            ["Time-stamped.", "Each contact records which restaurant they opted in at and when. If anyone ever asks, you have the date."],
            ["Your list is yours.", "Export it as a spreadsheet any time. BillTap never sells it, shares it, or emails your guests itself. You send from your own email tool, with its own unsubscribe link."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.05} className="h-full">
                <div className="rst-card h-full p-6">
                  <h3 className="font-semibold text-lg" style={{ color: "var(--text-primary)" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
        <Reveal delay={0.1}>
          <p className="mt-8 max-w-3xl text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>Why this matters:</span>{" "}
            texting a guest without proper written consent can cost $500 to $1,500 per message under the TCPA. Tools that collect phone numbers at checkout can leave that risk on you. BillTap was built by a compliance professional and asks guests for an email address only, never a number to text.
          </p>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            The monthly report
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The monthly report ───────────────────────────────
          The fourth pillar, shown instead of described. This mirrors the email
          worker/routes/monthly-report.js actually sends — same rows, same
          labels, same closing line — so a wording change there that made this
          wrong is a visible diff. The numbers are a sample restaurant's, labelled
          as such, for the reason given above #product: there is no customer
          account to show yet, and this page does not invent one. */}
      <section id="report" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>First of every month</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Your month, in one email.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
              No dashboard to log into. On the first of the month you get the numbers that
              matter — your rating, how many guests you asked, how many went on to Google,
              how many unhappy guests you heard from in time, and how big your guest list
              has grown. Walk into your next partner meeting already knowing.
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <figure>
              <div className="rounded-2xl p-5 sm:p-6" style={{ background: "#fff", color: "#111", boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)" }}>
                <div className="rounded-xl p-5 mb-4" style={{ background: "#111827" }}>
                  {/* The caption under this card was missed by an outside reviewer,
                      who read these as claimed results. The tag sits with the numbers. */}
                  <span className="float-right text-[10px] font-bold tracking-[.14em] px-2 py-0.5 rounded-full" style={{ background: "rgba(240,180,41,.18)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.4)" }}>SAMPLE</span>
                  <p className="text-[11px] uppercase tracking-[.12em]" style={{ color: "var(--notice-text)" }}>September</p>
                  <p className="mt-1 text-xl font-bold" style={{ color: "#fff" }}>{SAMPLE_RESTAURANT}</p>
                </div>
                <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                  <tbody>
                    {REPORT_SAMPLE.map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-2.5 pr-3" style={{ color: "#666", borderBottom: "1px solid #eee" }}>{k}</td>
                        <td className="py-2.5 text-right font-bold" style={{ borderBottom: "1px solid #eee" }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4 text-xs leading-relaxed" style={{ color: "#888" }}>
                  3 unhappy guests reached you the moment they rated, while there was still time to make it right.
                </p>
              </div>
              <figcaption className="mt-3 text-xs text-center font-light" style={{ color: "var(--text-secondary)" }}>
                Sample report for a sample restaurant — illustrative numbers, not a customer&apos;s results.
              </figcaption>
            </figure>
          </Reveal>
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            The problems it does and doesn&apos;t solve
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── What keeps owners up at night ─────────────────────
          Three of the pains owners and GMs name most, and only the three this
          product actually touches. Staffing is framed as consistency, not
          hiring: BillTap detects inconsistent service, it does not fix the
          labor market, and the card says so. Costs and traffic are left off
          on purpose rather than promised indirectly. */}
      <section id="pains" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>What keeps owners and GMs up at night</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            When a guest has a bad experience during a busy shift, how do you find out?
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            And is there still time to fix it before they leave? For most rooms the honest answer is
            &ldquo;a review, days later.&rdquo; That&apos;s the gap BillTap closes.
          </p>
        </Reveal>
        <div className="mt-10 grid md:grid-cols-3 gap-4">
          {[
            {
              tone: "var(--error-text)",
              pain: "\u201cHow many will tell the internet before they tell me?\u201d",
              title: "Unhappy guests and bad reviews",
              fix: "A low rating alerts your manager with the table and what went wrong, often while the guest is still there. Every guest still gets the same Google button: no gating, just a chance to make it right first.",
              proof: "Real-time alert · \u201cI\u2019m handling it\u201d · recovery outcome",
            },
            {
              tone: "var(--notice-text)",
              pain: "\u201cI can\u2019t fix a problem I don\u2019t know about.\u201d",
              title: "Finding out too late",
              fix: "Every alert, every recovery and every guest\u2019s pick of what went wrong adds up. Your dashboard and monthly report show the top problems, your recovery rate, and the day and shift where things go wrong most.",
              proof: "Top problems · recovery rate · most affected shift",
            },
            {
              tone: "hsl(var(--info-muted-foreground))",
              pain: "\u201cI can\u2019t be everywhere, and my team isn\u2019t consistent.\u201d",
              title: "Inconsistent service",
              fix: "BillTap won\u2019t hire or train your staff. It will tell you when service slips on a night you\u2019re not on the floor, and which shift keeps slipping, so you know where to put your best people.",
              proof: "Alerts when you\u2019re off the floor · patterns by shift",
            },
          ].map((c, i) => (
            <Reveal key={c.title} delay={0.05 * (i + 1)} className="h-full">
              <div className="h-full p-7 rounded-2xl flex flex-col" style={{ background: "var(--card-fill)", border: `1px solid color-mix(in srgb, ${c.tone} 33%, transparent)` }}>
                <p className="font-display text-[1.15rem] leading-snug italic" style={{ color: "var(--text-primary)" }}>{c.pain}</p>
                <h3 className="mt-5 rst-eyebrow" style={{ color: c.tone }}>{c.title}</h3>
                <p className="mt-3 text-sm leading-relaxed font-light flex-1" style={{ color: "var(--text-secondary)" }}>{c.fix}</p>
                <p className="mt-5 pt-4 text-xs font-semibold" style={{ color: "var(--text-tertiary)", borderTop: "1px solid var(--card-edge)" }}>{c.proof}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            How it compounds over time
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The flywheel ── */}
      <section id="flywheel" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>The BillTap flywheel</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Every guest makes the next one better.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
              Happy guests build your reputation on Google. Unhappy guests reach your manager
              while they&apos;re still there, and every recovery is recorded. Over a month that
              becomes a clear picture of what keeps going wrong and when, so you fix the cause,
              not just the table. A better room earns more reviews and more return visits,
              and the loop goes round again.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <Flywheel />
          </Reveal>
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            New restaurant, or one that&apos;s struggling
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Openers and strugglers ───────────────────────────
          The two moments an owner feels Google most: a new place with no
          reviews, and an established one watching its rating slide. The 50 is
          a goal an owner sets, not a result BillTap claims. */}
      <section id="stage" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Wherever you are right now</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your Google listing decides who walks in.
          </h2>
        </Reveal>
        <div className="mt-10 grid md:grid-cols-2 gap-4">
          {[
            {
              tone: "var(--money-owed)",
              kicker: "Just opened?",
              title: "Get to your first 50 reviews faster.",
              body: "A new place with a handful of reviews looks like a gamble next to the one down the street with hundreds. Every guest you serve is a chance at a review — BillTap asks every one of them, from your first night, with one tap to your listing. No waiting for regulars to remember.",
              points: ["Ask every guest from day one", "Catch opening-week hiccups before they're posted", "Start your guest list before your first slow week"],
            },
            {
              tone: "var(--error-text)",
              kicker: "Rating slipping?",
              title: "Find out what's wrong while you can still fix it.",
              body: "A few bad nights can drag a rating down fast, and the guests who post them usually never said a word in the room. BillTap emails you the moment someone rates you low — with the table — so a manager can walk over tonight, not answer a review next week.",
              points: ["Hear the complaint in the room, not online", "More of your happy guests reviewing, too", "See your monthly average move in one email"],
            },
          ].map((c, i) => (
            <Reveal key={c.kicker} delay={0.05 * (i + 1)}>
              <div className="h-full p-7 rounded-2xl" style={{ background: "var(--card-fill)", border: `1px solid color-mix(in srgb, ${c.tone} 25%, transparent)` }}>
                <p className="rst-eyebrow" style={{ color: c.tone }}>{c.kicker}</p>
                <h3 className="mt-3 font-display text-[1.6rem] leading-tight">{c.title}</h3>
                <p className="mt-4 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>{c.body}</p>
                <ul className="mt-5 space-y-2.5">
                  {c.points.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-primary)" }}>
                      <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: c.tone }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            Your first 30 days
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The first 30 days ── */}
      <section id="first-30-days" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>What happens in the first 30 days</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            No vague promises. Here&apos;s the month.
          </h2>
        </Reveal>
        <Reveal delay={0.06}>
          <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FIRST_30.map(([t, d]) => (
              <li key={t} className="p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
                <p className="text-xs font-bold" style={{ color: "var(--notice-text)" }}>{t}</p>
                <p className="mt-2 text-sm font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>{d}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            Getting guests to actually use it
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Getting guests to use it ──
          The biggest risk an outside reviewer named: tents nobody scans. Every
          step here is something the product supports today — printed tents,
          the dashboard's "Send a test alert" (sendTestAlert), and the rate-only
          code at /r/<slug>/rate for counters. Nothing here is a measured rate. */}
      <section id="adoption" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>The part that decides whether it works</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Getting guests to actually use it
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            A table tent nobody scans catches nothing. Four things make the difference, and none of them slow service down.
          </p>
        </Reveal>
        <ol className="mt-10 grid sm:grid-cols-2 gap-4">
          {[
            ["Put the code where the check lands.", "On the table, facing the guest, next to where your server drops the check. Not by the salt, not behind the menu stand. We bring the printed tents."],
            ["Give your server one line.", "\u201cIf you're splitting, scan this, it does the math.\u201d Said once, when the check drops. That's the whole script, and it's optional."],
            ["Counter service? Use the rate-only code.", "No check to split, so guests get a one-scan rating instead. Put it where the meal ends: the cup, the bag, the order-number card. Not at the register."],
            ["Test it before your first shift.", "Your dashboard has a \u201cSend a test alert\u201d button. Press it with your manager watching, so the first real alert isn't the first one they've ever seen."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.05} className="h-full">
                <div className="rst-card h-full p-6">
                  <h3 className="font-semibold text-lg" style={{ color: "var(--text-primary)" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            For GMs and for owners
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── GM view / Owner view ── */}
      <section id="roles" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Who it&apos;s for</p>
          <h2 className="font-display mb-8" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your GM runs the floor. You run the business. It works for both.
          </h2>
          <RoleTabs />
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            BillTap compared with the alternatives
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Comparison ── */}
      <section id="compare" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>BillTap vs. typical review tools</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            They collect reviews. BillTap saves the table.
          </h2>
        </Reveal>
        <Reveal delay={0.06}>
          <div className="mt-10 overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--card-edge)" }}>
            <table className="w-full text-sm text-left min-w-[520px]">
              <thead>
                <tr style={{ background: "var(--card-fill)" }}>
                  <th scope="col" className="p-4 font-semibold"><span className="sr-only">Feature</span></th>
                  <th scope="col" className="p-4 font-semibold" style={{ color: "var(--text-secondary)" }}>Typical review tools</th>
                  <th scope="col" className="p-4 font-semibold" style={{ color: "var(--notice-text)" }}>BillTap</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([f, them, us]) => (
                  <tr key={f} style={{ borderTop: "1px solid var(--card-edge)" }}>
                    <th scope="row" className="p-4 font-light" style={{ color: "var(--text-primary)" }}>{f}</th>
                    <td className="p-4 font-light" style={{ color: "var(--text-tertiary)" }}>{them}</td>
                    <td className="p-4 font-semibold" style={{ color: "var(--text-primary)" }}>{us}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
            A night without BillTap, and with it
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Without / With ──────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-20 sm:pb-28">
        <div className="grid lg:grid-cols-3 gap-6">
          <Reveal>
            <div className="relative h-full overflow-hidden rst-card rst-ink">
              <Img name="strip-setup" alt="" to={0.16}
                className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" aria-hidden="true"
                style={{ background: "linear-gradient(180deg, rgba(11,11,13,.82) 0%, rgba(11,11,13,.97) 70%)" }} />
              <div className="relative p-7">
                <h3 className="font-display text-2xl" style={{ color: "var(--notice-text)" }}>Perfect for</h3>
                <ul className="mt-5 space-y-2.5">
                  {PERFECT_FOR.map((t) => (
                    <li key={t} className="text-sm font-light" style={{ color: "var(--text-primary)" }}>{t}</li>
                  ))}
                </ul>
                <hr className="rst-rule my-6" />
                <p className="text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
                  Built for independent restaurants that want more repeat customers
                  without changing their POS.
                </p>
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.08} className="lg:col-span-2">
            <div className="h-full grid sm:grid-cols-2 gap-4">
              <div className="p-7 rounded-2xl" style={/** @type {any} */ ({ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)", "--error-text": "hsl(var(--danger-muted-foreground))" })}>
                <h3 className="rst-eyebrow" style={{ color: "var(--error-text)" }}>Without BillTap</h3>
                <ul className="mt-5 space-y-3">
                  {WITHOUT.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-secondary)" }}>
                      <X className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--error-text)" }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-7 rounded-2xl" style={/** @type {any} */ ({ background: "rgba(48,164,108,.07)", border: "1px solid rgba(48,164,108,.25)", "--money-owed": "hsl(var(--success-muted-foreground))" })}>
                <h3 className="rst-eyebrow" style={{ color: "var(--money-owed)" }}>With BillTap</h3>
                <ul className="mt-5 space-y-3">
                  {WITH.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-primary)" }}>
                      <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--money-owed)" }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

          </div>
        </details>
      </section>
    </>
  );
}
