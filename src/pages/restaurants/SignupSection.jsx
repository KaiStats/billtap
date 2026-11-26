/**
 * Pricing and the trial / demo sign-up form.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Link } from "react-router";
import {
  ArrowRight, Check, Mail, Phone, Loader2,
} from "lucide-react";
import { GOLD, INK, PLANS } from "./content";
import { Reveal, SelfServeLink } from "./widgets";

export default function SignupSection({ formRef, form, set, status, errorMsg, intent, setIntent, chooseIntent, handleSubmit }) {
  return (
    <>
      {/* ── Pricing + form ──────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-28">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">
          <Reveal>
            <div>
              <p className="rst-eyebrow" style={{ color: "var(--notice-text)" }}>Your Guest Recovery System</p>
              <h2 className="mt-4 font-display leading-none" style={{ fontSize: "clamp(3rem, 6.4vw, 4.4rem)" }}>
                $149<span className="font-body font-light" style={{ color: "var(--text-secondary)", fontSize: "0.28em" }}>/month</span>
              </h2>
              <p className="mt-5 leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
                One recovered regular can cover the month. Pays for itself with just one or two additional returning tables.
              </p>

              {/*
                The same sentence as arithmetic the reader can check, rather than
                as a claim they have to take on faith.

                Every number here is either the price or division. $4.90 is
                149/30.4. The two-check line states its own assumption — $75 a
                check — instead of leaning on an "average check size" statistic
                this company has not measured and could not source. And $0 is
                the literal fact that no money passes through BillTap, which is
                the one cost comparison on this page that needs no qualifier.

                Deliberately not here: a competitor's price. Naming what Podium
                or Ovation charge from memory, on the page that tore out its own
                proof section for claiming things it could not stand behind,
                would be the same failure wearing a different hat.
              */}
              <div className="mt-7 grid grid-cols-3 gap-px rounded-2xl overflow-hidden"
                style={{ background: "rgba(240,180,41,.16)", border: "1px solid rgba(240,180,41,.28)" }}>
                {[
                  { n: "$4.90", l: "a day, flat" },
                  { n: "2 checks", l: "of $75 each cover the month" },
                  { n: "$0", l: "of your revenue — we take no cut" },
                ].map((s) => (
                  <div key={s.l} className="p-4 sm:p-5" style={{ background: "var(--card-fill)" }}>
                    <div className="font-display text-xl sm:text-2xl leading-none" style={{ color: "var(--notice-text)" }}>{s.n}</div>
                    <div className="mt-2 text-[11px] leading-snug font-light" style={{ color: "var(--text-tertiary)" }}>{s.l}</div>
                  </div>
                ))}
              </div>

              <ul className="mt-8 space-y-3">
                {/*
                  Two additions, both simply true and both previously unsaid.

                  "Every guest can rate you" is what shipped this week: the
                  review prompt used to open only at the end of a completed
                  bill split, so a solo diner, a business lunch on one card or
                  anyone in a hurry never reached the thing this $149 buys. It
                  is now one tap from the table tent, no receipt required \u2014
                  which is the single largest change to what an operator gets
                  for the money.

                  "Billing by Stripe" is the trust mark this page has earned
                  and was not claiming. An outside audit listed "no visible
                  payment processor" next to the missing logo wall; that one
                  is fixable without inventing a customer.
                */}
                {["Real-time unhappy-guest alerts, with the table and what went wrong",
                  "Recovery tracking: \u201cI\u2019m handling it\u201d and outcomes, top problems, recovery rate",
                  "Monthly guest report in your inbox", "Guest email list, built every service",
                  "30-day free trial", "Cancel anytime", "Printed QR table tents included",
                  "Every guest can rate you in one tap \u2014 no bill split required",
                  "Unlimited tables and covers", "Setup in under 10 minutes",
                  "Billing by Stripe \u2014 card details never touch BillTap",
                  "No merchant account \u2014 your money never passes through us"].map((f) => (
                  <li key={f} className="flex items-start gap-3">
                    <Check className="w-4 h-4 mt-1 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                    <span className="text-sm font-light" style={{ color: "var(--text-primary)" }}>{f}</span>
                  </li>
                ))}
              </ul>

              {/* The three plans from shared/finance.js TIERS. Every plan gets
                  the same 30-day trial; the form below starts it. */}
              <div className="mt-10">
                <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Choose your plan</p>
                <div className="grid gap-3">
                  {PLANS.map((p) => (
                    <div key={p.id} className="p-5 rounded-2xl flex items-start justify-between gap-4"
                      style={{ background: p.best ? "rgba(240,180,41,.08)" : "var(--card-fill)", border: `1px solid ${p.best ? "rgba(240,180,41,.4)" : "var(--card-edge)"}` }}>
                      <div>
                        <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                          {p.name}
                          {p.best && <span className="ml-2 text-[10px] uppercase tracking-[.12em] px-2 py-0.5 rounded-full align-middle" style={{ background: GOLD, color: INK }}>Best value</span>}
                        </p>
                        <p className="mt-1.5 text-xs font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>{p.desc}</p>
                      </div>
                      <p className="font-display text-2xl leading-none shrink-0" style={{ color: "var(--notice-text)" }}>
                        ${p.price}<span className="font-body text-xs font-light" style={{ color: "var(--text-secondary)" }}>/mo</span>
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs font-light" style={{ color: "var(--text-secondary)" }}>
                  Every plan: 30-day free trial, no contract, cancel anytime. More than one location? Each additional room or location is $99 a month. Already on a trial? Switch Financial Intelligence on from your dashboard.
                </p>
              </div>

              {/*
                The comparison this page was missing, and it was already
                written. /blog/podium-alternative argues the difference on
                mechanism — asked at the table versus texted days later, no POS
                integration to schedule — and it was reachable only from the
                blog index, which nobody arriving on a sales page visits. An
                operator weighing this against the tool they have heard of is
                the reader it was written for.
              */}
              <Link to="/blog/podium-alternative"
                className="mt-7 inline-flex items-center gap-2 text-sm font-medium"
                style={{ color: "var(--notice-text)" }}>
                Comparing us against Podium?
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
              <button type="button" onClick={() => chooseIntent("demo")}
                className="mt-3 flex items-center gap-2 text-sm font-medium"
                style={{ color: "var(--text-primary)" }}>
                Not ready for a trial? See it with your name on it
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <hr className="rst-rule my-8" />
              <p className="rst-eyebrow" style={{ color: "var(--notice-text)" }}>Questions? Let's talk.</p>
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <a href="tel:+17028440938" className="flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                  <Phone className="w-3.5 h-3.5" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                  (702) 844-0938
                </a>
                <a href="mailto:hello@billtap.app" className="flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                  <Mail className="w-3.5 h-3.5" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                  hello@billtap.app
                </a>
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.1}>
            {/* The scroll target is the form card, not the section: on a phone
                the pricing column stacks above it, and centring the section
                left the form itself below the fold. */}
            <div id="signup" ref={formRef} className="p-7 sm:p-9 rounded-3xl scroll-mt-20"
              style={{
                background: "linear-gradient(165deg, var(--card-fill) 0%, var(--card-fill) 100%)",
                border: "1px solid var(--card-edge)",
                boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)",
              }}>
              {status === "done" ? (
                <div className="py-10 text-center" role="status" aria-live="polite">
                  <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-6"
                    style={{ background: "rgba(240,180,41,.14)", border: "1px solid rgba(240,180,41,.35)" }}>
                    <Check className="w-7 h-7" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-3xl">{intent === "demo" ? "Your demo is on its way." : "You're in."}</h3>
                  <p className="mt-3 text-sm leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
                    {intent === "demo"
                      ? "We'll build a live page with your restaurant's name on it and send you the link within one business day. Sooner is fine too — (702) 844-0938."
                      : "We'll call within one business day to get your table tents printed and your trial switched on. Sooner is fine too — (702) 844-0938."}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate>
                  {/*
                    Two offers, one form.

                    The trial asks an owner who has never heard of us to commit
                    to thirty days of table tents. The demo asks for nothing:
                    we build a live page with their name on it (the /new tool,
                    on the 168-hour clock in wrangler.jsonc), and they scan it
                    on their own phone. For an owner who does not know us yet,
                    that is the better first step — so it is offered beside the
                    trial rather than hidden behind a sales call.
                  */}
                  <div role="group" aria-label="What would you like?"
                    className="mb-7 grid grid-cols-2 gap-1 p-1 rounded-full"
                    style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
                    {[["trial", "Free trial"], ["demo", "Free demo page"]].map(([value, label]) => (
                      <button key={value} type="button" onClick={() => setIntent(value)}
                        aria-pressed={intent === value}
                        className="py-2.5 rounded-full text-sm font-semibold transition-colors"
                        style={intent === value
                          ? { background: GOLD, color: INK }
                          : { background: "transparent", color: "var(--text-secondary)" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <h3 className="font-display text-3xl leading-tight">
                    {intent === "demo" ? "See it with your name on it" : "Start your free trial"}
                  </h3>
                  <p className="mt-2 text-sm font-light" style={{ color: "var(--text-tertiary)" }}>
                    {intent === "demo"
                      ? "We build a live BillTap page for your restaurant. Scan it, tap a rating, and see exactly what your guests would. The demo page stays live for 7 days. No card."
                      : "30 days free. No card. Takes about twenty seconds."}
                  </p>

                  <div className="mt-7 space-y-4">
                    <div>
                      <label htmlFor="rst-name" className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                        Restaurant name <span style={{ color: "var(--notice-text)" }}>*</span>
                      </label>
                      <input id="rst-name" className="rst-field" type="text" autoComplete="organization"
                        placeholder="Rosewood Kitchen" value={form.restaurant_name}
                        onChange={set("restaurant_name")} required />
                    </div>
                    <div>
                      <label htmlFor="rst-contact" className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                        Your name
                      </label>
                      <input id="rst-contact" className="rst-field" type="text" autoComplete="name"
                        placeholder="Alex Rivera" value={form.contact_name} onChange={set("contact_name")} />
                    </div>
                    <div>
                      <label htmlFor="rst-email" className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                        Email <span style={{ color: "var(--notice-text)" }}>*</span>
                      </label>
                      <input id="rst-email" className="rst-field" type="email" autoComplete="email" inputMode="email"
                        placeholder="you@restaurant.com" value={form.email} onChange={set("email")} required />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="rst-phone" className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Phone</label>
                        <input id="rst-phone" className="rst-field" type="tel" autoComplete="tel" inputMode="tel"
                          placeholder="(555) 012-3456" value={form.phone} onChange={set("phone")} />
                      </div>
                      <div>
                        <label htmlFor="rst-locations" className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Locations</label>
                        <select id="rst-locations" className="rst-field" value={form.locations} onChange={set("locations")}>
                          {["1", "2-5", "6-20", "21+"].map((v) => (
                            <option key={v} value={v} style={{ background: "var(--card-fill)" }}>{v.replace("-", "–")}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Honeypot — hidden from people, catnip for bots. */}
                    <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", opacity: 0 }}>
                      <label htmlFor="rst-website">Company website</label>
                      <input id="rst-website" type="text" tabIndex={-1} autoComplete="off"
                        value={form.company_website} onChange={set("company_website")} />
                    </div>
                  </div>

                  {status === "error" && (
                    <p className="mt-4 text-sm" style={{ color: "var(--error-text)" }} role="alert">{errorMsg}</p>
                  )}

                  <button type="submit" disabled={status === "loading"}
                    className="mt-7 w-full inline-flex items-center justify-center gap-2 font-semibold px-6 py-4 rounded-full transition-transform hover:scale-[1.015] disabled:opacity-60 disabled:hover:scale-100"
                    style={{ background: GOLD, color: INK, boxShadow: "0 18px 50px -22px rgba(240,180,41,.85)" }}>
                    {status === "loading"
                      ? (<><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Sending</>)
                      : (<>{intent === "demo" ? "Send me my demo" : "Start my free trial"}<ArrowRight className="w-4 h-4" aria-hidden="true" /></>)}
                  </button>

                  <p className="mt-4 text-xs text-center leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
                    We'll only use this to talk to you about {intent === "demo" ? "your demo" : "your trial"}. No lists, no resale.
                  </p>
                  {intent === "trial" && <SelfServeLink className="mt-3 text-center" />}
                </form>
              )}
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
