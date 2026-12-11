/**
 * Review integrity, proof, reassurance and the FAQ.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import {
  ArrowRight, Check, X,
} from "lucide-react";
import { GOLD, INK, FAQ } from "./content";
import { Img, Reveal } from "./widgets";

export default function TrustSection({ chooseIntent }) {
  return (
    <>
      {/* ── We never hide the review button ──────────────────
          The one true story this company can tell that its competitors cannot.
          Routing happy guests to Google and unhappy ones to a private form is
          review gating. BillTap used to do it and removed it on purpose — see
          "The threshold does not hide the link" in RESTAURANTS_PAGE.md. Every
          claim here is about the practice and the published rules, not about a
          named competitor, for the same reason the pricing block below names no
          competitor's price. */}
      <section id="honest-reviews" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Why we ask every guest</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            We never hide the review button.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
            A common review-tool trick is to send happy guests to Google and quietly route
            unhappy ones to a private form. It&apos;s called review gating. It looks like a
            shortcut to a better rating, and it&apos;s the fastest way to lose the reviews
            you paid for.
          </p>
        </Reveal>

        <div className="mt-10 grid md:grid-cols-2 gap-4">
          <Reveal delay={0.05}>
            <div className="h-full p-7 rounded-2xl" style={/** @type {any} */ ({ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)", "--error-text": "hsl(var(--danger-muted-foreground))" })}>
              <h3 className="rst-eyebrow" style={{ color: "var(--error-text)" }}>Review gating</h3>
              <ul className="mt-5 space-y-3">
                {[
                  "Happy guest → sent to Google",
                  "Unhappy guest → sent to a private form, never shown the link",
                  "Google's review policy prohibits selectively asking happy customers — reviews collected that way can be removed",
                  "The FTC's rule on consumer reviews targets suppressing negative ones",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-secondary)" }}>
                    <X className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--error-text)" }} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={0.1}>
            <div className="h-full p-7 rounded-2xl" style={/** @type {any} */ ({ background: "rgba(48,164,108,.07)", border: "1px solid rgba(48,164,108,.25)", "--money-owed": "hsl(var(--success-muted-foreground))" })}>
              <h3 className="rst-eyebrow" style={{ color: "var(--money-owed)" }}>BillTap</h3>
              <ul className="mt-5 space-y-3">
                {[
                  "Every guest gets the same one-tap Google button, whatever they rated",
                  "An unhappy guest is asked what went wrong — and you get an email right then",
                  "A manager can often walk over while the guest is still there",
                  "More genuine reviews give future guests more real experiences to judge you by when they find you on Google",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-primary)" }}>
                    <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--money-owed)" }} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.12}>
          <p className="mt-8 font-display text-[1.5rem] leading-snug max-w-2xl" style={{ color: "var(--text-primary)" }}>
            The unhappy guests still get the button. They just reach you first.
          </p>
        </Reveal>
      </section>

      {/* ── Proof ──────────────────────────────────────
          ── What was here, and why it had to go ─────────────────────────────

          This section named a real restaurant — "Mariposa | Cocina & Cocktails
          runs BillTap every service" — under the heading "Live in Las Vegas",
          beside "taking real tables today" and "30 sec average time to split &
          pay". Mariposa is not a customer. They are a prospect who has not said
          yes, and the comment that used to sit here claimed the section carried
          "deliberately no invented numbers" while the thirty seconds was
          invented and the customer was too.

          Three separate reasons it could not stay, in the order they bite:

          The owner can read this page. He is being pitched. Finding his
          restaurant already listed as a paying customer is the end of that
          conversation and probably of the relationship, and he would be right.

          Naming a business as a customer when it is not is a false endorsement.
          The FTC's rule on endorsements is about exactly this, and it does not
          care that the intent was optimism about a deal expected to close.

          And it is the one thing this product cannot be caught doing. BillTap's
          pitch is that it gets a restaurant honest reviews from real guests. A
          page that manufactures its own social proof is selling review
          integrity while faking its own.

          ── What replaced it ────────────────────────────────────────────────

          Only claims that are true on the day they are read. The price is the
          real price. The trial length is TRIAL_DAYS in worker/routes/
          functions.js. "Founder-led" is a fact about a company of one.

          There is no customer count here, and there should not be one until
          there is a customer who agreed to be named. When that happens the
          numbers to put here are the ones the dashboard already computes —
          reviews captured, contacts collected, low ratings caught — pulled from
          a real account, with permission. Not before. */}
      <section id="proof" className="py-16 sm:py-20" style={{ borderTop: "1px solid var(--card-edge)" }}>
        <div className="max-w-5xl mx-auto px-5 sm:px-8">
          {/* Proof an owner can test, in place of quotes nobody has given yet.
              The demo is the existing "demo" intent on the form below: built
              by hand within a business day (NewDemo.jsx is operator-only),
              live for 7 days (DEMO_TTL_HOURS = 168), no card. A demo's alerts go
              to whoever created it (createDemoRestaurant sets alert_email to the
              operator), so the copy says they are forwarded, not that they land
              in the prospect's inbox. */}
          <div className="text-center">
            <span className="rst-eyebrow inline-block px-3 py-1.5 rounded-full mb-6"
              style={{ background: "rgba(240,180,41,.1)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.25)" }}>
              Built in Las Vegas
            </span>
            <h2 className="font-display text-3xl sm:text-4xl leading-tight" style={{ color: "var(--text-primary)" }}>
              Don&apos;t take our word for it. Watch it work with your name on it.
            </h2>
            <p className="mt-4 text-base leading-relaxed max-w-2xl mx-auto" style={{ color: "var(--text-secondary)" }}>
              Give us your restaurant&apos;s name and we&apos;ll build a live BillTap page with it on,
              within one business day. Scan it, rate it two stars yourself, and see the alert
              your manager would get: demo alerts come to us, and we&apos;ll send yours straight
              on. Your demo page stays live for 7 days. The trial is 30 days, no card.
            </p>
            <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
              <button type="button" onClick={() => chooseIntent("trial")}
                className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-transform hover:scale-[1.02]"
                style={{ background: GOLD, color: INK }}>
                Start free trial <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button onClick={() => chooseIntent("demo")}
                className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full"
                style={{ color: "var(--text-primary)", border: "1px solid var(--text-tertiary)" }}>
                See it with your name on it
              </button>
            </div>
          </div>

          <div className="mt-14 grid md:grid-cols-2 gap-4 text-left">
            {/* Self-serve cancel is "Manage billing or cancel" on the dashboard
                (Stripe's portal, /api/billing-portal). The trial takes no card,
                so it has nothing to cancel. */}
            <div className="rst-card p-7">
              <h3 className="font-display text-2xl" style={{ color: "var(--text-primary)" }}>The BillTap promise</h3>
              <ul className="mt-5 space-y-3 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {[
                  "30 days free. No card. No contract. If it doesn't catch a single unhappy table in your trial, you've lost nothing.",
                  "No card during the trial, so there's nothing to cancel. After it, cancel yourself from your dashboard any time, with no fee.",
                  "Setup in under 10 minutes. We bring the printed table tents.",
                  "No cut of your sales. Ever.",
                ].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rst-card p-7">
              <h3 className="font-display text-2xl" style={{ color: "var(--text-primary)" }}>Who&apos;s behind BillTap</h3>
              <p className="mt-5 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                BillTap is built in Las Vegas by Kai Cogmon: 15+ years in safety and compliance
                (PCI DSS, TCPA, Nevada privacy law), 8 years as a JPO/Investigator for Clark County, and
                time on the floor at Fogo de Chão. It was built by someone who has worked a dining
                room and knows what an unhappy table costs, and who builds compliance in from day one.
              </p>
            </div>
          </div>

          {/* No logo, quote or result goes here until a restaurant agrees in
              writing (see the note above #proof). When a trial catches a table,
              one line with the real numbers replaces this block. */}
          <div className="mt-4 rst-card p-7 text-center">
            <h3 className="font-display text-2xl" style={{ color: "var(--text-primary)" }}>Founding restaurants</h3>
            <p className="mt-3 text-sm leading-relaxed max-w-2xl mx-auto" style={{ color: "var(--text-secondary)" }}>
              We&apos;re picking our first 10 restaurants. Founding restaurants get Kai&apos;s cell,
              setup in person, and a say in what we build next. In return, we ask for an honest 30-day
              review of the results, good or bad.
            </p>
            <button onClick={() => chooseIntent("trial")}
              className="mt-6 inline-flex items-center justify-center gap-2 font-semibold px-6 py-3 rounded-full transition-colors"
              style={{ border: "1px solid rgba(240,180,41,.45)", color: "var(--notice-text)" }}>
              Apply to be a founding restaurant <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* ── The reassurance band ─────────────────────────────
          What used to be here: a "How it works" heading over three photographed
          steps — scan, split, rate — each a frame of hospitality photography
          with a serif numeral set into it.

          It went because #product above now shows those same three steps as the
          actual screens. Running both meant telling the same story twice, the
          second time in pictures of people rather than pictures of the product,
          and charging the reader three more image loads for the weaker version.

          The one thing those captions said that the screens do not — that the
          restaurant still gets paid exactly the way it always has — was the
          reassurance worth keeping, so it moved into the band copy below. */}
      <section className="relative py-14 sm:py-24">
        <div className="max-w-6xl mx-auto px-5 sm:px-8">
          <Reveal delay={0.3}>
            <div className="relative rounded-2xl overflow-hidden rst-grain rst-ink"
              style={{ background: "linear-gradient(150deg, #1b1a17 0%, #0b0b0d 70%)", border: "1px solid var(--card-edge)", minHeight: 260 }}>
              <Img name="band" alt="" to={0.62} position="70% 50%"
                className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" aria-hidden="true"
                style={{ background: "linear-gradient(90deg, rgba(11,11,13,.96) 26%, rgba(11,11,13,.35) 100%)" }} />
              <div className="relative p-8 sm:p-12 max-w-md flex flex-col justify-center" style={{ minHeight: 260 }}>
                <p className="font-display text-[1.9rem] leading-[1.1]">Your staff does nothing differently.</p>
                <p className="mt-4 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
                  The table tent does the work. No new hardware, no POS change, live in
                  minutes — and you still get paid exactly the way you always have.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────
          Plain stacked Q&A, not an accordion — matches Seo.jsx's own
          "dependency-free by design" stance: no new state, no new imports for
          something five owners standing at a host stand will just read once. */}
      <section id="faq" className="py-16 sm:py-20" style={{ background: "var(--card-fill)" }}>
        <div className="max-w-3xl mx-auto px-5 sm:px-8">
          <h2 className="font-display text-3xl sm:text-4xl text-center mb-12" style={{ color: "var(--text-primary)" }}>
            Questions owners actually ask
          </h2>
          {/*
            Native <details>, not an accordion component.

            The comment that used to sit above this section defended a plain
            stacked list on the grounds that an accordion would mean new state
            and new imports for something an owner reads once. That objection
            is real and <details> answers it exactly: it is one HTML element,
            no useState, no library, no JavaScript at all. It keeps working
            with JS disabled and it is keyboard- and screen-reader-accessible
            without any aria plumbing.

            What it buys is the scan. Six questions open was the tallest thing
            on this page — an owner hunting for "does it replace my POS" had to
            scroll past five answers he did not ask for. Closed, all six
            questions fit in about one screen, which is how somebody actually
            uses an FAQ.

            The first is open by default so the section never reads as an inert
            list of headings, and every answer stays in the DOM either way, so
            the FAQPage markup above still matches the page.
          */}
          <div className="space-y-3">
            {FAQ.map((item, i) => (
              <details key={item.q} className="rst-faq group" open={i === 0}>
                <summary className="font-semibold text-lg flex items-start justify-between gap-4"
                  style={{ color: "var(--text-primary)" }}>
                  <span>{item.q}</span>
                  <span className="rst-faq-mark shrink-0 mt-1" aria-hidden="true" />
                </summary>
                <p className="mt-3 leading-relaxed" style={{ color: "var(--text-secondary)" }}>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
