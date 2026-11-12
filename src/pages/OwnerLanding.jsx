import { useEffect } from "react";
import { Link } from "react-router";
import { ArrowRight, ScanLine, Mail, HeartHandshake, Check, Coffee, LineChart, Phone, Split, Users, Store } from "lucide-react";
import Seo from "@/components/Seo";
import { SiteNav, SiteFooter } from "@/components/MarketingChrome";

/*
 * The front door at /. Owners first, because the restaurant plan is the
 * business; diners have their own page at /split-bills and a link to it in the
 * nav.
 *
 * Every claim here has to be true of the product today:
 *   - Alerts go out by email, and by text to the alert phone number when the
 *     restaurant has added one (worker/routes/rating-alert.js, sendSms).
 *   - Guests pay the restaurant through its own POS. BillTap only works out the
 *     shares; diners pay each other back with Venmo, Cash App or Zelle.
 *   - The sample alert mirrors worker/routes/rating-alert.js: subject line,
 *     stars, table and server, the check, the issue, the comment, the guest's
 *     email and the "I'm handling it" button. There is no way to message a
 *     guest from BillTap, so the card does not offer one.
 *   - The restaurant trial is 30 days (TRIAL_DAYS in worker/routes/functions.js,
 *     and what /restaurants says). Diner Pro's 14 days is a different trial.
 */

const TRIAL_DAYS = 30;

// The demo offer the flyer leads with. /restaurants reads ?intent=demo and
// opens its form on the demo, so this is one hop to a two-field form.
const DEMO_HREF = "/restaurants?intent=demo#signup";
const DEMO_LABEL = "See it with your name on it";
const PHONE_DISPLAY = "(702) 844-0938";
const PHONE_HREF = "tel:+17028440938";
const EMAIL = "hello@billtap.app";

const LOOP = [
  {
    icon: ScanLine,
    word: "Scan",
    title: "Guests scan the table tent",
    desc: "You take payment through your POS exactly as you do now. On their own phones, guests split the check and pay each other back by Venmo, Cash App or Zelle. Free for them, with no app and no account. Then they rate the visit.",
  },
  {
    icon: Mail,
    word: "Hear",
    title: "A low rating alerts your manager",
    desc: "At or below the threshold you set, an email (and a text, if you add a phone number) names the table, the server, the check and what went wrong, while the guest is usually still in the room.",
  },
  {
    icon: HeartHandshake,
    word: "Recover",
    title: "Fix it before they leave",
    desc: "Your manager walks over, marks it handled, and the outcome lands in your monthly recovery report. Every guest still gets the same one-tap path to Google. No review gating.",
  },
];

// The positioning: three connected capabilities.
const PILLARS = [
  { icon: Split, word: "Simplify", desc: "Make splitting the check easier. Guests photograph the receipt, claim what they ordered and pay each other back, with no change to your POS." },
  { icon: HeartHandshake, word: "Recover", desc: "Find out which guests are unhappy and give your manager a chance to make it right before they leave." },
  { icon: LineChart, word: "Understand", desc: "Use guest feedback and, with Financial Intelligence, your own numbers to find the problems that keep coming back." },
];

// The two sides of the same table. Prices match /split-bills and PLANS below.
const SIDES = [
  {
    icon: Users,
    who: "For diners",
    price: "Free",
    items: ["Receipt scanning", "Split by item, evenly or custom", "Share the bill with a QR code", "Pay each other back by Venmo, Cash App or Zelle", "Rate the restaurant"],
    note: "Optional Pro for heavy splitters: $3.99/month.",
  },
  {
    icon: Store,
    who: "For restaurants",
    price: "From $149/mo",
    items: ["Guest recovery alerts by email and text", "Google review link for every guest", "Recovery tracking", "Opt-in guest email list", "Monthly report"],
    note: "Optional Financial Intelligence. 30-day free trial, no contract.",
  },
];

