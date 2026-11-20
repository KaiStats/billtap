import { Link } from "react-router";
import { QrCode } from "lucide-react";
import Seo from "@/components/Seo";

export default function About() {
  return (
    <div className="min-h-screen" style={{ background: "#F6F3EC", color: "#14181f" }}>
      <Seo
        path="/about"
        title="About BillTap — Why We Built It"
        description="BillTap started with one annoying question at the end of every meal: who owes what? Here's how we set out to answer it, and why restaurants now use it to hear from unhappy guests."
      />
      <style>{`
        .font-heading { font-family: 'Inter Tight', 'Inter', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
      `}</style>

      {/* Nav */}
      <nav className="border-b" style={{ borderColor: "#E6DFCF" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "#f0b429" }}>
              <QrCode className="w-5 h-5" style={{ color: "#14181f" }} />
            </div>
            <span className="font-heading font-bold text-lg" style={{ color: "#14181f" }}>BillTap</span>
          </div>
          <Link to="/" className="text-sm font-medium hover:text-primary transition-colors" style={{ color: "#4A5060" }}>
            ← Back to Home
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="py-16 md:py-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h1 className="font-heading font-bold text-4xl md:text-5xl mb-6" style={{ color: "#14181f" }}>About BillTap</h1>
          <p className="text-lg md:text-xl leading-relaxed" style={{ color: "#4A5060" }}>
            BillTap was born from a simple frustration: splitting bills should be easy, but it's always awkward.
          </p>
        </div>
      </section>

      {/* Story */}
      <section className="py-16" style={{ background: "#FFFFFF" }}>
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="font-heading font-bold text-2xl md:text-3xl mb-6" style={{ color: "#14181f" }}>The Story</h2>
          <div className="space-y-4 text-base leading-relaxed" style={{ color: "#4A5060" }}>
            <p>
              After yet another dinner where we spent 20 minutes calculating who owes what, downloading yet another app, 
              and still forgetting someone's Venmo request, I knew there had to be a better way.
            </p>
            <p>
              BillTap is built on three principles:
            </p>
            <ul className="list-disc list-inside space-y-2 ml-4">
              <li><strong>No accounts required</strong> — Guests join by scanning a QR code</li>
              <li><strong>No math</strong> — AI reads the receipt, splits automatically</li>
              <li><strong>No awkwardness</strong> — Everyone sees who's paid in real time</li>
            </ul>
            <p>
              This is a solo project, built in public. Every feature comes from real user feedback. 
              No roadmap, no promises — just shipping what people actually need.
            </p>
            <p>
              Splitting the check turned out to be the one moment every guest has their phone out, so it is
              also the moment to ask how the meal went. That became{" "}
              <Link to="/restaurants" className="underline" style={{ color: "#7A5A00" }}>BillTap for Restaurants</Link>:
              guests rate the visit, and a low rating emails the manager while there is still time to make it
              right. Splitting stays free for diners; restaurants pay for the guest recovery side.
            </p>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="font-heading font-bold text-2xl md:text-3xl mb-6" style={{ color: "#14181f" }}>Try It Free</h2>
          <p className="text-lg mb-8" style={{ color: "#4A5060" }}>
            Split your first bill in under 2 minutes. No credit card. No account needed.
          </p>
          <Link to="/new-receipt" className="inline-block px-8 py-4 rounded-xl font-bold text-lg transition-all hover:opacity-90" style={{ background: "#f0b429", color: "#14181f" }}>
            Split a Bill Now →
          </Link>
        </div>
      </section>
    </div>
  );
}