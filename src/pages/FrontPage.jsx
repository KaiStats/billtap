import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { QRCodeSVG } from "qrcode.react";
import Seo from "@/components/Seo";
import { Logo } from "@/components/MarketingChrome";
import { accessToken } from "@/lib/supabase";
import LivingTable from "@/components/split-v2/LivingTable";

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

const OUTFIT = { fontFamily: "Outfit, 'Inter Tight', system-ui, sans-serif" };
const CARD_SHADOW = { boxShadow: "0 1px 0 rgba(20,24,31,0.04), 0 24px 48px -32px rgba(20,24,31,0.4)" };
const H2 = { ...OUTFIT, fontSize: "clamp(34px, 4.2vw, 56px)" };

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
function Dot({ p, bg, fg, size = 26 }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center justify-center rounded-full font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42, background: bg, color: fg }}>{p}</span>
  );
}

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

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F3EC] text-[#14181f]" style={{ fontFamily: "'Work Sans', Inter, system-ui, sans-serif" }}>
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

      <header className="max-w-[1200px] mx-auto px-6 py-[22px] flex flex-wrap items-center justify-between gap-4">
        <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5 no-underline text-[#14181f]">
          <Logo size={38} alt="" />
          <span className="font-bold text-[22px] tracking-[-0.02em]" style={OUTFIT}>BillTap</span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-1.5">
          <a href="#social" className="hidden md:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Social</a>
          <a href="#home-life" className="hidden md:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Home</a>
          <a href="#pricing" className="hidden md:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Pricing</a>
          <Link to="/restaurants" className="text-[15px] font-semibold text-[#14181f] px-4 py-3 rounded-[14px] border-[1.5px] border-[#14181f] hover:bg-white/70">For restaurants</Link>
          <Link to="/login" className="hidden sm:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Sign in</Link>
          <Link to="/new-receipt" className="ml-1.5 text-[15px] font-bold bg-[#14181f] text-[#FFFBF2] px-[18px] py-3 rounded-[14px]">Start a table</Link>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="max-w-[1200px] mx-auto px-6 pt-10 pb-24 flex flex-wrap items-center gap-14">
          <div className="flex-[999_1_460px] min-w-0 flex flex-col gap-7">
            <span className="self-start inline-flex items-center gap-2 bg-white rounded-full py-2 pl-2 pr-3.5 text-sm font-semibold" style={{ boxShadow: "0 8px 20px -14px rgba(20,24,31,0.35)" }}>
              <span className="bg-[#FFF3D1] text-[#6B4E00] rounded-full px-2.5 py-1 text-xs font-bold">Try it</span>
              <span className="hidden lg:inline">The table on the right works. Tap a seat.</span>
              <span className="lg:hidden">The table below works. Tap a seat.</span>
            </span>
            <h1 className="m-0 font-bold tracking-[-0.045em] leading-[0.98]" style={{ ...OUTFIT, fontSize: "clamp(46px, 6.4vw, 88px)" }}>
              One bill.<br />Every expense.<br /><span className="text-[#4A5060]">Everyone settled.</span>
            </h1>
            <p className="m-0 max-w-[540px] leading-relaxed text-[#4A5060]" style={{ fontSize: "clamp(17px, 1.5vw, 20px)" }}>
              From dinner tonight to the trip next month and the rent every month after. Scan the receipt and share the table: everyone taps their own dishes, and tax and tip follow what each person actually had. Friends join from a link: no app, no account.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/new-receipt" className="text-[17px] font-bold bg-[#f0b429] text-[#14181f] px-[26px] py-[18px] rounded-[18px]" style={{ boxShadow: "0 14px 28px -14px rgba(176,127,0,0.7)" }}>Split a bill, free</Link>
              <Link to="/home?new=1" className="text-[17px] font-semibold bg-white text-[#14181f] px-6 py-[18px] rounded-[18px]" style={{ boxShadow: "0 10px 24px -16px rgba(20,24,31,0.35)" }}>Start a group</Link>
            </div>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-x-[22px] gap-y-2.5 text-sm font-medium text-[#4A5060]">
              <li className="inline-flex items-center gap-2"><Tick />No download for friends</li>
              <li className="inline-flex items-center gap-2"><Tick />Receipt scanning, free</li>
              <li className="inline-flex items-center gap-2"><Tick />No daily limit</li>
            </ul>
          </div>
          <div className="flex-[1_1_340px] min-w-0 flex justify-center">
            <div className="relative" style={{ width: 390, maxWidth: "100%" }}>
              <FitPhone><LivingTable /></FitPhone>
              <div aria-hidden="true" className="hidden xl:flex absolute items-center gap-2.5 bg-white rounded-[18px] px-3.5 py-3 -rotate-3" style={{ left: -170, top: 120, boxShadow: "0 18px 36px -18px rgba(20,24,31,0.45)" }}>
                <Dot p="M" bg="#CFE2FF" fg="#1D4FA8" size={32} />
                <span className="flex flex-col"><span className="text-sm font-semibold">Maya took the elote</span><span className="text-xs text-[#5B6170]">shared with Dev, ÷2</span></span>
              </div>
              <div aria-hidden="true" className="hidden xl:block absolute bg-[#14181f] text-[#FFFBF2] rounded-full px-4 py-2.5 text-sm font-bold" style={{ left: -200, bottom: 120, boxShadow: "0 14px 28px -18px rgba(20,24,31,0.6)" }}>
                Dev paid you <span className="text-[#f0b429]">$14.31</span>
              </div>
            </div>
          </div>
        </section>

        {/* Two ways: Social and Home */}
        <section aria-labelledby="two-ways" className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 id="two-ways" className="m-0 max-w-[640px] font-bold tracking-[-0.04em] leading-[1.02]" style={H2}>Two ways to share money. One app.</h2>
            <p className="m-0 max-w-[420px] text-[17px] leading-relaxed text-[#4A5060]">BillTap Social for nights out and trips. BillTap Home for the people you live with. Same balances, same settle-up, and you can be in both.</p>
          </div>
          <div className="flex flex-wrap gap-4">
            <article id="social" className="flex-[1_1_460px] bg-white rounded-[36px] p-8 md:p-10 flex flex-col gap-7 scroll-mt-6" style={CARD_SHADOW}>
              <div className="flex flex-col gap-3">
                <span className="self-start text-[13px] font-bold tracking-[0.08em] uppercase bg-[#14181f] text-[#f0b429] rounded-full px-3 py-1.5">BillTap Social</span>
                <h3 className="m-0 font-bold text-[32px] tracking-[-0.03em] leading-tight" style={OUTFIT}>Dinners, friends and trips.</h3>
                <p className="m-0 text-base leading-relaxed text-[#4A5060]">For the check that just landed and the weekend you are planning. Everyone pays for what they had, wherever they had it.</p>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col gap-3 text-[15px] leading-snug">
                <li className="flex gap-2.5"><Tick />Split a restaurant check by the dish. The table joins from a QR code.</li>
                <li className="flex gap-2.5"><Tick />Trips in any currency, with the cost per person and per day.</li>
                <li className="flex gap-2.5"><Tick />Shared plates divide on their own, and so do tax and tip.</li>
                <li className="flex gap-2.5"><Tick />Settle in Venmo, Cash App or PayPal with the amount filled in, or Zelle.</li>
              </ul>
              <div className="flex-1" />
              <div aria-hidden="true" className="bg-[#14181f] text-[#FFFBF2] rounded-[22px] p-[18px] flex flex-col gap-2.5 text-sm tabular-nums">
                <span className="font-semibold text-base" style={OUTFIT}>Tahoe trip · settle in 3</span>
                <span className="flex justify-between"><span>Maya → Ari</span><span className="font-bold">$312.00</span></span>
                <span className="flex justify-between"><span>Dev → You</span><span className="font-bold text-[#f0b429]">$204.00</span></span>
                <span className="flex justify-between"><span>Dev → Ari</span><span className="font-bold">$16.00</span></span>
                <span className="text-xs text-[#B9BFCC]">Sample numbers</span>
              </div>
              <Link to="/new-receipt" className="self-start text-base font-bold bg-[#f0b429] text-[#14181f] px-6 py-4 rounded-[16px]">Split a bill</Link>
            </article>

            <article id="home-life" className="flex-[1_1_460px] bg-[#14181f] text-[#FFFBF2] rounded-[36px] p-8 md:p-10 flex flex-col gap-7 scroll-mt-6">
              <div className="flex flex-col gap-3">
                <span className="self-start text-[13px] font-bold tracking-[0.08em] uppercase bg-[#f0b429] text-[#14181f] rounded-full px-3 py-1.5">BillTap Home</span>
                <h3 className="m-0 font-bold text-[32px] tracking-[-0.03em] leading-tight" style={OUTFIT}>Roommates, couples and the bills that repeat.</h3>
                <p className="m-0 text-base leading-relaxed text-[#C9CEDA]">For rent, the electric bill and the grocery run you do every week. One tab that carries forward, so nobody keeps score in their head.</p>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col gap-3 text-[15px] leading-snug text-[#EEF1F7]">
                <li className="flex gap-2.5"><Tick />One tap for Rent, Utilities, Internet, Groceries and Subscriptions, repeating monthly.</li>
                <li className="flex gap-2.5"><Tick />A usual split for your household, like 60/40, that every expense starts from.</li>
                <li className="flex gap-2.5"><Tick />Who owes whom across every group, carried forward until it is settled.</li>
                <li className="flex gap-2.5"><Tick />Weekly email reminders for members who opt in.</li>
              </ul>
              <div className="flex-1" />
              <div aria-hidden="true" className="bg-[#FFFBF2] text-[#14181f] rounded-[22px] p-[18px] flex flex-col gap-2.5 text-sm tabular-nums">
                <span className="font-semibold text-base" style={OUTFIT}>Apartment 4B · usual split 60/40</span>
                <span className="flex justify-between"><span>Rent · monthly</span><span className="font-bold">$2,400.00</span></span>
                <span className="flex justify-between"><span>Internet · monthly</span><span className="font-bold">$70.00</span></span>
                <span className="flex justify-between"><span>You owe Sam</span><span className="font-bold text-[#7A5A00]">$988.00</span></span>
                <span className="text-xs text-[#5B6170]">Sample numbers</span>
              </div>
              <Link to="/home?new=1" className="self-start text-base font-bold bg-[#f0b429] text-[#14181f] px-6 py-4 rounded-[16px]">Start a household</Link>
            </article>
          </div>
        </section>

        {/* Restaurants. Straight after the two cards (BillTap 2.0, Kai 20 Nov):
            an owner who landed on the diner front door finds their way in
            before the diner-only detail, not after the FAQ. */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px]">
          <div className="bg-[#14181f] text-[#FFFBF2] rounded-[40px] flex flex-wrap items-center justify-between gap-8" style={{ padding: "clamp(28px, 5vw, 64px)" }}>
            <div className="flex-[1_1_420px] flex flex-col gap-3.5">
              <span className="text-[13px] font-bold tracking-[0.08em] uppercase text-[#f0b429]">For restaurants</span>
              <h2 className="m-0 font-bold tracking-[-0.035em] leading-[1.05]" style={{ ...OUTFIT, fontSize: "clamp(30px, 3.4vw, 44px)" }}>Hear about a bad night before the guest leaves.</h2>
              <p className="m-0 max-w-[520px] text-[17px] leading-relaxed text-[#C9CEDA]">BillTap&apos;s Guest Recovery System alerts the owner the moment a table rates you low, and sends every guest the same one-tap Google review link.</p>
            </div>
            <Link to="/restaurants" className="text-[17px] font-bold bg-[#f0b429] text-[#14181f] px-[26px] py-[18px] rounded-[18px]">See BillTap for restaurants</Link>
          </div>
        </section>

        {/* Bento: why the split is fair */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="m-0 max-w-[640px] font-bold tracking-[-0.04em] leading-[1.02]" style={H2}>Fair to the person who only had a salad.</h2>
            <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-[#4A5060]">Splitting evenly is easy and almost never fair. BillTap splits by the dish, then handles the parts nobody wants to calculate.</p>
          </div>
          <div className="flex flex-wrap gap-4">
            <div className="flex-[2_1_460px] bg-white rounded-[32px] p-8 flex flex-col gap-6" style={CARD_SHADOW}>
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Everyone claims their own</h3>
                <p className="m-0 text-base leading-normal text-[#4A5060]">Tap a dish and it&apos;s yours. Tap one someone else took and you share it. Unclaimed dishes stay outlined until somebody owns up.</p>
              </div>
              <div className="flex flex-col gap-2" aria-hidden="true">
                <div className="flex items-center justify-between bg-[#FFF3D1] border-2 border-[#B07F00] rounded-2xl px-3.5 py-3"><span className="flex items-center gap-2.5 font-semibold"><Dot p="Y" bg="#f0b429" fg="#14181f" />Mezcal margarita</span><span className="font-semibold tabular-nums">$14.00</span></div>
                <div className="flex items-center justify-between bg-white border-2 border-[#ECE5D5] rounded-2xl px-3.5 py-3"><span className="flex items-center gap-2.5 font-semibold"><span className="flex"><Dot p="M" bg="#CFE2FF" fg="#1D4FA8" /><span className="-ml-1.5"><Dot p="D" bg="#C8F0DF" fg="#0E7A52" /></span></span>Elote</span><span className="flex items-center gap-2"><span className="text-xs font-bold bg-[#F1ECE0] text-[#4A5060] rounded-full px-2 py-0.5">÷2</span><span className="font-semibold tabular-nums">$7.50</span></span></div>
                <div className="flex items-center justify-between bg-white border-2 border-dashed border-[#C98E84] rounded-2xl px-3.5 py-3"><span className="font-semibold text-[#4A5060]">Churros · nobody yet</span><span className="font-semibold tabular-nums">$9.00</span></div>
              </div>
            </div>

            <div className="flex-[1_1_300px] bg-[#14181f] text-[#FFFBF2] rounded-[32px] p-8 flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Tax and tip, fairly</h3>
                <p className="m-0 text-base leading-normal text-[#C9CEDA]">Whoever had the $60 steak covers the tip on the $60 steak.</p>
              </div>
              <div className="flex-1" />
              <dl className="m-0 flex flex-col gap-2.5 text-[15px] tabular-nums">
                <div className="flex justify-between text-[#C9CEDA]"><dt>Your dishes</dt><dd className="m-0">$27.40</dd></div>
                <div className="flex justify-between text-[#C9CEDA]"><dt>Tax, your part</dt><dd className="m-0">$2.29</dd></div>
                <div className="flex justify-between text-[#C9CEDA]"><dt>20% tip, your part</dt><dd className="m-0">$5.48</dd></div>
                <div className="h-px bg-[#2E3650]" />
                <div className="flex justify-between items-baseline"><dt className="font-semibold">You pay</dt><dd className="m-0 font-bold text-[34px] text-[#f0b429]" style={OUTFIT}>$35.17</dd></div>
              </dl>
            </div>

            <div className="flex-[1_1_300px] bg-[#FFF3D1] rounded-[32px] p-8 flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Friends join from a link</h3>
                <p className="m-0 text-base leading-normal text-[#4A5060]">They scan your code or tap your link. No app store, no sign-up, no password reset at the table.</p>
              </div>
              <div className="flex-1" />
              <div className="self-start bg-white rounded-[22px] p-3.5 flex items-center gap-3.5" style={{ boxShadow: "0 14px 28px -20px rgba(20,24,31,0.5)" }}>
                <QRCodeSVG value="https://billtap.app/new-receipt" size={92} fgColor="#14181f" bgColor="#FFFFFF" level="M" title="QR code that opens BillTap to start a table" />
                <span className="text-[13px] font-semibold leading-snug text-[#4A5060] max-w-[110px]">Scan to start a table on your phone</span>
              </div>
            </div>

            <div className="flex-[2_1_460px] bg-white rounded-[32px] p-8 flex flex-col gap-5" style={CARD_SHADOW}>
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Pay the way you already do</h3>
                <p className="m-0 text-base leading-normal text-[#4A5060]">The money goes straight to your friend. BillTap never holds it.</p>
              </div>
              <ul className="m-0 p-0 list-none flex flex-wrap gap-2">
                {[["Venmo", "#3D95CE"], ["Cash App", "#16A06A"], ["PayPal", "#1D4FA8"], ["Zelle", "#6D1ED4"]].map(([n, c]) => (
                  <li key={n} className="inline-flex items-center gap-2 bg-[#F6F3EC] rounded-[14px] px-3.5 py-3 font-semibold"><span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ background: c }} />{n}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9 scroll-mt-6">
          <h2 className="m-0 font-bold tracking-[-0.04em] leading-[1.02]" style={H2}>Three taps, then dessert.</h2>
          <ol className="m-0 p-0 list-none flex flex-wrap gap-4">
            {STEPS.map(([n, title, body]) => (
              <li key={n} className="flex-[1_1_280px] border-t-[3px] border-[#14181f] pt-5 flex flex-col gap-2.5">
                <span aria-hidden="true" className="font-bold text-[64px] tracking-[-0.05em] leading-none text-[#B07F00]" style={OUTFIT}>{n}</span>
                <h3 className="m-0 font-semibold text-2xl" style={OUTFIT}>{title}</h3>
                <p className="m-0 text-base leading-relaxed text-[#4A5060]">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Everything in one app */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="m-0 max-w-[640px] font-bold tracking-[-0.04em] leading-[1.02]" style={H2}>The whole life of a shared expense.</h2>
            <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-[#4A5060]">Every line here is something BillTap does today, for Social and Home alike.</p>
          </div>
          <ol className="m-0 p-0 list-none grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))" }}>
            {lifecycle.map((step, i) => (
              <li key={step.title} className="bg-white rounded-[24px] p-6 flex flex-col gap-2" style={CARD_SHADOW}>
                <span aria-hidden="true" className="w-8 h-8 rounded-full bg-[#14181f] text-[#f0b429] text-sm font-bold inline-flex items-center justify-center" style={OUTFIT}>{i + 1}</span>
                <h3 className="m-0 font-semibold text-xl" style={OUTFIT}>{step.title}</h3>
                <p className="m-0 text-[15px] leading-relaxed text-[#4A5060]">{step.desc}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Comparison, sourced */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px]">
          <div className="bg-white rounded-[40px] flex flex-col gap-8" style={{ padding: "clamp(28px, 5vw, 64px)", boxShadow: "0 1px 0 rgba(20,24,31,0.04), 0 30px 60px -40px rgba(20,24,31,0.45)" }}>
            <div className="flex flex-wrap items-end justify-between gap-5">
              <h2 className="m-0 max-w-[620px] font-bold tracking-[-0.04em] leading-[1.04]" style={{ ...OUTFIT, fontSize: "clamp(32px, 3.6vw, 48px)" }}>What Splitwise charges for, free</h2>
              <p className="m-0 max-w-[380px] text-[17px] leading-relaxed text-[#4A5060]">The free plans side by side. No ads and no countdown before you save.</p>
            </div>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Splitwise free plan compared with BillTap free (scrolls sideways)">
              <table className="w-full border-separate border-spacing-y-2 text-[15px] min-w-[520px]">
                <caption className="sr-only">Splitwise free plan compared with BillTap free</caption>
                <thead>
                  <tr className="text-[13px] font-bold tracking-[0.06em] uppercase text-[#5B6170] text-left">
                    <th scope="col" className="px-4 font-bold"><span className="sr-only">Feature</span></th>
                    <th scope="col" className="px-4 font-bold">Splitwise</th>
                    <th scope="col" className="px-4 font-bold">BillTap</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.what}>
                      <th scope="row" className="bg-[#F6F3EC] rounded-l-2xl px-4 py-3.5 font-semibold text-left align-top">{row.what}</th>
                      <td className="bg-[#F6F3EC] px-4 py-3.5 text-[#4A5060] align-top">{row.them}</td>
                      <td className="bg-[#FFF3D1] rounded-r-2xl px-4 py-3.5 font-semibold align-top">{row.us}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="m-0 text-xs leading-relaxed text-[#5B6170]">
              Splitwise&apos;s side is from its own{" "}
              <a href="https://apps.apple.com/us/app/splitwise/id458023433" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-[#14181f]">App Store listing</a>{" "}
              in November 2026: the features it lists for Pro, and its support team&apos;s reply that the free plan allows four new expenses a day. Plans change; check theirs before you choose. Splitwise is a trademark of Splitwise, Inc.
            </p>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="m-0 max-w-[640px] font-bold tracking-[-0.04em] leading-[1.02]" style={H2}>Start free. Upgrade when you need more.</h2>
            <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-[#4A5060]">Free covers most dinners, trips and households. Pro is for the people who keep the books.</p>
          </div>
          <div className="flex flex-wrap gap-4 items-stretch">
            <div className="flex-[1_1_360px] bg-white rounded-[32px] p-8 flex flex-col" style={CARD_SHADOW}>
              <h3 className="m-0 font-bold text-2xl" style={OUTFIT}>Free</h3>
              <p className="m-0 mt-1 text-sm text-[#5B6170]">For most dinners, trips and households.</p>
              <p className="m-0 mt-5 flex items-baseline gap-1.5"><span className="font-bold text-5xl tabular-nums" style={OUTFIT}>$0</span><span className="text-[#5B6170]">/ forever</span></p>
              <ul className="m-0 p-0 list-none flex flex-col gap-3 mt-7 mb-8 flex-1 text-[15px] leading-snug">
                {freeFeatures.map((f) => <li key={f} className="flex gap-2.5"><Tick />{f}</li>)}
              </ul>
              <Link to="/login" className="block w-full py-4 rounded-[16px] font-semibold text-center border-[1.5px] border-[#E2DACA] text-[#14181f] hover:bg-[#F6F3EC]">Start free</Link>
              <p className="m-0 mt-3 text-center text-xs text-[#5B6170]">Guests joining a split never need an account. To keep your own history, sign in with email or Google — the account is created on first use. No password, no credit card.</p>
            </div>

            <div className="flex-[1_1_360px] bg-[#14181f] text-[#FFFBF2] rounded-[32px] p-8 flex flex-col relative">
              <span className="absolute -top-3 left-8 bg-[#f0b429] text-[#14181f] text-xs font-bold rounded-full px-3 py-1">Most popular</span>
              <h3 className="m-0 font-bold text-2xl" style={OUTFIT}>Pro</h3>
              <p className="m-0 mt-1 text-sm text-[#C9CEDA]">Never lose track of who&apos;s paid you back.</p>
              {annualAvailable && (
                <div role="group" aria-label="Billing interval" className="mt-5 self-start inline-flex rounded-[14px] p-1 text-sm font-semibold bg-white/10">
                  <button type="button" onClick={() => setBillingInterval("monthly")} aria-pressed={billingInterval === "monthly"} className={`px-3 min-h-[40px] rounded-[11px] ${billingInterval === "monthly" ? "bg-[#f0b429] text-[#14181f]" : "text-[#C9CEDA]"}`}>Monthly</button>
                  <button type="button" onClick={() => setBillingInterval("annual")} aria-pressed={billingInterval === "annual"} className={`px-3 min-h-[40px] rounded-[11px] ${billingInterval === "annual" ? "bg-[#f0b429] text-[#14181f]" : "text-[#C9CEDA]"}`}>
                    Yearly <span className="ml-1 text-[10px] font-bold">SAVE 37%</span>
                  </button>
                </div>
              )}
              <p className="m-0 mt-5 flex items-baseline gap-1.5">
                {billingInterval === "annual"
                  ? (<><span className="font-bold text-5xl tabular-nums" style={OUTFIT}>$29.99</span><span className="text-[#C9CEDA]">/ year</span></>)
                  : (<><span className="font-bold text-5xl tabular-nums" style={OUTFIT}>$3.99</span><span className="text-[#C9CEDA]">/ month</span></>)}
              </p>
              {billingInterval === "annual" && <p className="m-0 mt-1.5 text-xs text-[#f0b429]">Just $2.50/mo, billed yearly · vs $3.99/mo</p>}
              <ul className="m-0 p-0 list-none flex flex-col gap-3 mt-7 mb-8 flex-1 text-[15px] leading-snug text-[#EEF1F7]">
                {proFeatures.map((f) => <li key={f} className="flex gap-2.5"><Tick />{f}</li>)}
              </ul>
              <button type="button" onClick={startProCheckout} disabled={proBusy} className="w-full py-4 rounded-[16px] font-bold bg-[#f0b429] text-[#14181f] disabled:opacity-60">
                {proBusy ? "Opening checkout…" : "Start Pro free trial"}
              </button>
              {proError && <p role="alert" className="m-0 mt-3 text-center text-xs text-[#FFB4AE]">{proError}</p>}
              <p className="m-0 mt-3 text-center text-xs text-[#C9CEDA]">14-day free trial · Then {billingInterval === "annual" ? "$29.99/yr" : "$3.99/mo"} · Payments by Stripe</p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq" className="max-w-[900px] mx-auto px-6 pb-[110px] flex flex-col gap-6">
          <h2 id="faq" className="m-0 font-bold tracking-[-0.04em] leading-[1.02]" style={{ ...OUTFIT, fontSize: "clamp(30px, 3.4vw, 44px)" }}>Questions</h2>
          <div className="flex flex-col gap-2.5">
            {faqs.map((f) => (
              <details key={f.q} className="group bg-white rounded-[20px] px-6 py-5" style={CARD_SHADOW}>
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 font-semibold text-[17px] min-h-[24px]">
                  {f.q}
                  <span aria-hidden="true" className="text-[#B07F00] text-xl transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="m-0 mt-3 text-[15px] leading-relaxed text-[#4A5060]">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="max-w-[1200px] mx-auto px-6 pb-16">
          <div className="bg-[#f0b429] rounded-[48px] flex flex-col items-center gap-6 text-center" style={{ padding: "clamp(40px, 7vw, 96px) clamp(24px, 5vw, 64px)" }}>
            <h2 className="m-0 max-w-[820px] font-bold tracking-[-0.045em] leading-none" style={{ ...OUTFIT, fontSize: "clamp(38px, 5.6vw, 76px)" }}>Your next dinner is already split.</h2>
            <p className="m-0 max-w-[520px] text-lg leading-normal text-[#3A2D00]">Open BillTap in your browser, scan the check and send the link. That&apos;s the whole setup.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/new-receipt" className="text-lg font-bold bg-[#14181f] text-[#FFFBF2] px-[30px] py-5 rounded-[18px]">Split a bill</Link>
              <Link to="/home?new=1" className="text-lg font-bold bg-white/80 text-[#14181f] px-[30px] py-5 rounded-[18px]">Start a group</Link>
            </div>
          </div>
        </section>

        {/* Product updates */}
        <section aria-labelledby="updates" className="max-w-[1200px] mx-auto px-6 pb-16">
          <div className="bg-white rounded-[32px] p-8 flex flex-wrap items-center justify-between gap-6" style={CARD_SHADOW}>
            <div className="flex-[1_1_320px] flex flex-col gap-1.5">
              <h2 id="updates" className="m-0 font-semibold text-2xl" style={OUTFIT}>What shipped this week</h2>
              <p className="m-0 text-[15px] text-[#4A5060]">Built in public. One short email when something real changes, nothing else.</p>
            </div>
            {updatesStatus === "done" ? (
              <p role="status" className="m-0 font-semibold text-[#0B5E3F]">You&apos;re on the list.</p>
            ) : (
              <form onSubmit={joinUpdates} className="flex-[1_1_360px] flex flex-wrap gap-2">
                <label htmlFor="updates-email" className="sr-only">Email address</label>
                <input id="updates-email" type="email" required value={updatesEmail} onChange={(e) => setUpdatesEmail(e.target.value)} placeholder="you@example.com" className="flex-[1_1_220px] min-h-[52px] rounded-[14px] border-[1.5px] border-[#E2DACA] bg-white px-4 text-base text-[#14181f]" />
                <button type="submit" disabled={updatesStatus === "loading"} className="min-h-[52px] px-6 rounded-[14px] font-bold bg-[#14181f] text-[#FFFBF2] disabled:opacity-60">{updatesStatus === "loading" ? "Adding…" : "Get updates"}</button>
                {updatesStatus === "error" && <p role="alert" className="m-0 w-full text-sm text-[#9A2A1A]">That didn&apos;t go through. Check the address and try again.</p>}
              </form>
            )}
          </div>
        </section>
      </main>

      <footer className="max-w-[1200px] mx-auto px-6 pb-12 pt-4 flex flex-wrap items-center justify-between gap-4 text-sm text-[#4A5060]">
        <span className="flex items-center gap-2.5"><Logo size={28} alt="" />© 2026 BillTap · C&amp;H Consulting Services, LLC</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-[18px] gap-y-1.5">
          <Link to="/about" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">About</Link>
          <Link to="/blog" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Blog</Link>
          <Link to="/changelog" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Changelog</Link>
          <Link to="/restaurants" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">For restaurants</Link>
          <a href="mailto:hello@billtap.app" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">hello@billtap.app</a>
          <Link to="/privacy" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Privacy</Link>
          <Link to="/privacy#privacy-choices" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Your Privacy Choices</Link>
          <Link to="/terms" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Terms</Link>
          <Link to="/security" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Security</Link>
        </nav>
      </footer>
    </div>
  );
}