const BUILT = [
  { title: "Receipt scanning", desc: "Photograph the check and every line item is read off it, with a second model checking the math." },
  { title: "Printable QR table tents", desc: "A print-ready tent per restaurant. Tape it down and you are live." },
  { title: "Three ways to split", desc: "By item, evenly, or custom amounts, on the guest's own phone." },
  { title: "Rating capture after payment", desc: "One question when the guest says they have paid, with a comment box for low scores." },
  { title: "Manager alerts by email and text", desc: "Table, server, check and comment in the alert, by email and to an optional phone number, with a cap so one bad night cannot flood an inbox." },
  { title: "Google review handoff", desc: "Every guest, happy or not, gets the same one-tap link to your Google listing." },
  { title: "Opt-in guest email list", desc: "Leaving an email is optional. Only diners who choose to type one join your list, attached to the visit they rated." },
  { title: "Owner dashboard and monthly report", desc: "Ratings, alerts and recoveries in one place, and a recap emailed on the first of the month." },
  { title: "Rating without a check", desc: "Counter service gets a rate-only code: one scan, five stars, no receipt to split." },
  { title: "Financial Intelligence", desc: "Upload a P&L, payroll or bank file. Confirm the figures and see prime cost, labor and margin each month." },
];

// Same plans and prices as /restaurants (PLANS in src/pages/Restaurants.jsx).
const PLANS = [
  { name: "Guest Recovery", price: 149, desc: "Real-time unhappy-guest alerts, Google reviews from every guest, the opt-in guest list and the monthly report." },
  { name: "Financial Intelligence", price: 249, desc: "Upload your P&L, payroll or bank file. Confirm the figures; get prime cost, labor and margin every month." },
  { name: "Full platform", price: 349, desc: "Guest Recovery and Financial Intelligence on one dashboard, with your money and your guest ratings side by side each month.", best: true },
];

// Answers match the /restaurants FAQ, shortened. Keep the two in step.
const FAQS = [
  { q: "Do I need to change my POS?", a: "No. BillTap runs alongside Toast, Clover, Square or anything else. No integration, no new hardware, no change to how orders are rung in." },
  { q: "What does my staff have to do differently?", a: "Your servers do nothing differently: no POS change, no new steps at the table. Put the table tents out. The one new job is your manager's: when a low-rating alert comes in, walk over, try to make it right, and mark how it went." },
  { q: "Who gets the alerts, and how?", a: "The alert email and, if you add one, the alert phone number on your account, usually the manager on duty. A low rating sends an email and a text with the table, server, check and what went wrong, capped so one bad night cannot flood an inbox." },
  { q: "Is this review gating?", a: "No. Every guest gets the same one-tap link to your Google listing, whatever they rated. A low rating adds an alert to you; it never hides the review button." },
  { q: "What does a guest see?", a: "Scan the code, split and pay their share on their own phone, then one question: how was it? No app, no account, and it costs the guest nothing. At a counter there is nothing to split, so it is just the rating." },
  { q: "Does BillTap handle any of the money?", a: "None of it. Guests pay you through your POS exactly as they do now. If one guest covers the check, BillTap works out everyone's share and the others pay that guest back with Venmo, Cash App or Zelle. Nothing moves through BillTap, so there is no merchant account and nothing extra to reconcile." },
  { q: "What does it cost, and can I cancel?", a: `A ${TRIAL_DAYS}-day free trial with no card up front, then $149, $249 or $349 a month. No contract, no cancellation fee.` },
];

// Only what the hero's fine print does not already say (trial, card, price).
const TRUST = [
  "No POS integration",
  "No app for guests",
  "No review gating",
  "Alerts by email and text",
  "Cancel anytime",
];

/** Phone and email, so "the founder answers the phone" comes with a number. */
function ContactLine({ className = "" }) {
  return (
    <p className={`text-sm text-muted-foreground ${className}`}>
      <a href={PHONE_HREF} className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-primary">
        <Phone className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
        Call the founder: {PHONE_DISPLAY}
      </a>
      {" · "}
      <a href={`mailto:${EMAIL}`} className="text-muted-foreground underline underline-offset-4 hover:text-primary">{EMAIL}</a>
    </p>
  );
}

// Built from the FAQS the page renders, so the markup cannot drift from them.
const FAQ_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: { "@type": "Answer", text: a },
  })),
};

