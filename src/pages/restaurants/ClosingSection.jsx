/**
 * The final call and the footer.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Link } from "react-router";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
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
          <Button type="button" variant="gold" size="cta" onClick={() => chooseIntent("trial")}>
            Start free trial
          </Button>
          <Button type="button" variant="white" size="cta" onClick={() => chooseIntent("demo")}>
            See it with your name on it
          </Button>
        </div>
        <a href="tel:+17028440938" className="mt-5 inline-flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
          <Phone className="w-3.5 h-3.5" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          Call the founder: (702) 844-0938
        </a>
        <p className="mt-3 text-sm" style={{ color: "var(--text-secondary)" }}>$149 a month, 30-day free trial, no credit card required</p>
        <SelfServeLink className="mt-2" />
      </section>

      {/* ── Footer ────────────────────────────────────── */}
      <footer style={{ borderTop: "1px solid var(--card-edge)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12">
          <p className="font-display text-2xl" style={{ color: "var(--notice-text)" }}>
            Every guest asked. Every unhappy one heard first.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>© {new Date().getFullYear()} BillTap</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <Link to="/split-bills" className="inline-flex items-center min-h-11" style={{ color: "var(--text-secondary)" }}>Split a bill</Link>
              <Link to="/privacy" className="inline-flex items-center min-h-11" style={{ color: "var(--text-secondary)" }}>Privacy</Link>
              <Link to="/privacy#privacy-choices" className="inline-flex items-center min-h-11" style={{ color: "var(--text-secondary)" }}>Your Privacy Choices</Link>
              <Link to="/terms" className="inline-flex items-center min-h-11" style={{ color: "var(--text-secondary)" }}>Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
