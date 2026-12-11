import Seo from "@/components/Seo";
import { postSchema } from "@/lib/posts";
import { Link } from "react-router";

// Same accent the /restaurants page uses. Kept local rather than imported:
// GOLD is a page-level const over there, not an exported module.
// Links only: a darker gold that reads on the light page (the 20 Nov 2026
// white, black and gold look). Plain #f0b429 text fails contrast on white.
const GOLD = "var(--notice-text)";

/*
 * What this post may and may not say about Podium.
 *
 * It used to state as fact how Podium works inside a restaurant: that staff
 * must collect a number, that requests arrive "a day or two later", that it
 * "wants to connect to your POS". None of that was sourced, and a competitor's
 * product changes without telling us. The post now compares two approaches,
 * asking by text after the visit and asking at the table, makes claims only
 * about BillTap, and tells the reader to check Podium's side with Podium.
 */

const LEAD = { color: "rgba(20,24,31,.86)", fontSize: "1.125rem", lineHeight: 1.7, marginBottom: "1.5rem" };
const P = { color: "rgba(20,24,31,.76)", lineHeight: 1.75, marginBottom: "1rem" };
const H2 = { color: "var(--text-primary)", fontSize: "1.6rem", fontWeight: 600, marginTop: "2.5rem", marginBottom: ".75rem" };
const H3 = { color: "var(--text-primary)", fontSize: "1.1rem", fontWeight: 600, marginTop: "1.75rem", marginBottom: ".5rem" };

export default function BlogPost01PodiumAlternative() {
  return (
    <main className="min-h-screen" style={{ background: "hsl(var(--background))" }}>
      <Seo
        path="/blog/podium-alternative"
        title="Podium Alternative for Restaurants | BillTap"
        description="How BillTap differs from text-based review tools like Podium: guests are asked at the table, a low rating reaches a manager right away, and there is nothing to integrate."
        type="article"
        schema={postSchema("podium-alternative", "How BillTap differs from text-based review tools like Podium: guests are asked at the table, a low rating reaches a manager right away, and there is nothing to integrate.")}
      />

      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 sm:py-20">
        <Link to="/blog" className="inline-flex items-center text-sm hover:underline" style={{ color: GOLD }}>
          ← All posts
        </Link>

        <h1 className="font-display mt-6 mb-8" style={{ color: "var(--text-primary)", fontSize: "2.5rem", lineHeight: 1.15 }}>
          Podium Alternative for Restaurants
        </h1>

      <p style={LEAD}>
        Podium is best known for messaging: review requests, customer conversations and
        marketing sent by text. BillTap starts somewhere else, at the table, in the minute
        a guest has their phone out to split the check. Which one fits depends on what you
        want the tool to do.
      </p>

      <h2 style={H2}>Asking by text, after the visit</h2>
      <p style={P}>
        A review request sent by text needs a phone number and the guest&apos;s consent to be
        texted, and it reaches them once they have left. That can work well for businesses
        that already take a number for a booking or an appointment. In a walk-in dining room
        it means somebody has to collect the number first, and whatever the guest tells you
        arrives after the table has gone.
      </p>

      <h2 style={H2}>What BillTap does instead</h2>

      <h3 style={H3}>Guests are asked at the table</h3>
      <p style={P}>
        Guests scan a QR code on the table, split the check on their own phones, and rate
        the visit when they&apos;re done. Nobody on your staff has to ask or take a number.
      </p>

      <h3 style={H3}>A low rating reaches you while you can still use it</h3>
      <p style={P}>
        A low rating emails your manager right away with the table and what went wrong,
        often while the guest is still in the dining room. That&apos;s a manager walking over
        with a fix, rather than a reply typed into Google a week later.
      </p>

      <h3 style={H3}>Nothing to integrate</h3>
      <p style={P}>
        BillTap doesn&apos;t connect to your POS. You put the table tents out and it works
        alongside whatever you already ring orders into.
      </p>

      <h3 style={H3}>The review flow is honest</h3>
      <p style={P}>
        Every guest gets the same Google review link regardless of what they rated. Nothing
        is gated or hidden by score. The rating just decides whether you also get an alert.
      </p>

      <h3 style={H3}>Email only, no texting</h3>
      <p style={P}>
        BillTap asks guests for an email address only, and only if they choose to leave one.
        It sends no texts. If texting your guests is what you want, BillTap is not the tool
        for that.
      </p>

      <h2 style={H2}>The short version</h2>
      <p style={P}>
        If you want a messaging platform, look at Podium. If you want to hear from an
        unhappy table before it leaves, with no integration and no phone numbers to collect,
        that is what BillTap is built for. Podium&apos;s features and pricing are theirs to
        describe, so check their site for the current details before you compare.
      </p>

        <div className="mt-14 pt-8" style={{ borderTop: "1px solid rgba(20,24,31,.12)" }}>
          <p style={{ color: "rgba(20,24,31,.66)", fontSize: ".875rem" }}>
            BillTap is $149/month after a 30-day free trial. No contract, cancel anytime.{" "}
            <Link to="/restaurants" style={{ color: GOLD }} className="underline underline-offset-2">
              See how it works
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