function AlertCard() {
  return (
    <figure
      aria-label="Sample BillTap alert email"
      className="relative w-full max-w-md mx-auto rounded-2xl border border-border/70 bg-card shadow-lg overflow-hidden text-left"
    >
      <div className="flex items-center gap-2 px-5 py-3 border-b border-border/60 bg-muted/30">
        <Mail className="w-4 h-4 text-primary" aria-hidden="true" />
        <span className="mono text-xs text-muted-foreground truncate">⚠︎ 2-star rating at Marlow &amp; Vine</span>
        <span className="mono text-xs text-muted-foreground ml-auto shrink-0">8:47 PM</span>
      </div>
      <div className="p-5 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-500">Unhappy guest — still on site</p>
        <p className="text-2xl tracking-wide text-amber-400" aria-label="2 of 5 stars">
          ★★☆☆☆ <span className="text-sm text-muted-foreground align-middle">2 of 5</span>
        </p>
        <p className="font-display text-xl font-semibold text-foreground">
          Table 12 <span className="text-sm font-normal text-muted-foreground">· server Dana</span>
        </p>
        <p className="mono text-sm text-muted-foreground">total $86.40 · 3 guests · check #2291</p>
        <p className="text-sm text-foreground"><strong>Issue:</strong> Slow service</p>
        <blockquote className="border-l-2 border-primary/60 pl-3 text-sm italic text-foreground/90">
          “Mains took too long.”
        </blockquote>
        <p className="text-xs text-muted-foreground">Guest: j.rivera@… — reaching out now is usually what saves it.</p>
        <div className="pt-1">
          <span className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
            I'm handling it
          </span>
        </div>
      </div>
      <figcaption className="sr-only">An example of the email a manager receives when a guest leaves a low rating.</figcaption>
    </figure>
  );
}

/*
 * Kept outside the email card on purpose: the alert does not write a reply for
 * the manager, and BillTap cannot message the guest. This is our advice for
 * the conversation at the table, and is labelled as such.
 */
function SuggestedReply() {
  return (
    <div className="w-full max-w-md mx-auto mt-4 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4 text-left">
      <p className="mono text-[11px] uppercase tracking-[0.16em] text-primary">Suggested reply, said in person</p>
      <p className="text-sm text-foreground/90 mt-2">
        “I saw the mains took too long tonight. That's on us. Dessert's on the house, and I'd love another shot at getting it right.”
      </p>
    </div>
  );
}

const ALERTS = [
  { table: "Table 12", stars: 2, note: "Mains took too long", status: "Being handled", tone: "text-amber-400" },
  { table: "Table 4", stars: 3, note: "Food quality or temperature", status: "Recovered", tone: "text-primary" },
  { table: "Patio 2", stars: 1, note: "Order wrong or missing", status: "Guest had left", tone: "text-muted-foreground" },
];

