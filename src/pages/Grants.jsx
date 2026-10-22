import { Link } from "react-router";
import { Check, ArrowRight, Search, FileText, CalendarDays, Phone } from "lucide-react";
import Seo from "@/components/Seo";
import { GRANTS_UPDATED, WATCH_GRANTS, NEVADA_PROGRAMS, openGrants, formatClose } from "@/lib/grants";

/**
 * Landing page for the grant-help flyer (its QR code points here with
 * ?src=flyer). Same honesty rule as /restaurants: no award amount, success
 * rate or deadline BillTap has not verified, and the "no award guaranteed"
 * line stays visible. The request goes through the /restaurants form; the
 * utm_campaign files the lead as "+grant_help". Kept out of the sitemap and
 * noindexed while the offer is a flyer-only trial.
 */
const GOLD = "#f0b429";
const INK = "#0b0b0d";
const SIGNUP = "/restaurants?utm_source=flyer&utm_campaign=grant_help";
const PHONE = "(702) 844-0938";

const TIERS = [
  { icon: Search, name: "Grant Match", price: "Free for BillTap restaurants · $49 otherwise", desc: "3–5 grants your restaurant actually qualifies for, with deadlines and what each one asks for." },
  { icon: FileText, name: "Single Application", price: "$150–$300", desc: "We draft the application. You approve every word before anything is sent." },
  { icon: CalendarDays, name: "Grant Season", price: "$500, or $99/month", desc: "3–5 applications plus a monthly alert when a new grant you qualify for opens." },
];

const STEPS = ["Intake: a short call about your restaurant", "Match: the grants you qualify for", "Draft: we write, you edit and approve", "You submit, under your own name"];

function GrantRow({ g, right }) {
  return (
    <li className="p-5 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">
          {g.url ? <a href={g.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{g.name}</a> : g.name}
        </h3>
        <span className="text-sm font-semibold" style={{ color: GOLD }}>{g.amount}</span>
      </div>
      <p className="mt-1.5 text-sm font-light" style={{ color: "rgba(245,245,244,.68)" }}>{g.who}</p>
      {right && <p className="mt-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: "#30a46c" }}>{right}</p>}
    </li>
  );
}

export default function Grants() {
  // Las Vegas date, so a grant closing today is still listed all day here.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const open = openGrants(today);
  return (
    <main className="min-h-screen" style={{ background: INK, color: "#f5f5f4" }}>
      <Seo
        path="/grants"
        title="Grant Help for Las Vegas Restaurants | BillTap"
        description="We find grants your restaurant qualifies for and help you apply. Free grant match for BillTap restaurants. Flat fees only, never a cut of your award."
        noindex
      />

      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-20 pb-16">
        <Link to="/restaurants" className="text-sm hover:underline" style={{ color: GOLD }}>BillTap for restaurants</Link>

        <p className="mt-10 text-xs uppercase tracking-[.14em] font-semibold" style={{ color: "#30a46c" }}>Grant help for Vegas restaurants</p>
        <h1 className="mt-3 font-display leading-[1.02]" style={{ fontSize: "clamp(2.4rem, 6vw, 4.2rem)" }}>
          We find the grants you qualify for. You keep running your kitchen.
        </h1>
        <p className="mt-6 text-lg leading-relaxed font-light max-w-2xl" style={{ color: "rgba(245,245,244,.72)" }}>
          Grant listings are long, and the deadlines don't wait for a slow week. Tell us about
          your restaurant once and we'll come back with the few grants that fit, then help you
          apply.
        </p>

        <div className="mt-10 flex flex-col sm:flex-row gap-3">
          <Link to={SIGNUP} className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full"
            style={{ background: GOLD, color: INK }}>
            Get your free grant match <ArrowRight className="w-4 h-4" />
          </Link>
          <a href={`tel:${PHONE.replace(/\D/g, "")}`} className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full"
            style={{ border: "1px solid rgba(245,245,244,.28)", color: "#f5f5f4" }}>
            <Phone className="w-4 h-4" aria-hidden="true" /> Call {PHONE}
          </a>
        </div>
        <p className="mt-3 text-sm" style={{ color: "rgba(245,245,244,.45)" }}>
          The match is free when you use BillTap, which comes with a 30-day free trial and no card.
        </p>

        <div className="mt-16 grid md:grid-cols-3 gap-4">
          {TIERS.map(({ icon: Icon, name, price, desc }) => (
            <div key={name} className="p-6 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)" }}>
              <Icon className="w-5 h-5" style={{ color: GOLD }} aria-hidden="true" />
              <h2 className="mt-4 font-semibold text-lg leading-snug">{name}</h2>
              <p className="mt-1 text-sm font-semibold" style={{ color: GOLD }}>{price}</p>
              <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.64)" }}>{desc}</p>
            </div>
          ))}
        </div>

        <ol className="mt-16 grid sm:grid-cols-2 md:grid-cols-4 gap-4">
          {STEPS.map((s, i) => (
            <li key={s} className="text-sm font-light" style={{ color: "rgba(245,245,244,.8)" }}>
              <span className="block font-display text-2xl" style={{ color: GOLD }}>{i + 1}</span>{s}
            </li>
          ))}
        </ol>

        <section id="list" className="mt-16">
          <h2 className="font-display text-3xl">Grants open now</h2>
          <p className="mt-2 text-sm" style={{ color: "rgba(245,245,244,.5)" }}>
            Updated {formatClose(GRANTS_UPDATED)}. A free list for local owners, whether or not you work with us.
          </p>
          <ul className="mt-6 space-y-3">
            {open.map((g) => <GrantRow key={g.name} g={g} right={g.closes ? `Closes ${formatClose(g.closes)}` : g.when} />)}
          </ul>

          <h2 className="mt-12 font-display text-2xl">Restaurant grants: watch for the next round</h2>
          <ul className="mt-6 space-y-3">
            {WATCH_GRANTS.map((g) => <GrantRow key={g.name} g={g} />)}
          </ul>

          <h2 className="mt-12 font-display text-2xl">Nevada and Las Vegas programs</h2>
          <p className="mt-2 text-sm" style={{ color: "rgba(245,245,244,.5)" }}>
            No-strings Nevada grants are rare; most state help is reimbursement, training money or loans.
            None of these lists a deadline, so call or check that a program is open before applying.
          </p>
          <ul className="mt-6 space-y-3">
            {NEVADA_PROGRAMS.map((g) => <GrantRow key={g.name} g={g} right="Call or check first" />)}
          </ul>

          <p className="mt-8 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
            For free local help, the{" "}
            <a href="https://nevadasbdc.org" target="_blank" rel="noopener noreferrer" className="underline">Nevada Small Business Development Center</a>{" "}
            offers no-cost advising to Nevada businesses. Terms change, so confirm with each funder before
            applying. BillTap is not affiliated with any funder listed.
          </p>
        </section>

        <div className="mt-16 p-7 rounded-2xl" style={{ background: "rgba(240,180,41,.06)", border: "1px solid rgba(240,180,41,.25)" }}>
          <h2 className="font-display text-2xl">Flat fees only. Never a cut of your award.</h2>
          <ul className="mt-4 space-y-2.5">
            {[
              "You know the price before we start, whatever the grant is worth",
              "Nothing goes out without your approval, and you submit it yourself",
              "This is help with the application only. No grant award is guaranteed",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
                <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#30a46c" }} aria-hidden="true" />{t}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12 text-center">
          <Link to={SIGNUP} className="inline-flex items-center gap-2 font-semibold px-7 py-4 rounded-full" style={{ background: GOLD, color: INK }}>
            Start with the free match <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </main>
  );
}
