import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import Seo from "@/components/Seo";
import { Logo } from "@/components/MarketingChrome";
import { BorderBeam } from "@/components/magicui/border-beam";
import { DotPattern } from "@/components/magicui/dot-pattern";
import { Highlighter } from "@/components/magicui/highlighter";
import { BlurFade } from "@/components/magicui/blur-fade";
import { accessToken } from "@/lib/supabase";
import LivingTable from "@/components/split-v2/LivingTable";
import { Button } from "@/components/ui/button";

/*
 * billtap.app/ — the consumer front door: BillTap Social and BillTap Home.
 *
 * Replaced two pages on 20 November 2026, by the owner's decision: the
 * restaurant-owner landing that used to sit at / (owners now arrive at
 * /restaurants, where every flyer and QR code already points), and the dark
 * consumer page at /split-bills, which now redirects here. /restaurants is
 * untouched and stays on its own dark design.
 *
 * Look ("Soft Bento", white, black and gold): warm paper ground, white cards
 * with soft depth, gold #f0b429 only for the next action, ink for text, one
 * pastel per person. Outfit for display and Work Sans for reading, both
 * self-hosted. The hero is the product working (the Living Table demo).
 *
 * Every claim on this page is tied to code in src/consumerClaims.test.mjs and
 * src/frontPage.test.mjs. The Splitwise comparison names its source and states
 * only what Splitwise says about itself.
 */


/**
 * Scales the 390×844 demo phone down to fit narrow screens without changing
 * its internal layout, and reserves only the scaled height.
 * @param {{ children: any }} props
 */