/** A mock of the dashboard's alert list, the "Hear" step at a glance. */
function AlertsPanel() {
  return (
    <div className="rounded-2xl border border-border/70 bg-card overflow-hidden" aria-label="Sample alerts list">
      <div className="flex items-center justify-between px-5 py-3 border-b border-border/60">
        <span className="font-display font-semibold text-foreground">Tonight's alerts</span>
        <span className="mono text-xs text-muted-foreground">sample</span>
      </div>
      <ul className="divide-y divide-border/60">
        {ALERTS.map(a => (
          <li key={a.table} className="flex items-center gap-4 px-5 py-3.5">
            <span className="mono text-sm text-amber-400 w-16 shrink-0">{"★".repeat(a.stars)}{"☆".repeat(5 - a.stars)}</span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{a.table}</p>
              <p className="text-xs text-muted-foreground truncate">{a.note}</p>
            </div>
            <span className={`mono text-xs ml-auto shrink-0 ${a.tone}`}>{a.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The "Recover" step: what the manager does after tapping "I'm handling it". */
function ManagerActionCard() {
  return (
    <div className="rounded-2xl border border-border/70 bg-card p-5" aria-label="Sample manager action">
      <p className="mono text-xs text-muted-foreground">Table 12 · 2 of 5 · 8:47 PM</p>
      <p className="font-display text-lg font-semibold text-foreground mt-2">How did it go?</p>
      <div className="grid grid-cols-3 gap-2 mt-4">
        {["Recovered", "Partly recovered", "Follow-up needed"].map((o, i) => (
          <span key={o} className={`text-center text-xs font-semibold rounded-lg px-2 py-2 border ${i === 0 ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}>{o}</span>
        ))}
      </div>
      <p className="text-xs text-muted-foreground mt-4">Every outcome goes into your monthly recovery report.</p>
    </div>
  );
}

export default function OwnerLanding() {
  // Same reveal-on-scroll as /split-bills, so the two pages move alike.
  useEffect(() => {
    const targets = Array.from(document.querySelectorAll("[data-reveal]"));
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      targets.forEach(t => t.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      }
    }, { rootMargin: "0px 0px -10% 0px" });
    targets.forEach(t => io.observe(t));
    return () => io.disconnect();
  }, []);

  const navLinks = [
    { label: "How it works", href: "#loop" },
    { label: "What's built", href: "#built" },
    { label: "Pricing", href: "#pricing" },
    { label: "FAQ", href: "#faq" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Seo
        path="/"
        title="BillTap — Hear the Bad Night Before the Internet Does"
        description={`Guests rate the visit from a QR on the table. A low score emails and texts your manager the table and what went wrong while there is time to fix it. ${TRIAL_DAYS}-day free trial.`}
        schema={FAQ_SCHEMA}
      />

      <SiteNav audience="owner" links={navLinks} />

      {/* ── HERO ── */}
      <section className="relative min-h-dvh flex items-center pt-24 pb-16 overflow-hidden bg-aurora">
        <div aria-hidden="true" className="absolute inset-0 bg-grid opacity-40 mask-[radial-gradient(70%_60%_at_50%_40%,#000,transparent)]" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-12 items-center w-full">
          <div>
            <h1 className="animate-rise font-display font-bold tracking-[-0.04em] text-[clamp(2.5rem,7vw,4.5rem)] leading-[0.98]">
              Hear the bad night <span className="text-primary">before the internet does.</span>
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground mt-6 max-w-xl">
              Guests split the check from a QR on the table and rate the visit. A low score emails and texts your manager the table, the server and what went wrong, while there is still time to fix it.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 mt-9">
              <Link to="/restaurants" className="press sheen inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground font-semibold rounded-xl px-7 py-3.5 shadow-glow transition hover:brightness-110">
                Start free <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to={DEMO_HREF} className="press inline-flex items-center justify-center gap-2 border border-border rounded-xl px-7 py-3.5 font-semibold text-foreground transition hover:bg-accent">
                {DEMO_LABEL}
              </Link>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              {TRIAL_DAYS}-day free trial · No credit card · Plans from $149/month ·{" "}
              <a href="#loop" className="text-primary underline underline-offset-4">See how it works</a>
            </p>
            <ContactLine className="mt-3" />
          </div>
          <div>
            <AlertCard />
            <SuggestedReply />
          </div>
        </div>
      </section>

      {/* ── THE PLATFORM ──
          Positioning: one platform, two customers. Every claim is true today:
          the diner side is free (Pro is optional, $3.99/mo, see /split-bills),
          and the rating step only appears at restaurants that use BillTap
          (Claim.jsx shows RatingCapture only when the session has a
          restaurant_id), so the copy says "at restaurants that use BillTap". */}
      <section id="platform" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <p className="mono text-xs uppercase tracking-[0.16em] text-primary">One platform · two customers</p>
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight mt-3">
              The restaurant guest experience platform.
            </h2>
            <p className="text-lg text-muted-foreground mt-4">
              From splitting the check to recovering an unhappy guest, BillTap helps you improve the experience before, during and after the meal.
            </p>
          </div>
          <ol className="grid md:grid-cols-3 gap-6 reveal" data-reveal>
            {PILLARS.map((p, i) => (
              <li key={p.word} className="rounded-2xl bg-card border border-border/70 p-6">
                <div className="flex items-center gap-3 mb-4">
                  <span className="mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                  <p.icon className="w-5 h-5 text-primary" aria-hidden="true" />
                  <span className="font-display text-lg font-bold text-primary">{p.word}</span>
                </div>
                <p className="text-muted-foreground leading-relaxed">{p.desc}</p>
              </li>
            ))}
          </ol>
          <div className="grid md:grid-cols-2 gap-6 mt-6 reveal" data-reveal>
            {SIDES.map(side => (
              <div key={side.who} className="rounded-2xl bg-card border border-border/70 p-6 flex flex-col">
                <div className="flex items-center gap-3">
                  <side.icon className="w-5 h-5 text-primary" aria-hidden="true" />
                  <span className="font-display text-lg font-semibold text-foreground">{side.who}</span>
                  <span className="mono text-sm text-primary ml-auto">{side.price}</span>
                </div>
                <ul className="mt-4 space-y-2 flex-1">
                  {side.items.map(t => (
                    <li key={t} className="flex gap-2.5 text-sm text-foreground/90">
                      <Check className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />{t}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground mt-4">{side.note}</p>
              </div>
            ))}
          </div>
          <p className="text-muted-foreground mt-8 max-w-3xl">
            <span className="text-foreground font-semibold">How the two connect:</span>{" "}
            at a restaurant that uses BillTap, guests scan the table tent to split the check, then get one question about the visit. You get the rating, and an alert if it went badly, while there is still time to make it right.
          </p>
        </div>
      </section>

      {/* ── THE LOOP ── */}
      <section id="loop" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight">
              Scan <span className="text-muted-foreground">→</span> Hear <span className="text-muted-foreground">→</span> Recover
            </h2>
            <p className="text-lg text-muted-foreground mt-4">
              <span className="text-foreground font-semibold">The meal is over. The table isn't.</span>{" "}
              Splitting the check is the moment every guest has their phone out, so it is the moment BillTap asks how it went.
            </p>
          </div>
          <ol className="grid md:grid-cols-3 gap-6 reveal" data-reveal>
            {LOOP.map((step, i) => (
              <li key={step.word} className="rounded-2xl bg-card border border-border/70 p-6">
                <div className="flex items-center gap-3 mb-4">
                  <span className="mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                  <step.icon className="w-5 h-5 text-primary" aria-hidden="true" />
                  <span className="font-display text-lg font-bold text-primary">{step.word}</span>
                </div>
                <h3 className="font-display text-xl font-semibold text-foreground">{step.title}</h3>
                <p className="text-muted-foreground mt-2 leading-relaxed">{step.desc}</p>
              </li>
            ))}
          </ol>
          <div className="grid md:grid-cols-2 gap-6 mt-6 reveal" data-reveal>
            <AlertsPanel />
            <ManagerActionCard />
          </div>
        </div>
      </section>

      {/* ── COUNTER SERVICE ── */}
      <section id="counter" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <Coffee className="w-6 h-6 text-primary mb-4" aria-hidden="true" />
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight">No check? Guests still rate.</h2>
            <p className="text-lg text-muted-foreground mt-4">
              Coffee, fast casual, bakeries, food trucks. Your guests pay before they eat, so there is nothing to split. They get a rate-only code instead: one scan, five stars, done.
            </p>
          </div>
          <ul className="space-y-3 reveal" data-reveal>
            {[
              "Put the code where the meal ends: the order card, the cup, the bag, a sticker by the bins.",
              "Not at the register. Nobody has eaten yet.",
              "With no server checking back, the alert is often the only way you hear an unhappy guest before they go.",
            ].map(t => (
              <li key={t} className="flex gap-3 rounded-xl bg-card border border-border/70 p-4">
                <Check className="w-4 h-4 text-primary mt-1 shrink-0" aria-hidden="true" />
                <span className="text-foreground/90">{t}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── FINANCIAL INTELLIGENCE ── */}
      <section id="finance" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <LineChart className="w-6 h-6 text-primary mb-4" aria-hidden="true" />
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight">Your money, next to your ratings.</h2>
            <p className="text-lg text-muted-foreground mt-4">
              Upload a month's P&amp;L, payroll report or bank export as PDF, CSV or Excel. BillTap reads it into a draft, you confirm the figures, and the dashboard shows prime cost, labor and margin month over month beside your guest ratings.
            </p>
            <p className="text-sm text-muted-foreground mt-4">The AI reads the documents and writes the summary. It never does the arithmetic. Originals delete after 90 days; the figures you confirmed stay.</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-card p-6 reveal" data-reveal aria-label="Sample monthly figures">
            <p className="mono text-xs text-muted-foreground mb-4">sample month</p>
            {[["Prime cost", "61%"], ["Labor", "29%"], ["Margin", "8%"], ["Avg. guest rating", "4.6"]].map(([k, v]) => (
              <div key={k} className="flex justify-between py-2.5 border-b border-border/60 last:border-0">
                <span className="text-muted-foreground">{k}</span>
                <span className="mono font-semibold text-foreground">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── BUILT AND RUNNING TODAY ── */}
      <section id="built" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14">
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight">Built and running today</h2>
            <p className="text-lg text-muted-foreground mt-4">Not a roadmap. Everything below works now.</p>
          </div>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 reveal" data-reveal>
            {BUILT.map(item => (
              <li key={item.title} className="rounded-2xl bg-card border border-border/70 p-5">
                <Check className="w-4 h-4 text-primary mb-3" aria-hidden="true" />
                <h3 className="font-display font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">{item.desc}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── PROOF ──
          No customer is named here because none has agreed to be. See the
          comment above #proof in src/pages/Restaurants.jsx for why a real
          prospect was taken off that page. Facts only. */}
      <section id="proof" className="relative py-16 md:py-20 border-t border-border/60">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="font-display text-2xl md:text-3xl font-semibold text-foreground">No customer logos yet. You'd be the first.</p>
          <p className="text-muted-foreground mt-4 max-w-xl mx-auto">
            BillTap is built and running today, and this page is not going to pretend it is in a hundred dining rooms. Being first means the founder answers the phone.
          </p>
          <ContactLine className="mt-4" />
          <div className="grid sm:grid-cols-3 gap-6 mt-10">
            {[["$149", "flat monthly, no contract"], [`${TRIAL_DAYS} days`, "free trial, no card up front"], ["Founder-led", "you deal with the person who built it"]].map(([n, l]) => (
              <div key={l}>
                <div className="font-display text-3xl font-bold text-primary">{n}</div>
                <div className="text-sm text-muted-foreground mt-1">{l}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── PRICING ── */}
      <section id="pricing" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <h2 className="font-display text-3xl md:text-5xl font-bold tracking-tight">Three plans. One flat price each.</h2>
            <p className="text-lg text-muted-foreground mt-4">{TRIAL_DAYS}-day free trial on every plan. No contract, cancel anytime.</p>
          </div>
          <div className="grid md:grid-cols-3 gap-5 reveal" data-reveal>
            {PLANS.map(p => (
              <div key={p.name} className={`rounded-2xl bg-card p-6 flex flex-col border ${p.best ? "border-primary/60 shadow-glow" : "border-border/70"}`}>
                {p.best && <span className="mono text-[11px] uppercase tracking-[0.16em] text-primary mb-2">Best value</span>}
                <h3 className="font-display text-xl font-semibold text-foreground">{p.name}</h3>
                <p className="mt-3"><span className="font-display text-4xl font-bold text-foreground">${p.price}</span><span className="text-muted-foreground">/month</span></p>
                <p className="text-sm text-muted-foreground mt-3 leading-relaxed flex-1">{p.desc}</p>
                <Link to="/restaurants" className="press mt-6 inline-flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-accent">
                  Start free <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground mt-8">
            Not ready for a trial?{" "}
            <Link to="/guest-recovery-audit" className="text-primary underline underline-offset-4">Take the 5-minute guest recovery audit</Link>{" "}
            and find where unhappy guests slip out unheard.
          </p>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section id="faq" className="relative py-20 md:py-28 border-t border-border/60">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-3xl md:text-4xl font-bold tracking-tight mb-10">Owner questions</h2>
          <div className="divide-y divide-border/60">
            {FAQS.map((f, i) => (
              <details key={f.q} className="group py-5" {...(i === 0 ? { open: true } : {})}>
                <summary className="flex items-center justify-between gap-4 cursor-pointer list-none">
                  <h3 className="font-display text-base md:text-lg font-semibold text-foreground">{f.q}</h3>
                  <span aria-hidden="true" className="shrink-0 w-6 h-6 grid place-items-center rounded-full border border-border text-muted-foreground transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="text-sm md:text-[15px] leading-relaxed text-muted-foreground mt-3 pr-10">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── CLOSING ── */}
      <section className="relative py-24 md:py-32 border-t border-border/60 overflow-hidden bg-aurora">
        <div className="relative max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="font-display text-4xl md:text-6xl font-bold tracking-[-0.03em] leading-[1.02]">
            The next bad night is coming.<br /><span className="text-primary">Hear it first.</span>
          </h2>
          <ul className="flex flex-wrap justify-center gap-2 mt-8" aria-label="What you get">
            {TRUST.map(t => (
              <li key={t} className="mono text-xs rounded-full border border-border/70 bg-card/60 px-3 py-1.5 text-muted-foreground">{t}</li>
            ))}
          </ul>
          <Link to="/restaurants" className="press sheen inline-flex items-center justify-center gap-2 mt-10 bg-primary text-primary-foreground font-semibold text-lg rounded-xl px-9 py-4 shadow-glow transition hover:brightness-110">
            Start free <ArrowRight className="w-5 h-5" />
          </Link>
          <p className="mt-5 text-sm text-muted-foreground">
            Rather look first? <Link to={DEMO_HREF} className="text-primary underline underline-offset-4">{DEMO_LABEL}</Link>
            {" · "}<Link to="/guest-recovery-audit" className="text-primary underline underline-offset-4">Take the 5-minute audit</Link>
          </p>
          <ContactLine className="mt-3" />
          <p className="mt-5 text-sm text-muted-foreground">
            Here to split a bill? It is free for diners. <Link to="/split-bills" className="text-primary underline underline-offset-4">See how splitting works</Link>.
          </p>
        </div>
      </section>

      <SiteFooter audience="owner" />
    </div>
  );
}
