import { useEffect } from "react";
import { Link } from "react-router";
import { ArrowRight, ScanLine, Mail, HeartHandshake, Check } from "lucide-react";
import Seo from "@/components/Seo";
import { SiteNav, SiteFooter } from "@/components/MarketingChrome";

/*
 * The front door at /. Owners first, because the restaurant plan is the
 * business; diners have their own page at /split-bills and a link to it in the
 * nav.
 *
 * Every claim here has to be true of the product today:
 *   - Alerts go out by email. Nothing on this page says text or SMS.
 *   - The sample alert mirrors worker/routes/rating-alert.js: subject line,
 *     stars, table and server, the check, the issue, the comment, the guest's
 *     email and the "I'm handling it" button. There is no way to message a
 *     guest from BillTap, so the card does not offer one.
 *   - The restaurant trial is 30 days (TRIAL_DAYS in worker/routes/functions.js,
 *     and what /restaurants says). Diner Pro's 14 days is a different trial.
 */

const TRIAL_DAYS = 30;

const LOOP = [
  {
    icon: ScanLine,
    word: "Scan",
    title: "Guests scan the table tent",
    desc: "They split the check and pay from their own phones. No app, no account, no change to your POS. Then they rate the visit.",
  },
  {
    icon: Mail,
    word: "Hear",
    title: "A low rating emails your manager",
    desc: "At or below the threshold you set, the email names the table, the server, the check and what went wrong, while the guest is usually still in the room.",
  },
  {
    icon: HeartHandshake,
    word: "Recover",
    title: "Fix it before they leave",
    desc: "Your manager walks over, marks it handled, and the outcome lands in your monthly recovery report. Every guest still gets the same one-tap path to Google. No review gating.",
  },
];

const BUILT = [
  { title: "Receipt scanning", desc: "Photograph the check and every line item is read off it, with a second model checking the math." },
  { title: "Printable QR table tents", desc: "A print-ready tent per restaurant. Tape it down and you are live." },
  { title: "Three ways to split", desc: "By item, evenly, or custom amounts, on the guest's own phone." },
  { title: "Rating capture after payment", desc: "One question when the guest says they have paid, with a comment box for low scores." },
  { title: "Manager email alerts", desc: "Table, server, check and comment in the subject and body, with a cap so one bad night cannot flood an inbox." },
  { title: "Google review handoff", desc: "Every guest, happy or not, gets the same one-tap link to your Google listing." },
  { title: "Guest email list", desc: "Diners who leave an email land in your list, attached to the visit they rated." },
  { title: "Owner dashboard and monthly report", desc: "Ratings, alerts and recoveries in one place, and a recap emailed on the first of the month." },
];

const TRUST = [
  "Built in Las Vegas",
  "Founder-led",
  "No POS integration",
  `${TRIAL_DAYS}-day free trial`,
  "No credit card to start",
  "No app for guests",
  "No review gating",
  "Alerts by email",
  "Cancel anytime",
];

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
    { label: "Split a bill", href: "/split-bills" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Seo
        path="/"
        title="BillTap — Hear the Bad Night Before the Internet Does"
        description={`Real-time guest recovery for restaurants. Guests split and pay at the table, rate the visit, and a low rating emails your manager with the table and what went wrong while the guest is still there. ${TRIAL_DAYS}-day free trial.`}
      />

      <SiteNav audience="owner" links={navLinks} />

      {/* ── HERO ── */}
      <section className="relative min-h-[100dvh] flex items-center pt-24 pb-16 overflow-hidden bg-aurora">
        <div aria-hidden="true" className="absolute inset-0 bg-grid opacity-40 [mask-image:radial-gradient(70%_60%_at_50%_40%,#000,transparent)]" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-12 items-center w-full">
          <div>
            <h1 className="animate-rise font-display font-bold tracking-[-0.04em] text-[clamp(2.5rem,7vw,4.5rem)] leading-[0.98]">
              Hear the bad night <span className="text-primary">before the internet does.</span>
            </h1>
            <p className="text-lg md:text-xl text-muted-foreground mt-6 max-w-xl">
              Guests split the check from a QR on the table and rate the visit. A low score emails your manager the table, the server and what went wrong, while there is still time to fix it.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 mt-9">
              <Link to="/restaurants" className="press sheen inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground font-semibold rounded-xl px-7 py-3.5 shadow-glow transition hover:brightness-110">
                Start free <ArrowRight className="w-4 h-4" />
              </Link>
              <a href="#loop" className="press inline-flex items-center justify-center gap-2 border border-border rounded-xl px-7 py-3.5 font-semibold text-foreground transition hover:bg-accent">
                See how it works
              </a>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">{TRIAL_DAYS}-day free trial · No credit card · Plans from $149/month</p>
          </div>
          <div>
            <AlertCard />
            <SuggestedReply />
          </div>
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
            Here to split a bill? <Link to="/split-bills" className="text-primary hover:underline">Scan a receipt instead</Link>.
          </p>
        </div>
      </section>

      <SiteFooter audience="owner" />
    </div>
  );
}
