/**
 * The final call and the footer.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Link } from "react-router";
import {
  ArrowRight, Phone,
} from "lucide-react";
import { GOLD, INK } from "./content";
import { SelfServeLink } from "./widgets";

export default function ClosingSection({ chooseIntent }) {
  return (
    <>
      {/* ── Final call ── */}
      <section id="start" className="relative max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24 text-center">
        <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
          Find out about the next unhappy table while you can still fix it.
        </h2>
        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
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
        <a href="tel:+17028440938" className="mt-5 inline-flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
          <Phone className="w-3.5 h-3.5" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          Call the founder: (702) 844-0938
        </a>
        <p className="mt-3 text-sm" style={{ color: "var(--text-secondary)" }}>$149 a month · 30-day free trial · No credit card required</p>
        <SelfServeLink className="mt-2" />
      </section>

      {/* ── Footer ────────────────────────────────────── */}
      <footer style={{ borderTop: "1px solid var(--card-edge)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12">
          <p className="font-display text-2xl" style={{ color: "var(--notice-text)" }}>
            Every guest asked. Every unhappy one heard first.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
            <p className="text-sm font-light" style={{ color: "var(--text-secondary)" }}>© {new Date().getFullYear()} BillTap</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <Link to="/split-bills" style={{ color: "var(--text-tertiary)" }}>Split a bill</Link>
              <Link to="/privacy" style={{ color: "var(--text-tertiary)" }}>Privacy</Link>
              <Link to="/privacy#privacy-choices" style={{ color: "var(--text-tertiary)" }}>Your Privacy Choices</Link>
              <Link to="/terms" style={{ color: "var(--text-tertiary)" }}>Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