function FitPhone({ children }) {
  const ref = useRef(null);
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setK(Math.min(1, el.clientWidth / 390));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="w-full min-w-0 overflow-hidden" style={{ height: 844 * k }}>
      <div style={{ width: 390, transform: `scale(${k})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
}

function Tick({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className="shrink-0 mt-0.5">
      <circle cx="10" cy="10" r="9" fill="#D6F5E8" />
      <path d="m6 10.2 2.6 2.6L14 7.4" stroke="#0E7A52" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @param {{ p: string, bg: string, fg: string, size?: number }} props */

/**
 * The whole life of a shared expense, in the order it happens. Every line is
 * something the app does today; nothing here is a plan. Each line is tied to
 * the code that makes it true in src/consumerClaims.test.mjs.
 */
const lifecycle = [
  { title: "Capture the bill", desc: "Photograph it, pick a screenshot from your photos, or type the amount." },
  { title: "Understand the receipt", desc: "Every line, the tax, tip, fees and discounts, checked against the printed total." },
  { title: "Divide it fairly", desc: "Equally, by exact amounts, percentages, shares or item by item. Several people can pay one bill." },
  { title: "Track who paid", desc: "A payment someone reports waits as on its way until it is confirmed, so nobody is marked paid by mistake." },
  { title: "Settle up", desc: "The fewest payments to square everyone, opened in Venmo, Cash App or PayPal with the amount filled in, or Zelle." },
  { title: "Remember it", desc: "Each expense keeps its receipt photo, its comments and every edit. Search all of it." },
  { title: "See where it went", desc: "Your share by month, by category and by group, across everything you split." },
];

/**
 * Splitwise's side is taken from its own App Store listing (free features,
 * the Pro list, and its support team's reply on the daily limit), November
 * 2026. Only things Splitwise says about itself; no reviews, no guesses.
 */
const comparison = [
  { what: "Expenses you can add", them: "4 a day on the free plan", us: "Unlimited" },
  { what: "Scan and itemize a receipt", them: "Pro", us: "Free" },
  { what: "Keep the receipt photo", them: "Pro", us: "Free" },
  { what: "Search every expense", them: "Pro", us: "Free" },
  { what: "Currency conversion", them: "Pro", us: "Free" },
  { what: "Spending by category", them: "Pro", us: "Free for this month and last; all time with Pro" },
];

const freeFeatures = [
  "Unlimited bill splits",
  "All 3 split modes",
  "QR code generation",
  "AI receipt scanning",
  "Up to 10 people per session",
  "Basic settlement via payment links",
  "Venmo, Cash App, Zelle and PayPal",
  "Guest access (no account)",
  "Groups for roommates, couples and trips: unlimited expenses, no sign-up for anyone in them",
  "Split by amount, %, shares or item, plus repeating rent and bills",
  "Travel in any currency, a settlement center across all your groups, and answers to \"who owes me?\" from your own records",
  "Several people can pay one expense, and every group exports to a spreadsheet",
  "Your spending this month and last, by category and group, across everything you split",
  "Every expense keeps its receipt photo, its history and a conversation",
  "People: where you stand with each person across all your groups",
];

/** Fifty, not "unlimited": MAX_PARTY is a hard 50. */
const proFeatures = [
  "Everything in Free",
  "Your running tab — every bill still settling, across all your meals, in one place",
  "Up to 50 people per split — five times the free limit",
  "Group insights: every month side by side and all-time totals",
  "Your spending over 12 months and all time, monthly budgets by category, and a download of everything",
  "Covers everyone in the groups you create, so they never need their own subscription",
];

const faqs = [
  { q: "Do I need to download an app?", a: "No. BillTap works in any mobile browser. Guests join by scanning a QR code — no download, no account required." },
  { q: "Is BillTap really free?", a: "Yes. The free plan covers unlimited splits, up to 10 people per session, all 3 split modes, AI receipt scanning, and settlement via payment links — no credit card required. Pro ($3.99/mo) adds your running tab — every bill still settling in one place — and raises the limit to 50 people per split." },
  { q: "What is the difference between BillTap Social and BillTap Home?", a: "They are the same app. Social is for one-off and occasional spending with friends: a dinner check, a birthday, a trip. Home is for people who share money every month: rent, utilities, internet, groceries and subscriptions, with a usual split such as 60/40. You can be in both." },
  { q: "How does the QR code work?", a: "The host generates a unique QR code after scanning the receipt. Guests scan it to join the split instantly. Tokens refresh every 25 minutes for security." },
  { q: "What payment apps are supported?", a: "Venmo, Cash App, Zelle and PayPal. Guests tap their preferred method and pay in one tap. Hosts see who's paid in real time." },
  { q: "Is there a limit on group size?", a: "Free supports up to 10 people per session — enough for most dinners. An 11th person is told the split is full, and you're told on your own screen once the table hits 10. Pro ($3.99/mo) raises it, and keeps every unsettled bill in one running tab." },
  { q: "Is my data secure?", a: "Yes. QR tokens are HMAC-signed and time-limited. We don't sell data. Receipts and split history are private to session participants." },
];

const STEPS = [
  ["01", "Scan the receipt", "Point your camera at the check. Every line, the tax and the total come in on their own."],
  ["02", "Share the table", "Friends scan your code or open your link and tap what they had. You watch the table fill in live."],
  ["03", "Get paid back", "Each person pays their exact share in Venmo, Cash App or PayPal with the amount filled in, or Zelle."],
];

export default function FrontPage() {
  const navigate = useNavigate();

  /* ── Pro checkout (moved from the old /split-bills page unchanged) ── */
  const [proBusy, setProBusy] = useState(false);
  const [proError, setProError] = useState(null);
  const [billingInterval, setBillingInterval] = useState("monthly");
  const [annualAvailable, setAnnualAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    // Yearly appears only when the server says a checkout for it would succeed.
    fetch("/api/fn/getBillingConfig", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then((r) => r.json())
      .then((d) => { if (alive) setAnnualAvailable(Boolean(d?.annual_available)); })
      .catch(() => { /* no toggle, monthly only — the safe default */ });
    return () => { alive = false; };
  }, []);

  const startProCheckout = async () => {
    if (proBusy) return;
    setProError(null);
    setProBusy(true);
    try {
      // A plain fetch with the bearer attached by hand: create-pro-checkout is
      // a top-level route, not part of the /api/fn map that invoke() calls.
      const token = await accessToken();
      const res = await fetch("/api/create-pro-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        // The server treats anything but 'annual' as monthly, so a stale value
        // can only ever undersell, never overcharge.
        body: JSON.stringify({ plan: billingInterval }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) { window.location.href = data.url; return; }
      if (data.code === "unauthorized") {
        navigate("/login?redirect=" + encodeURIComponent("/#pricing"));
        return;
      }
      if (data.code === "already_pro") { setProError("You're already on Pro — nothing more to do."); return; }
      setProError(
        data.code === "not_configured"
          ? "Pro isn't open for sign-ups yet — check back shortly."
          : (data.error || "Could not open checkout. Try again in a moment."),
      );
    } catch {
      setProError("Could not reach checkout. Check your connection and try again.");
    } finally {
      setProBusy(false);
    }
  };

  // Meta Pixel "PackagePicker" once when pricing enters view (as on the old page).
  useEffect(() => {
    const el = document.getElementById("pricing");
    if (!el || typeof window.fbq !== "function") return;
    let fired = false;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !fired) { fired = true; window.fbq("trackCustom", "PackagePicker"); io.disconnect(); }
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /* ── Product updates (the waitlist endpoint, as on the old page) ── */
  const [updatesEmail, setUpdatesEmail] = useState("");
  const [updatesStatus, setUpdatesStatus] = useState(null); // null | "loading" | "done" | "error"
  const joinUpdates = async (e) => {
    e.preventDefault();
    const email = updatesEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setUpdatesStatus("error"); return; }
    setUpdatesStatus("loading");
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // company_website is the honeypot the endpoint checks.
        body: JSON.stringify({ email, source: "home", company_website: "" }),
      });
      if (!res.ok) throw new Error(`waitlist responded ${res.status}`);
      setUpdatesStatus("done");
    } catch {
      setUpdatesStatus("error");
    }
  };

  // BillTap 2.0 (Figma "27 · billtap.app home (desktop)" and "29 · … (phone)").
  // Kai's call (7 Dec): the design's short top half, then the sections that
  // carry the proof and the price below it, restyled. Removed only what the
  // design replaces: the "fair to the salad" bento (the hero line and the
  // three steps say it now) and the big gold closing banner (the "free at the
  // table" band). Every claim the page makes is still tied to code by
  // src/consumerClaims.test.mjs and src/frontPage.test.mjs. One gold action:
  // "Split a bill, free". Pro's trial button is ink, its card edged in gold.
  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-ink">
      <Seo
        path="/"
        title="BillTap — One bill. Every expense. Everyone settled."
        description="Split the dinner check by the dish, run a trip in any currency, and share rent and bills with roommates. Free: no daily limit, no app, no sign-up for anyone. Settle by Venmo, Cash App, Zelle or PayPal."
        schema={[
          {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "BillTap",
            applicationCategory: "FinanceApplication",
            operatingSystem: "Web",
            url: "https://billtap.app/",
            description: "Split a restaurant check by what each person had, run trips and households as shared groups, and settle up through the payment apps people already use. No app download and no account.",
            offers: [
              {
                "@type": "Offer",
                name: "Free",
                price: "0",
                priceCurrency: "USD",
                availability: "https://schema.org/InStock",
                description: "Unlimited bill splits for up to 10 people per split, all three split modes, receipt scanning and QR sharing, and unlimited groups. No credit card.",
              },
              {
                "@type": "Offer",
                name: "Pro",
                price: "3.99",
                priceCurrency: "USD",
                availability: "https://schema.org/InStock",
                url: "https://billtap.app/#pricing",
                description: "$3.99 per month after a 14-day free trial. Adds a running tab across meals and raises the limit to 50 people per split.",
                priceSpecification: {
                  "@type": "UnitPriceSpecification",
                  price: "3.99",
                  priceCurrency: "USD",
                  unitCode: "MON",
                  unitText: "month",
                  billingDuration: 1,
                  billingIncrement: 1,
                },
                seller: { "@type": "Organization", name: "BillTap", url: "https://billtap.app" },
                areaServed: { "@type": "Country", name: "US" },
              },
            ],
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((faq) => ({ "@type": "Question", name: faq.q, acceptedAnswer: { "@type": "Answer", text: faq.a } })),
          },
        ]}
      />

      <header className="border-b border-card-edge">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5 min-h-11 no-underline text-ink">
            <Logo size={32} alt="" />
            <span className="font-display font-bold text-xl tracking-[-0.02em]">BillTap</span>
          </Link>
          <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
            <a href="#pricing" className="hidden md:inline-flex items-center min-h-11 text-[15px] font-medium text-ink px-3 rounded-xl hover:bg-secondary">Pricing</a>
            <Link to="/restaurants" className="inline-flex items-center min-h-11 text-[15px] font-medium text-ink px-3 rounded-xl border border-card-edge bg-card-fill hover:bg-secondary">For restaurants</Link>
            <Link to="/login" className="inline-flex items-center min-h-11 text-[15px] font-medium text-ink px-3 rounded-xl hover:bg-secondary">Sign in</Link>
            <Button asChild variant="ink" size="touch" className="hidden sm:inline-flex min-h-11 ml-1 text-[15px]"><Link to="/new-receipt">Start a table</Link></Button>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* Hero. Magic UI DotPattern behind it, faded out toward the edges. */}
        <div className="relative isolate overflow-hidden">
        <DotPattern className="-z-10 text-ink/[0.12] [mask-image:radial-gradient(ellipse_70%_65%_at_30%_45%,#000_30%,transparent_75%)]" />
        <section className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-20 flex flex-wrap items-center gap-12">
          <div className="flex-[999_1_460px] min-w-0 flex flex-col gap-6">
            <h1 className="m-0 font-display font-bold tracking-[-0.035em] leading-[1.02] text-ink text-[clamp(40px,5.2vw,64px)]">
              Split the bill <Highlighter>at the table.</Highlighter> Settle up later.
            </h1>
            <p className="m-0 max-w-[560px] text-lg leading-relaxed text-ink-2">
              One phone scans the check and everyone taps their own dishes, so tax and tip follow what each person actually had. Friends join from a link: no app, no account. Then everyone pays their share in Venmo, Cash App, Zelle or PayPal.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="gold" size="cta"><Link to="/new-receipt">Split a bill, free</Link></Button>
              <Button asChild variant="white" size="cta"><Link to="/home?new=1">Start a group</Link></Button>
            </div>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-ink-2">
              <li className="inline-flex items-center gap-2"><Tick />No download for friends</li>
              <li className="inline-flex items-center gap-2"><Tick />Receipt scanning, free</li>
              <li className="inline-flex items-center gap-2"><Tick />No daily limit</li>
            </ul>
          </div>
          <div className="flex-[1_1_340px] min-w-0 flex flex-col items-center gap-2">
            {/* The working table (sample data, labelled inside it), where the
                design draws a picture of one. */}
            <div className="w-full max-w-[390px]">
              <FitPhone><LivingTable /></FitPhone>
            </div>
            <p className="m-0 text-sm text-ink-2">This table works. Tap a seat.</p>
          </div>
        </section>
        </div>

        {/* Three steps */}
        <section id="how" aria-labelledby="how-title" className="border-y border-card-edge bg-card-fill/60 scroll-mt-6">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-12">
            <h2 id="how-title" className="sr-only">How it works</h2>
            <ol className="m-0 p-0 list-none grid gap-3 sm:grid-cols-3">
              {STEPS.map(([n, title, body], i) => (
                <li key={n} className="rounded-2xl p-5 bg-card-fill border border-card-edge shadow-surface flex flex-col gap-2">
                  <span aria-hidden="true" className="w-7 h-7 rounded-full bg-secondary border border-card-edge text-ink text-sm font-bold inline-flex items-center justify-center">{i + 1}</span>
                  <h3 className="m-0 font-display font-bold text-xl text-ink">{title}</h3>
                  <p className="m-0 text-[15px] leading-relaxed text-ink-2">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Social and Home */}
        <BlurFade>
        <section aria-labelledby="two-ways" className="max-w-[1200px] mx-auto px-5 sm:px-6 py-16 flex flex-col gap-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="two-ways" className="m-0 max-w-[620px] font-display font-bold tracking-[-0.03em] leading-[1.08] text-[clamp(30px,3.4vw,44px)]">Keep running tabs with roommates and trips.</h2>
            <p className="m-0 max-w-[420px] text-base leading-relaxed text-ink-2">BillTap Social for nights out and trips. BillTap Home for the people you live with. Same balances, same settle-up, and you can be in both.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <article id="social" className="rounded-2xl p-6 md:p-8 bg-card-fill border border-card-edge shadow-surface flex flex-col gap-5 scroll-mt-6">
              <div className="flex flex-col gap-2">
                <span className="self-start text-xs font-bold tracking-[0.06em] uppercase text-ink-2">BillTap Social</span>
                <h3 className="m-0 font-display font-bold text-2xl tracking-[-0.02em] text-ink">Dinners, friends and trips.</h3>
                <p className="m-0 text-base leading-relaxed text-ink-2">For the check that just landed and the weekend you are planning. Everyone pays for what they had, wherever they had it.</p>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col gap-2.5 text-[15px] leading-snug text-ink">
                <li className="flex gap-2.5"><Tick />Split a restaurant check by the dish. The table joins from a QR code.</li>
                <li className="flex gap-2.5"><Tick />Trips in any currency, with the cost per person and per day.</li>
                <li className="flex gap-2.5"><Tick />Shared plates divide on their own, and so do tax and tip.</li>
                <li className="flex gap-2.5"><Tick />Settle in Venmo, Cash App or PayPal with the amount filled in, or Zelle.</li>
              </ul>
              <div className="flex-1" />
              <div aria-hidden="true" className="rounded-xl border border-card-edge bg-background p-4 flex flex-col gap-2 text-sm">
                <span className="font-display font-bold text-base text-ink">Tahoe trip · settle in 3</span>
                <span className="flex justify-between"><span>Maya → Ari</span><span className="mono font-bold">$312.00</span></span>
                <span className="flex justify-between"><span>Dev → You</span><span className="mono font-bold text-owed">$204.00</span></span>
                <span className="flex justify-between"><span>Dev → Ari</span><span className="mono font-bold">$16.00</span></span>
                <span className="text-xs text-ink-2">Sample numbers</span>
              </div>
              <Button asChild variant="white" size="touch" className="self-start px-5"><Link to="/new-receipt">Split a bill</Link></Button>
            </article>

            <article id="home-life" className="rounded-2xl p-6 md:p-8 bg-card-fill border border-card-edge shadow-surface flex flex-col gap-5 scroll-mt-6">
              <div className="flex flex-col gap-2">
                <span className="self-start text-xs font-bold tracking-[0.06em] uppercase text-ink-2">BillTap Home</span>
                <h3 className="m-0 font-display font-bold text-2xl tracking-[-0.02em] text-ink">Roommates, couples and the bills that repeat.</h3>
                <p className="m-0 text-base leading-relaxed text-ink-2">For rent, the electric bill and the grocery run you do every week. One tab that carries forward, so nobody keeps score in their head.</p>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col gap-2.5 text-[15px] leading-snug text-ink">
                <li className="flex gap-2.5"><Tick />One tap for Rent, Utilities, Internet, Groceries and Subscriptions, repeating monthly.</li>
                <li className="flex gap-2.5"><Tick />A usual split for your household, like 60/40, that every expense starts from.</li>
                <li className="flex gap-2.5"><Tick />Who owes whom across every group, carried forward until it is settled.</li>
                <li className="flex gap-2.5"><Tick />Weekly email reminders for members who opt in.</li>
              </ul>
              <div className="flex-1" />
              <div aria-hidden="true" className="rounded-xl border border-card-edge bg-background p-4 flex flex-col gap-2 text-sm">
                <span className="font-display font-bold text-base text-ink">Apartment 4B · usual split 60/40</span>
                <span className="flex justify-between"><span>Rent · monthly</span><span className="mono font-bold">$2,400.00</span></span>
                <span className="flex justify-between"><span>Internet · monthly</span><span className="mono font-bold">$70.00</span></span>
                <span className="flex justify-between"><span>You owe Sam</span><span className="mono font-bold text-owe">$988.00</span></span>
                <span className="text-xs text-ink-2">Sample numbers</span>
              </div>
              <Button asChild variant="white" size="touch" className="self-start px-5"><Link to="/home?new=1">Start a household</Link></Button>
            </article>
          </div>
        </section>
        </BlurFade>

        {/* Free at the table */}
        <BlurFade>
        <section className="bg-card-fill border-y border-card-edge">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-10 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="m-0 font-display font-bold text-[clamp(24px,2.6vw,32px)] tracking-[-0.02em] text-ink">Splitting at the table is free.</h2>
              <p className="m-0 mt-1 text-base text-ink-2">No account needed to scan a check, claim items or pay your share.</p>
            </div>
            <span className="mono text-sm font-bold px-4 py-2 rounded-full bg-secondary border border-card-edge text-ink">$0 at the table</span>
          </div>
        </section>
        </BlurFade>

        {/* Restaurants */}
        <BlurFade>
        <section className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-10">
          <div className="rounded-2xl p-6 bg-secondary border border-card-edge flex flex-wrap items-center justify-between gap-4">
            <div className="flex-[1_1_360px]">
              <h2 className="m-0 font-display font-bold text-xl text-ink">Own a restaurant?</h2>
              <p className="m-0 mt-1 text-base text-ink-2">BillTap&apos;s Guest Recovery System alerts the owner the moment a table rates you low, and sends every guest the same one-tap Google review link.</p>
            </div>
            <Link to="/restaurants" className="inline-flex items-center min-h-11 font-semibold text-link underline-offset-4 hover:underline">For restaurants <span aria-hidden="true" className="ml-1">→</span></Link>
          </div>
        </section>
        </BlurFade>

        {/* Everything in one app */}
        <BlurFade>
        <section aria-labelledby="lifecycle" className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-20 flex flex-col gap-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="lifecycle" className="m-0 max-w-[620px] font-display font-bold tracking-[-0.03em] leading-[1.08] text-[clamp(30px,3.4vw,44px)]">The whole life of a shared expense.</h2>
            <p className="m-0 max-w-[400px] text-base leading-relaxed text-ink-2">Every line here is something BillTap does today, for Social and Home alike.</p>
          </div>
          <ol className="m-0 p-0 list-none grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {lifecycle.map((step, i) => (
              <li key={step.title} className="rounded-2xl p-5 bg-card-fill border border-card-edge shadow-surface flex flex-col gap-2">
                <span aria-hidden="true" className="w-7 h-7 rounded-full bg-secondary border border-card-edge text-ink text-sm font-bold inline-flex items-center justify-center">{i + 1}</span>
                <h3 className="m-0 font-display font-bold text-lg text-ink">{step.title}</h3>
                <p className="m-0 text-[15px] leading-relaxed text-ink-2">{step.desc}</p>
              </li>
            ))}
          </ol>
        </section>
        </BlurFade>

        {/* Comparison, sourced */}
        <BlurFade>
        <section aria-labelledby="compare" className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-20">
          <div className="rounded-2xl p-6 md:p-10 bg-card-fill border border-card-edge shadow-surface flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="compare" className="m-0 max-w-[620px] font-display font-bold tracking-[-0.03em] leading-[1.08] text-[clamp(28px,3vw,40px)]">What Splitwise charges for, free</h2>
              <p className="m-0 max-w-[380px] text-base leading-relaxed text-ink-2">The free plans side by side. No ads and no countdown before you save.</p>
            </div>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Splitwise free plan compared with BillTap free (scrolls sideways)">
              <table className="w-full text-[15px] min-w-[520px]">
                <caption className="sr-only">Splitwise free plan compared with BillTap free</caption>
                <thead>
                  <tr className="text-xs font-bold tracking-[0.06em] uppercase text-ink-2 text-left bg-secondary">
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Feature</span></th>
                    <th scope="col" className="px-4 py-3">Splitwise</th>
                    <th scope="col" className="px-4 py-3">BillTap</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.what} className="border-t border-card-edge">
                      <th scope="row" className="px-4 py-3.5 font-semibold text-left align-top text-ink">{row.what}</th>
                      <td className="px-4 py-3.5 text-ink-2 align-top">{row.them}</td>
                      <td className="px-4 py-3.5 font-semibold align-top text-ink">{row.us}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="m-0 text-xs leading-relaxed text-ink-2">
              Splitwise&apos;s side is from its own{" "}
              <a href="https://apps.apple.com/us/app/splitwise/id458023433" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-link">App Store listing</a>{" "}
              in November 2026: the features it lists for Pro, and its support team&apos;s reply that the free plan allows four new expenses a day. Plans change; check theirs before you choose. Splitwise is a trademark of Splitwise, Inc.
            </p>
          </div>
        </section>
        </BlurFade>

        {/* Pricing */}
        <BlurFade>
        <section id="pricing" aria-labelledby="pricing-title" className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-20 flex flex-col gap-8 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="pricing-title" className="m-0 max-w-[620px] font-display font-bold tracking-[-0.03em] leading-[1.08] text-[clamp(30px,3.4vw,44px)]">Start free. Upgrade when you need more.</h2>
            <p className="m-0 max-w-[400px] text-base leading-relaxed text-ink-2">Free covers most dinners, trips and households. Pro is for the people who keep the books.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2 items-stretch">
            <div className="rounded-2xl p-6 md:p-8 bg-card-fill border border-card-edge shadow-surface flex flex-col">
              <h3 className="m-0 font-display font-bold text-2xl text-ink">Free</h3>
              <p className="m-0 mt-1 text-sm text-ink-2">For most dinners, trips and households.</p>
              <p className="m-0 mt-5 flex items-baseline gap-1.5"><span className="mono font-bold text-5xl tabular-nums text-ink">$0</span><span className="text-ink-2">/ forever</span></p>
              <ul className="m-0 p-0 list-none flex flex-col gap-2.5 mt-6 mb-8 flex-1 text-[15px] leading-snug text-ink">
                {freeFeatures.map((f) => <li key={f} className="flex gap-2.5"><Tick />{f}</li>)}
              </ul>
              <Button asChild variant="white" size="cta" className="w-full"><Link to="/login">Start free</Link></Button>
              <p className="m-0 mt-3 text-center text-xs text-ink-2">Guests joining a split never need an account. To keep your own history, sign in with email or Google — the account is created on first use. No password, no credit card.</p>
            </div>

            <div className="rounded-2xl p-6 md:p-8 bg-card-fill border-2 border-primary shadow-surface flex flex-col relative">
              <BorderBeam size={140} duration={10} borderWidth={2} colorFrom="#1E2430" colorTo="#F0B429" />
              <span className="absolute -top-3 left-6 bg-primary text-ink text-xs font-bold rounded-full px-3 py-1">Most popular</span>
              <h3 className="m-0 font-display font-bold text-2xl text-ink">Pro</h3>
              <p className="m-0 mt-1 text-sm text-ink-2">Never lose track of who&apos;s paid you back.</p>
              {annualAvailable && (
                <div role="group" aria-label="Billing interval" className="mt-5 self-start inline-flex rounded-xl p-1 text-sm font-semibold bg-secondary border border-card-edge">
                  <button type="button" onClick={() => setBillingInterval("monthly")} aria-pressed={billingInterval === "monthly"} className={`px-3 min-h-10 rounded-lg ${billingInterval === "monthly" ? "bg-card-fill text-ink shadow-surface" : "text-ink-2"}`}>Monthly</button>
                  <button type="button" onClick={() => setBillingInterval("annual")} aria-pressed={billingInterval === "annual"} className={`px-3 min-h-10 rounded-lg ${billingInterval === "annual" ? "bg-card-fill text-ink shadow-surface" : "text-ink-2"}`}>
                    Yearly <span className="ml-1 text-[10px] font-bold">SAVE 37%</span>
                  </button>
                </div>
              )}
              <p className="m-0 mt-5 flex items-baseline gap-1.5">
                {billingInterval === "annual"
                  ? (<><span className="mono font-bold text-5xl tabular-nums text-ink">$29.99</span><span className="text-ink-2">/ year</span></>)
                  : (<><span className="mono font-bold text-5xl tabular-nums text-ink">$3.99</span><span className="text-ink-2">/ month</span></>)}
              </p>
              {billingInterval === "annual" && <p className="m-0 mt-1.5 text-xs text-notice-ink">Just $2.50/mo, billed yearly · vs $3.99/mo</p>}
              <ul className="m-0 p-0 list-none flex flex-col gap-2.5 mt-6 mb-8 flex-1 text-[15px] leading-snug text-ink">
                {proFeatures.map((f) => <li key={f} className="flex gap-2.5"><Tick />{f}</li>)}
              </ul>
              <Button type="button" variant="ink" size="cta" onClick={startProCheckout} disabled={proBusy} className="w-full disabled:opacity-60">
                {proBusy ? "Opening checkout…" : "Start Pro free trial"}
              </Button>
              {proError && <p role="alert" className="m-0 mt-3 text-center text-xs text-error-ink">{proError}</p>}
              <p className="m-0 mt-3 text-center text-xs text-ink-2">14-day free trial · Then {billingInterval === "annual" ? "$29.99/yr" : "$3.99/mo"} · Payments by Stripe</p>
            </div>
          </div>
        </section>
        </BlurFade>

        {/* FAQ */}
        <BlurFade>
        <section aria-labelledby="faq" className="max-w-[900px] mx-auto px-5 sm:px-6 pt-20 flex flex-col gap-5">
          <h2 id="faq" className="m-0 font-display font-bold tracking-[-0.03em] leading-[1.08] text-[clamp(28px,3vw,40px)]">Questions</h2>
          <div className="flex flex-col gap-2">
            {faqs.map((f) => (
              <details key={f.q} className="group rounded-2xl px-5 py-4 bg-card-fill border border-card-edge shadow-surface">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 font-semibold text-base text-ink min-h-11">
                  {f.q}
                  <span aria-hidden="true" className="text-ink-2 text-xl transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="m-0 mt-2 text-[15px] leading-relaxed text-ink-2">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
        </BlurFade>

        {/* Product updates */}
        <BlurFade>
        <section aria-labelledby="updates" className="max-w-[1200px] mx-auto px-5 sm:px-6 pt-20 pb-16">
          <div className="rounded-2xl p-6 md:p-8 bg-card-fill border border-card-edge shadow-surface flex flex-wrap items-center justify-between gap-6">
            <div className="flex-[1_1_320px] flex flex-col gap-1.5">
              <h2 id="updates" className="m-0 font-display font-bold text-2xl text-ink">What shipped this week</h2>
              <p className="m-0 text-[15px] text-ink-2">Built in public. One short email when something real changes, nothing else.</p>
            </div>
            {updatesStatus === "done" ? (
              <p role="status" className="m-0 font-semibold text-owed">You&apos;re on the list.</p>
            ) : (
              <form onSubmit={joinUpdates} className="flex-[1_1_360px] flex flex-wrap gap-2">
                <label htmlFor="updates-email" className="sr-only">Email address</label>
                <input id="updates-email" type="email" required value={updatesEmail} onChange={(e) => setUpdatesEmail(e.target.value)} placeholder="you@example.com" className="flex-[1_1_220px] h-12 rounded-xl border border-input bg-card-fill px-4 text-base text-ink placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
                <Button type="submit" variant="ink" size="cta" disabled={updatesStatus === "loading"} className="disabled:opacity-60">{updatesStatus === "loading" ? "Adding…" : "Get updates"}</Button>
                {updatesStatus === "error" && <p role="alert" className="m-0 w-full text-sm text-error-ink">That didn&apos;t go through. Check the address and try again.</p>}
              </form>
            )}
          </div>
        </section>
        </BlurFade>
      </main>

      <footer className="border-t border-card-edge">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-sm text-ink-2">
          <span className="flex items-center gap-2.5"><Logo size={24} alt="" />© 2026 BillTap · C&amp;H Consulting Services, LLC</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/about" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">About</Link>
            <Link to="/blog" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Blog</Link>
            <Link to="/changelog" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Changelog</Link>
            <Link to="/restaurants" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">For restaurants</Link>
            <a href="mailto:hello@billtap.app" className="inline-flex items-center min-h-11 text-link underline-offset-4 hover:underline">hello@billtap.app</a>
            <Link to="/privacy" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Privacy</Link>
            <Link to="/privacy#privacy-choices" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Your Privacy Choices</Link>
            <Link to="/terms" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Terms</Link>
            <Link to="/security" className="inline-flex items-center min-h-11 text-ink-2 underline-offset-4 hover:underline">Security</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
