import { Link } from "react-router";
import Seo from "@/components/Seo";
import { ReadingHeader } from "@/components/MarketingChrome";
import { Button } from "@/components/ui/button";

export default function About() {
  return (
    <div className="min-h-screen bg-background text-ink">
      <Seo
        path="/about"
        title="About BillTap — Why We Built It"
        description="BillTap started with one annoying question at the end of every meal: who owes what? Here's how we set out to answer it, and why restaurants now use it to hear from unhappy guests."
      />
      <ReadingHeader />

      <main id="main" className="max-w-[1200px] mx-auto px-5 sm:px-6 py-14 sm:py-20 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0 lg:sticky lg:top-10 lg:self-start">
          <h1 className="m-0 font-display font-bold text-ink leading-[1.05] text-[clamp(40px,5vw,60px)]">About BillTap</h1>
          <p className="m-0 mt-5 max-w-[30ch] text-xl leading-relaxed text-ink-2">
            BillTap was born from a simple frustration: splitting bills should be easy, but it&apos;s always awkward.
          </p>
        </div>

        <div className="min-w-0 max-w-[64ch] flex flex-col gap-5 text-lg leading-relaxed text-ink-2">
          <h2 className="m-0 font-display font-bold text-2xl text-ink">The story</h2>
          <p className="m-0">
            After yet another dinner where we spent 20 minutes calculating who owes what, downloading yet another app,
            and still forgetting someone&apos;s Venmo request, I knew there had to be a better way.
          </p>
          <p className="m-0">BillTap is built on three principles:</p>
          <dl className="m-0 grid gap-4 border-t border-card-edge pt-4">
            <div><dt className="font-semibold text-ink">No accounts required</dt><dd className="m-0">Guests join by scanning a QR code.</dd></div>
            <div><dt className="font-semibold text-ink">No math</dt><dd className="m-0">AI reads the receipt, splits automatically.</dd></div>
            <div><dt className="font-semibold text-ink">No awkwardness</dt><dd className="m-0">Everyone sees who&apos;s paid in real time.</dd></div>
          </dl>
          <p className="m-0">
            This is a solo project, built in public. Every feature comes from real user feedback.
            No roadmap, no promises: just shipping what people actually need.
          </p>
          <p className="m-0">
            Splitting the check turned out to be the one moment every guest has their phone out, so it is
            also the moment to ask how the meal went. That became{" "}
            <Link to="/restaurants" className="underline underline-offset-4 text-link">BillTap for Restaurants</Link>:
            guests rate the visit, and a low rating emails the manager while there is still time to make it
            right. Diners at a BillTap restaurant split free; the restaurant pays for the guest recovery side.
          </p>

          <div className="mt-6 pt-8 border-t border-card-edge flex flex-col items-start gap-4">
            <h2 className="m-0 font-display font-bold text-2xl text-ink">Try it free for 14 days</h2>
            <p className="m-0">Split your first bill in under 2 minutes. BillTap is $3.99 a month after a 14-day free trial, and friends you split with never pay.</p>
            <Button asChild variant="gold" size="cta"><Link to="/new-receipt">Split a bill now</Link></Button>
          </div>
        </div>
      </main>
    </div>
  );
}
