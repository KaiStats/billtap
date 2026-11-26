/**
 * Navigation bar and hero.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Link } from "react-router";
import { motion } from "framer-motion";
import {
  ArrowRight, Check, Phone,
} from "lucide-react";
import { GOLD, INK } from "./content";
import { Img, Reveal, SelfServeLink } from "./widgets";

export default function HeroSection({ heroRef, heroY, heroFade, chooseIntent }) {
  return (
    <>
      {/* ── Nav ─────────────────────────────────────────────── */}
      <nav className="fixed top-0 inset-x-0 z-50 backdrop-blur-xl"
        style={{ background: "hsl(var(--background) / .9)", borderBottom: "1px solid var(--card-edge)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: GOLD }}>
              <span className="font-black text-sm" style={{ color: INK }}>B</span>
            </div>
            <span className="font-display text-xl tracking-tight" style={{ color: "var(--text-primary)" }}>BillTap</span>
            <span className="hidden sm:inline rst-eyebrow px-2 py-1 rounded-full"
              style={{ background: "rgba(240,180,41,.1)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.25)" }}>
              For Restaurants
            </span>
          </Link>
          {/* Every "Start free trial" button opens the two-field form: a name
              and an email, before any login wall. The instant path (sign in,
              add the restaurant, the 30 days start) stays one link away as
              SelfServeLink, beside the hero, the form and the final call. */}
          <button type="button" onClick={() => chooseIntent("trial")}
            className="inline-flex items-center text-sm font-semibold px-4 py-2 rounded-full transition-transform hover:scale-[1.03]"
            style={{ background: GOLD, color: INK }}>
            Start free trial
          </button>
        </div>
      </nav>

      {/* ── Hero ────────────────────────────────────────────── */}
      {/* The hero is a photograph, so it keeps the ink surface: .rst-ink sets
          the light-on-dark values of the same tokens the rest of the page reads
          as dark-on-paper (PageHead.jsx). */}
      <header ref={heroRef} className="relative overflow-hidden rst-grain rst-ink"
        style={{ minHeight: "clamp(660px, 98vh, 940px)" }}>
        <motion.div className="absolute inset-0" style={{ y: heroY, opacity: heroFade }}>
          <div className="absolute inset-0 overflow-hidden">
            <Img name="hero" alt="" eager to={1} position="62% 40%"
              className="rst-kb absolute inset-0 w-full h-full object-cover" />
          </div>
          <div className="absolute inset-0" aria-hidden="true"
            style={{
              background:
                "radial-gradient(120% 85% at 74% 26%, rgba(240,180,41,.16) 0%, transparent 56%), linear-gradient(180deg, rgba(11,11,13,.62) 0%, rgba(11,11,13,.82) 44%, " + INK + " 96%)",
            }} />
        </motion.div>

        <div className="relative max-w-6xl mx-auto px-5 sm:px-8 flex flex-col justify-center"
          style={{ minHeight: "clamp(660px, 98vh, 940px)" }}>
          <div className="pt-24 pb-16 max-w-3xl">
            <Reveal>
              <div className="inline-flex items-center gap-2 rst-eyebrow px-3 py-1.5 rounded-full mb-8"
                style={{ background: "rgba(240,180,41,.1)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.3)" }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: GOLD }} />
                At the table or at the counter
              </div>
            </Reveal>

            <Reveal delay={0.06}>
              {/*
                Sans for the problem, serif italic for the promise — the mix is
                the signature.

                Was "Turn every split check into more 5-star reviews." Two things
                wrong with it. It spoke only to table service, which RESTAURANTS_PAGE.md
                calls a minority of the rooms this is for — an owner behind a
                counter read "split check" and left. And "more 5-star reviews" is
                the line every review tool leads with, which makes $149 a price
                comparison. The problem this product solves that nothing else in
                the room does is the unhappy guest who leaves without a word.
              */}
              <h1 className="leading-[0.94]" style={{ fontSize: "clamp(2.4rem, 6.2vw, 4.6rem)" }}>
                <span className="font-body font-semibold tracking-[-0.04em] block">
                  Find out when a guest is unhappy.
                </span>
                <span className="font-display italic block mt-2" style={{
                  fontSize: "1.12em",
                  background: "linear-gradient(100deg, #f0b429 0%, #ffd97a 45%, #e0952a 100%)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>
                  While you can still make it right.
                </span>
              </h1>
            </Reveal>

            <Reveal delay={0.12}>
              <p className="mt-8 text-lg sm:text-xl leading-relaxed max-w-xl font-light"
                style={{ color: "var(--text-secondary)" }}>
                BillTap emails your manager the moment a guest rates a visit low —{" "}
                <em className="font-display not-italic" style={{ color: "#fff", fontSize: "1.12em" }}>often while they&apos;re still in the room</em>.
                Every guest can still leave an honest Google review.
              </p>
            </Reveal>

            <Reveal delay={0.15}>
              <ul className="mt-7 grid sm:grid-cols-3 gap-3 max-w-2xl">
                {[
                  ["Instant alerts", "The table, the rating and what went wrong."],
                  ["A chance to make it right", "Your manager can reach the guest, often before they leave."],
                  ["Honest public reviews", "Every guest gets the same Google link."],
                ].map(([t, d]) => (
                  <li key={t} className="text-sm leading-snug">
                    <span className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--text-primary)" }}>
                      <Check className="w-4 h-4 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />{t}
                    </span>
                    <span className="block mt-1 font-light" style={{ color: "var(--text-secondary)" }}>{d}</span>
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay={0.18}>
              <div className="mt-10 flex flex-col sm:flex-row gap-3 sm:items-center">
                <button type="button" onClick={() => chooseIntent("trial")}
                  className="group inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-transform hover:scale-[1.02]"
                  style={{ background: GOLD, color: INK, boxShadow: "0 18px 50px -18px rgba(240,180,41,.8)" }}>
                  Start free trial
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </button>
                <button onClick={() => chooseIntent("demo")}
                  className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-colors"
                  style={{ color: "var(--text-primary)", border: "1px solid var(--text-tertiary)", background: "var(--card-fill)" }}>
                  See it with your name on it
                </button>
              </div>
              <a href="tel:+17028440938" className="mt-4 inline-flex items-center gap-2 text-sm font-medium"
                style={{ color: "var(--text-primary)" }}>
                <Phone className="w-3.5 h-3.5" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                Rather talk to a person? Call the founder: (702) 844-0938
              </a>
              <p className="mt-3 text-sm" style={{ color: "var(--text-secondary)" }}>
                Takes 20 seconds. No credit card required. 30-day free trial, cancel anytime.
              </p>
              <SelfServeLink className="mt-2" />
            </Reveal>
          </div>
        </div>
      </header>
    </>
  );
}
