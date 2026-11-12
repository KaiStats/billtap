import { useState, useRef, useEffect } from "react";
import { Link } from "react-router";
import { motion, useScroll, useTransform, useReducedMotion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowRight, Check, X, Star, Bell, Mail, BarChart3, Smartphone,
  Zap, ThumbsUp, Cpu, Clock, Phone, Loader2, ExternalLink, ChevronDown,
} from "lucide-react";
import Seo from "@/components/Seo";
import { isSnapshotBoot } from "@/lib/lazyPage";
import { art, artSrcSet, artSizes } from "@/lib/restaurant-assets";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GOLD = "#f0b429";
const INK = "#0b0b0d";

const PILLARS = [
  {
    icon: Bell,
    tone: "#e5484d",
    img: "pillar-alert",
    alt: "A restaurant owner on the dining room floor checking an alert on her phone mid-service.",
    // Was "Stop 1-star reviews before they happen", which described a product
    // that withheld the Google link from unhappy guests. It no longer does, and
    // the honest version of this line is the better one anyway: an operator can
    // print it, say it out loud, and put it in a marketplace application.
    kicker: "While they're still there",
    title: "Recover the guest before they walk out",
    desc: "A guest recovery alert the moment someone rates you low — with the table and what went wrong — while a manager can still walk over and fix it in person.",
  },
  {
    icon: Star,
    tone: GOLD,
    img: "pillar-reviews",
    alt: "A guest's hand tapping a star rating on their phone over a table set with dessert and wine.",
    kicker: "Genuine, never gated",
    title: "More genuine Google reviews",
    desc: "Every guest gets a one-tap route to your listing the moment they finish — happy or not. No staff asking.",
  },
  {
    icon: Mail,
    tone: "#30a46c",
    img: "pillar-list",
    alt: "A long communal table full of guests dining together by candlelight.",
    kicker: "Every service",
    title: "Build a customer list every night",
    desc: "An optional email field at checkout. Only guests who choose to type their email join your list — for promos, events, and bringing them back.",
  },
  {
    icon: BarChart3,
    tone: "#3b82f6",
    img: "pillar-report",
    alt: "An owner sitting alone at the bar after close, reviewing the night on his phone.",
    kicker: "Once a month",
    title: "Know exactly how you're performing",
    desc: "Monthly email report: average rating, new contacts, reviews captured. No dashboards, no homework.",
  },
];

/**
 * The six one-line facts, as type on the ink rather than six more photographs.
 *
 * These used to be six image cells, each loading its own frame of hospitality
 * photography behind a 93%-opaque scrim — six network requests and six decodes
 * to deliver, in the end, six short strings that were already legible without
 * them. The images were carrying no information the sentence did not: the
 * frame behind "Works with your POS" was a card terminal on a bar.
 *
 * On the phone in a restaurant this page is read on, that is the difference
 * between the facts arriving with the scroll and arriving after it. The strip
 * images are still in the manifest and still self-hosted; they are simply not
 * worth their weight here.
 */
const BULLETS = [
  { icon: Smartphone, title: "No app to download", desc: "Just scan and go." },
  // "about", because the step below already says about and a bare "in 30
  // seconds" reads as a measurement rather than a description. Nothing has
  // timed a real table yet.
  { icon: Zap, title: "Split & pay in about 30 seconds", desc: "Fast, simple, frictionless." },
  { icon: ThumbsUp, title: "Rate you on Google instantly", desc: "Good experiences get shared." },
  { icon: Mail, title: "You get the data & reviews", desc: "More customers. More revenue." },
  { icon: Cpu, title: "Works with your POS", desc: "No new hardware. No disruption." },
  { icon: Clock, title: "Setup in under 10 minutes", desc: "We do the heavy lifting." },
];

const PERFECT_FOR = [
  "Steakhouses", "Mexican Restaurants", "Sushi", "BBQ",
  "Breweries", "Sports Bars", "Family Restaurants",
  "Coffee Shops", "Fast Casual", "Bakeries & Delis",
];

const WITHOUT = ["Tables stuck waiting on the check", "Missed reviews", "Lost customer emails", "Surprise 1-star reviews", "No guest insights", "Harder to grow"];
const WITH = ["Faster check-out, faster turns", "More Google reviews", "Build your customer list", "Instant bad-experience alerts", "Know your numbers", "More repeat customers"];

/**
 * The rows of the sample monthly report, in the order and wording
 * worker/routes/monthly-report.js sends them. Pairs rather than `{ n, l }`
 * stat objects: these are an illustration of an email, not claims about
 * BillTap's performance, and the no-invented-metrics guard in
 * src/csp.test.mjs is aimed at the stat blocks.
 */
const REPORT_SAMPLE = [
  ["Average rating", "4.6 / 5"],
  ["Ratings collected", "212"],
  ["Sent to Google", "64"],
  ["Low ratings you heard first", "3"],
  ["Recovered before they left", "2"],
  ["Recovery rate", "67%"],
  ["Top problem: Slow service", "2"],
  ["Most affected: Friday dinner", "2 low ratings"],
  ["New guest emails", "88"],
  ["Total list size", "540"],
];

/**
 * The questions owners actually ask — written once, rendered twice.
 *
 * ── Why this is a constant now ──────────────────────────────────────────────
 *
 * These six existed in two places: the FAQPage schema in the Seo block, and
 * the visible list at the bottom of the page. Two copies of the same six
 * answers, phrased slightly differently in each — the schema said "the only
 * new step is putting a table tent out", the page said "and we send you
 * those" — and nothing anywhere held them together.
 *
 * That is worse than untidy. Google's structured-data guidance is explicit
 * that FAQPage markup must match the content visible on the page, and a
 * mismatch is the kind of thing that costs a rich result rather than
 * announcing itself. Editing one copy and not the other is the obvious way
 * for that to happen, and with two copies it was one careless edit away at
 * all times.
 *
 * So the visible answer is now the schema answer, by construction. Where the
 * two wordings differed, the page's own phrasing won — it is the one a human
 * reads, and it was the warmer of the two.
 */
const FAQ = [
  {
    q: "Does BillTap replace my POS?",
    a: "No. BillTap runs alongside whatever you already use — Toast, Clover, Square, anything. There's no integration, no new hardware, and no changes to how your kitchen or servers ring in orders.",
  },
  {
    q: "What does my staff have to do differently?",
    a: 'Your servers do nothing differently: no POS change, no new steps at the table. Guests who want to can scan the table tent, split on their own phones, and rate their visit; anyone who would rather pay the usual way still can. The one new job belongs to your manager: when a low-rating alert comes in, walk over, try to make it right, and mark how it went. We send you the table tents.',
  },
  {
    q: "Will guests actually scan a QR code?",
    a: "At a table, the scan is how they split the check, which is something they already want to do. At the counter it's one tap from the receipt or order card, nothing to download. Guests who would rather not scan just pay the usual way.",
  },
  {
    /**
     * The disqualifying question, answered before it disqualifies anything.
     *
     * Every other answer on this page describes a table waiting on a check.
     * An owner reading it from behind a counter concludes in ten seconds that
     * BillTap is not for them and closes the tab — and they are wrong, but
     * nothing here was telling them so.
     */
    q: "We're counter service — guests pay before they get their food. Does this work?",
    a: "Yes, and it's the simpler half of what we do. There's no check to split, so the code doesn't go on a table tent — it goes where the meal ends: the order-number card, the cup, the takeout bag, the receipt footer, a sticker by the bins on the way out. One scan, five stars, done. Put it anywhere except the register: ask at the register and you're asking about food nobody has eaten yet. And the alert matters more in your room than in a dining room — you have no server walking back to ask how everything is, so an unhappy guest usually leaves without a word. This is the thing that tells you right away — usually before they've left.",
  },
  {
    q: "Isn't this just another review tool?",
    a: "No. Review tools ask for reviews after the guest has gone. BillTap is a guest recovery system: it asks every guest as they finish, and when someone has a bad experience it alerts your manager with the table and what went wrong while they're still in the room — so you can recover the guest before it becomes a bad review or a lost regular. The genuine Google reviews are a by-product, and every guest gets the same button whatever they rated.",
  },
  {
    q: "Why would my guests use BillTap at all?",
    a: "Because it solves their problem first. BillTap is a free bill-splitting app for diners: photograph the receipt, everyone claims what they ordered, and friends pay each other back by Venmo, Cash App or Zelle. You pay for the other side of the same moment. At your restaurant, the split ends with one question about the visit, so you hear from guests who would never have flagged down a manager — and get an alert when one of them is unhappy.",
  },
  {
    q: "Does this actually help us turn tables faster?",
    a: "At a table-service restaurant, yes — here's how. The slowest stretch of a table is usually the end: guests wait to flag the server, wait for the check, work out who owes what, wait for cards to be run, and wait again to sign. With BillTap they split on their own phones the moment they're ready, so the check doesn't sit on the table and nobody holds the server up doing math. How many minutes that frees depends on your room, so we won't quote you a number we haven't timed — the calculator on this page runs it on yours. It matters most on a busy night with a wait at the door. Counter service already turns on its own, so there it's all about the reviews.",
  },
  {
    q: "Where do the reviews actually go?",
    a: "Straight to your Google Business Profile — the same place customers already look you up. Every guest gets a one-tap link the moment they finish — not just the happy ones.",
  },
  {
    q: "What happens if a guest leaves a bad rating?",
    a: "Every guest gets the same Google link — nothing is gated or hidden by rating. A low rating instead alerts you right away — by email, and by text if you add an alert phone number — often while the guest is still there, so a manager can walk over and make it right in person.",
  },
  {
    q: "I have more than one location. How does pricing work?",
    a: "Your first location is on the plan you choose. Each additional room or location is $99 a month, and every location gets its own QR codes, alerts and ratings. Call or email and we'll set them up together.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. Start with a 30-day free trial, and once you're on a plan — $149, $249 or $349 a month — you can cancel whenever: click \"Manage billing or cancel\" on your dashboard, or email hello@billtap.app or call (702) 844-0938 and it's done the same day. No contract, no cancellation fee.",
  },
  {
    q: "What is Financial Intelligence?",
    a: "An optional module, $249 a month on its own or $349 with Guest Recovery. Upload a month's P&L, payroll report or bank export (PDF, CSV or Excel) and BillTap's AI reads it into a draft. You check and confirm the figures, and the dashboard shows prime cost, labor and margin month over month, beside your guest ratings. The AI reads documents and writes the summary; it never does the arithmetic.",
  },
  {
    q: "What happens to the financial files I upload?",
    a: "They're stored privately to your account — only you see them. You can delete any file yourself, and the originals are deleted automatically after 90 days. The figures you confirmed stay.",
  },
  {
    q: "Do guests pay you through BillTap?",
    a: "No. Your POS takes payment exactly as it does today, and the money goes straight to you. One guest pays the check the usual way; BillTap works out each person's share, and the others pay that guest back with Venmo, Cash App or Zelle. None of that money touches BillTap or you. That's why it needs no POS integration, no merchant account and takes no cut.",
  },
  {
    q: "Can I text the guests on my list?",
    a: "Not through BillTap. The list is built on email consent: guests type their email into an optional offers field. If texting is ever added, it will have its own separate opt-in, and email consent will never be reused for texts.",
  },
];

/**
 * The table-turn argument, as arithmetic on the owner's own numbers.
 *
 * Nothing here is a BillTap measurement — the guard in src/csp.test.mjs
 * exists because this page once shipped an invented "30 sec" stat. Every
 * input is the operator's, including the minutes saved, which is labelled as
 * their estimate. The math only counts turns while there is a wait at the
 * door: freed minutes at an empty table earn nothing, and the copy says so.
 */
function TurnCalculator() {
  const [v, setV] = useState({ tables: 20, turn: 75, saved: 5, hours: 3, check: 120, nights: 12 });
  const num = (k) => (e) => {
    const n = Number(e.target.value);
    setV((o) => ({ ...o, [k]: Number.isFinite(n) && n >= 0 ? n : 0 }));
  };
  const minutes = v.hours * 60;
  const before = v.turn > 0 ? minutes / v.turn : 0;
  const after = v.turn - v.saved > 0 ? minutes / (v.turn - v.saved) : before;
  const extraTurns = Math.max(0, (after - before) * v.tables);
  const perNight = extraTurns * v.check;
  const perMonth = perNight * v.nights;
  const money = (n) => "$" + Math.round(n).toLocaleString("en-US");

  const fields = [
    ["tables", "Tables"],
    ["turn", "Minutes a table takes now"],
    ["saved", "Minutes saved at check-out (your estimate)"],
    ["hours", "Busy hours with a wait, per night"],
    ["check", "Average check per table ($)"],
    ["nights", "Busy nights a month"],
  ];

  return (
    <div className="rounded-2xl p-6 sm:p-8" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(240,180,41,.25)" }}>
      <div className="grid sm:grid-cols-2 gap-4">
        {fields.map(([k, label]) => (
          <label key={k} className="block text-sm font-light" style={{ color: "rgba(245,245,244,.7)" }}>
            {label}
            <input type="number" inputMode="decimal" min="0" value={v[k]} onChange={num(k)}
              className="mt-1.5 w-full rounded-lg px-3 py-2.5 text-base font-semibold"
              style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", color: "#f5f5f4" }} />
          </label>
        ))}
      </div>
      <div className="mt-6 pt-6 grid grid-cols-3 gap-3 text-center" style={{ borderTop: "1px solid rgba(255,255,255,.1)" }} aria-live="polite">
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: GOLD }}>{extraTurns.toFixed(1)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>extra tables seated a night</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: GOLD }}>{money(perNight)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>a busy night</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: GOLD }}>{money(perMonth)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>a month, vs. $149</p>
        </div>
      </div>
      <p className="mt-5 text-center text-sm font-semibold" style={{ color: "#f5f5f4" }}>
        {perNight > 0
          ? perMonth >= 149
            ? `On these numbers, ${Math.max(1, Math.ceil(149 / perNight))} busy night${Math.ceil(149 / perNight) > 1 ? "s" : ""} a month bring in about $149 in extra sales — about ${Math.floor(perMonth / 149)}× the subscription, in sales.`
            : "On these numbers the turns alone don't cover $149 — the reviews and the alerts have to."
          : "Enter your numbers to see the payback."}
      </p>
      <p className="mt-3 text-xs leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
        A projection from your numbers, not a BillTap result — we haven&apos;t timed your room. Only the hours with guests
        waiting count; a minute freed at an empty table earns nothing. These are sales, not profit: your actual return
        depends on your margins.
      </p>
    </div>
  );
}

/**
 * The guest-recovery argument, as arithmetic on the owner's own numbers.
 *
 * Same rule as TurnCalculator: every input is the operator's. Nothing here
 * says how many regulars BillTap recovers — that is the number the dashboard
 * will show them, and this page has no right to guess it.
 */
function RegularCalculator() {
  const [v, setV] = useState({ check: 45, visits: 2 });
  const num = (k) => (e) => {
    const n = Number(e.target.value);
    setV((o) => ({ ...o, [k]: Number.isFinite(n) && n >= 0 ? n : 0 }));
  };
  const perYear = v.check * v.visits * 12;
  const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const fields = [
    ["check", "Average check per guest ($)"],
    ["visits", "Visits a month from a regular"],
  ];

  return (
    <div className="rounded-2xl p-6 sm:p-8" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(240,180,41,.25)" }}>
      <p className="font-display text-2xl leading-snug">How much is one recovered regular worth to you?</p>
      <div className="mt-5 grid sm:grid-cols-2 gap-4">
        {fields.map(([k, label]) => (
          <label key={k} className="block text-sm font-light" style={{ color: "rgba(245,245,244,.7)" }}>
            {label}
            <input type="number" inputMode="decimal" min="0" value={v[k]} onChange={num(k)}
              className="mt-1.5 w-full rounded-lg px-3 py-2.5 text-base font-semibold"
              style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", color: "#f5f5f4" }} />
          </label>
        ))}
      </div>
      <div className="mt-6 pt-6 grid grid-cols-2 gap-3 text-center" style={{ borderTop: "1px solid rgba(255,255,255,.1)" }} aria-live="polite">
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: GOLD }}>{money(perYear)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>one regular, per year</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: GOLD }}>{money(perYear * 52 / 2)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>first year, saving one a week</p>
        </div>
      </div>
      <p className="mt-5 text-center text-sm font-semibold" style={{ color: "#f5f5f4" }}>
        {perYear > 0
          ? perYear >= 149 * 12
            ? `BillTap costs $1,788 a year. One regular who would have walked spends at least that with you in a year, in sales.`
            : `BillTap costs $1,788 a year — about ${Math.ceil(1788 / perYear)} kept regulars' worth of sales on these numbers.`
          : "Enter your numbers to see what a regular is worth."}
      </p>
      <p className="mt-3 text-xs leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
        A projection from your numbers, not a BillTap result. &ldquo;One a week&rdquo; counts each regular only from the week you keep
        them, so it&apos;s half of 52 full years. These are sales, not profit: your actual return depends on your margins and
        how many guests you keep. We won&apos;t promise how many that is — your dashboard will show you.
      </p>
    </div>
  );
}

const FIRST_30 = [
  ["Days 1–3", "Table tents arrive. You put them on tables. Service doesn't change; one optional line when the check drops helps (see below)."],
  ["Days 4–14", "Ratings start coming in. A low one alerts your manager with the table and what went wrong, often while the guest is still there."],
  ["Days 15–30", "Your dashboard shows your recovery rate, the problems that keep coming up, and the guests who tapped through to Google."],
  ["Day 30", "You keep it because it's working, or you cancel. No contract, no hardware to send back."],
];

const ROLES = {
  gm: {
    label: "For GMs",
    title: "Fix it during service, not after.",
    points: [
      "A real-time alert the moment a guest rates low",
      "The table number and what went wrong, in the guest's words",
      "“I’m handling it” so the team knows it's covered",
      "Mark the outcome, so you can see your saves add up",
    ],
  },
  owner: {
    label: "For owners",
    title: "Protect the rating. Keep the regulars.",
    points: [
      "Hear about a bad experience while you can still fix it",
      "A monthly report: recovery rate, top problems, worst shift",
      "A guest email list, built every service",
      "$149 flat a month — no contract, no new hardware",
      "Add Financial Intelligence: prime cost, labor and margin from your P&L",
    ],
  },
};

function RoleTabs() {
  const [role, setRole] = useState("gm");
  const r = ROLES[role];
  return (
    <div>
      <div role="tablist" aria-label="Who's reading" className="inline-flex p-1 rounded-full" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)" }}>
        {Object.entries(ROLES).map(([k, x]) => (
          <button key={k} type="button" role="tab" aria-selected={role === k} onClick={() => setRole(k)}
            className="px-5 py-2 rounded-full text-sm font-semibold transition-colors"
            style={role === k ? { background: GOLD, color: INK } : { color: "rgba(245,245,244,.7)" }}>
            {x.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="mt-6 p-7 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)" }}>
        <h3 className="font-display text-2xl">{r.title}</h3>
        <ul className="mt-5 grid sm:grid-cols-2 gap-3">
          {r.points.map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
              <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: GOLD }} aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Against the category, never a named competitor: a claim about a specific
 * product's price or features goes stale the day they change it. The named
 * comparison lives in /blog/podium-alternative.
 */
const COMPARE = [
  ["Can catch the problem while the guest is still there", "Rarely — they ask after the visit", "Yes, often"],
  ["Real-time alert with the table number", "No", "Yes"],
  ["Staff has to do something new", "Often", "No"],
  ["Hides the Google link from unhappy guests", "Some still do", "Never"],
  ["Needs a POS integration", "Often", "No — works beside any POS"],
  ["Price", "Varies, often with a contract", "$149/month flat"],
];

/**
 * The 20-second demo, as a looping animation rather than a video file: four
 * frames — scan, split, rate, owner alert — cycling on a phone. No download,
 * no autoplay-policy fights, and it stops cycling for reduced-motion users.
 */
const DEMO_STEPS = [
  { label: "1 · Scan", title: "Guest scans the table tent", body: "No app. The check opens on their phone." },
  { label: "2 · Split", title: "Everyone pays their share", body: "They split and settle the moment they're ready — no waiting on the folder." },
  { label: "3 · Rate", title: "One tap: how was it?", body: "Every guest gets the same one-tap route to your Google listing." },
  { label: "4 · Recover", title: "Your manager gets a recovery alert", body: "Table 12 — 2★ — \u201cWaited 25 minutes for mains.\u201d A manager walks over while the guest is still there." },
];

function DemoLoop() {
  const reduced = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced) return undefined;
    const t = setInterval(() => setI((n) => (n + 1) % DEMO_STEPS.length), 2800);
    return () => clearInterval(t);
  }, [reduced]);
  const step = DEMO_STEPS[i];
  return (
    <div className="grid md:grid-cols-[260px_1fr] gap-8 items-center">
      <div className="mx-auto w-[240px] rounded-[2.2rem] p-3" style={{ background: "#1a1a1d", border: "1px solid rgba(255,255,255,.12)" }}>
        <div className="rounded-[1.7rem] h-[380px] p-5 flex flex-col justify-center text-center" style={{ background: i === 3 ? "#2a1214" : "#f5f5f4", color: i === 3 ? "#fff" : INK, transition: "background .4s" }}>
          <motion.div key={i} initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
            <p className="text-xs font-bold uppercase tracking-[.14em]" style={{ color: i === 3 ? "#e5484d" : "#5c3a05" }}>{step.label}</p>
            <p className="mt-3 text-xl font-bold leading-tight">{step.title}</p>
            {i === 2 && <p className="mt-4 text-3xl" style={{ color: GOLD }} aria-hidden="true">★★★★★</p>}
            <p className="mt-4 text-sm leading-relaxed opacity-75">{step.body}</p>
          </motion.div>
        </div>
      </div>
      <ol className="space-y-3">
        {DEMO_STEPS.map((d, n) => (
          <li key={d.label}>
            <button onClick={() => setI(n)} className="w-full text-left p-4 rounded-xl transition-colors"
              style={{ background: n === i ? "rgba(240,180,41,.1)" : "transparent", border: `1px solid ${n === i ? "rgba(240,180,41,.35)" : "rgba(255,255,255,.08)"}` }}>
              <span className="font-semibold">{d.title}</span>
              <span className="block text-sm font-light mt-1" style={{ color: "rgba(245,245,244,.6)" }}>{d.body}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The BillTap flywheel, drawn as boxes rather than an image so it reads in
 * both themes, scales to a phone, and stays text a crawler can read.
 *
 * One deliberate departure from a naive drawing of it: the unhappy branch is
 * not a dead end that never reaches Google. Every guest gets the same review
 * button (see #honest-reviews); the unhappy guest just reaches the manager
 * first. Drawing Google on the happy side only would be a picture of review
 * gating, the one thing this page promises it does not do.
 */
function FlyNode({ children, tone = "rgba(255,255,255,.14)", strong = false }) {
  return (
    <div className="px-4 py-3 rounded-xl text-center text-sm font-bold tracking-wide uppercase"
      style={{
        background: strong ? "rgba(240,180,41,.12)" : "rgba(255,255,255,.04)",
        border: `1px solid ${tone}`,
        color: "#f5f5f4",
      }}>
      {children}
    </div>
  );
}

function FlyArrow() {
  return <div className="flex justify-center py-1.5" aria-hidden="true" style={{ color: "rgba(245,245,244,.35)" }}>↓</div>;
}

function Flywheel() {
  const HAPPY = "rgba(48,164,108,.5)";
  const SAD = "rgba(229,72,77,.5)";
  return (
    <figure className="max-w-xl mx-auto" aria-label="The BillTap flywheel">
      <FlyNode>Guest experience</FlyNode>
      <FlyArrow />
      <FlyNode strong tone="rgba(240,180,41,.5)">BillTap asks</FlyNode>
      <FlyArrow />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <FlyNode tone={HAPPY}>Happy</FlyNode>
          <FlyArrow />
          <FlyNode tone={HAPPY}>Google review</FlyNode>
          <FlyArrow />
          <FlyNode tone={HAPPY}>Reputation</FlyNode>
        </div>
        <div>
          <FlyNode tone={SAD}>Unhappy</FlyNode>
          <FlyArrow />
          <FlyNode tone={SAD}>Manager alert</FlyNode>
          <FlyArrow />
          <FlyNode tone={SAD}>Recovery</FlyNode>
          <p className="mt-2 text-[11px] leading-snug text-center font-light" style={{ color: "rgba(245,245,244,.55)" }}>
            Still gets the same Google button — the manager just hears first.
          </p>
        </div>
      </div>
      <FlyArrow />
      <FlyNode>Outcome data</FlyNode>
      <FlyArrow />
      <FlyNode>Operational insight</FlyNode>
      <FlyArrow />
      <FlyNode>Better experience</FlyNode>
      <FlyArrow />
      <FlyNode tone={HAPPY}>More reviews</FlyNode>
      <FlyArrow />
      <FlyNode strong tone="rgba(240,180,41,.5)">More return visits</FlyNode>
      <p className="mt-2 text-center text-xs font-light" style={{ color: "rgba(245,245,244,.5)" }} aria-hidden="true">
        ↻ and every return visit is another guest experience
      </p>
    </figure>
  );
}

/**
 * Image that fades up once decoded, and removes itself on error so the
 * gradient underneath becomes the design rather than a broken box.
 */
/** @param {{ name?: any, alt?: any, className?: any, to?: any, eager?: any, position?: any, [key: string]: any }} props */
function Img({ name, alt, className = "", to = 1, eager = false, position = "center" }) {
  const [loaded, setLoaded] = useState(false);
  const src = art(name);
  if (!src) return null;
  return (
    <img
      src={src}
      // Both null until the art is self-hosted — the CDN only has the one
      // full-size original, so a single-entry srcset would be noise. Once
      // scripts/fetch-art.mjs has run, the browser picks the
      // smallest file that covers the slot instead of the 2400px original.
      srcSet={artSrcSet(name) || undefined}
      sizes={artSizes(name) || undefined}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      // The hero is the LCP element. Without this it queues behind the JS
      // chunks at default priority and the largest paint waits on it.
      fetchPriority={eager ? "high" : "low"}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={(e) => { e.currentTarget.style.display = "none"; }}
      className={`rst-img rst-grade ${loaded ? "is-loaded" : ""} ${className}`}
      style={/** @type {any} */ ({ "--to": to, objectPosition: position })}
    />
  );
}

/**
 * The name used in every mocked screen below.
 *
 * The reference account, not a real restaurant. Naming a real business in a
 * product shot on a sales page is the same mistake the proof section was torn
 * out for — see the comment above #proof — and it is worse here, because a
 * screenshot reads as evidence rather than as an example. Kept as one constant
 * so it cannot drift back into a real name in one frame and not the others.
 */
const SAMPLE_RESTAURANT = "The Test Kitchen";

/**
 * Financial Intelligence, as sold. Prices come from TIERS in shared/finance.js;
 * if those change, this changes with them. Every row of the sample is the
 * output of shared/finance.js ratios on the sample month below, labelled as a
 * sample, for the same reason the report above is.
 */
const PLANS = [
  { id: "guest_recovery", name: "Guest Recovery", price: 149, desc: "Real-time unhappy-guest alerts, Google reviews from every guest, the opt-in guest list and the monthly report." },
  { id: "finance", name: "Financial Intelligence", price: 249, desc: "Upload your P&L, payroll or bank file. Confirm the figures; get prime cost, labor and margin every month." },
  { id: "platform", name: "Full platform", price: 349, desc: "Guest Recovery and Financial Intelligence on one dashboard, with your money and your guest ratings set side by side each month.", best: true },
];

const FINANCE_SAMPLE = [
  ["Revenue", "$182,400"],
  ["Prime cost", "61.2% of sales"],
  ["Labor", "29.8% of sales"],
  ["Net margin", "8.4%"],
];

const FINANCE_STEPS = [
  { t: "Upload", d: "A month's P&L, payroll report or bank export — PDF, CSV or Excel. Several files for one month are fine." },
  { t: "Confirm", d: "BillTap's AI reads it into a draft. You check the figures and confirm. Nothing counts until you do." },
  { t: "See it", d: "Prime cost, labor and margin, month over month, next to your guest ratings — and in your first-of-the-month email." },
];


/**
 * A phone-shaped frame for the product shots.
 *
 * ── Why these are rendered, not screenshotted ───────────────────────────────
 *
 * A PNG of the app is stale the day the app changes, weighs more than the
 * markup it depicts, and cannot be read by a screen reader. These frames are
 * the real type at the real sizes, so they cost almost nothing, stay sharp on
 * any display, and — the part that matters — a copy change in RatingCapture
 * that made this page wrong would be a diff somebody can see, not a picture
 * nobody re-exports.
 *
 * They are labelled as illustrations in the section heading rather than
 * presented as photographs of a live account, because there is no live account
 * yet. That is the same standard the rest of this page is held to.
 */
/** @param {{ label?: any, caption?: any, children?: any, [key: string]: any }} props */
function PhoneFrame({ label, caption, children }) {
  return (
    <div className="flex flex-col">
      {/* Clamped rather than fixed: three of these stack vertically on a phone,
          and at a fixed 250px that was most of a screen each — the section
          meant to shorten this page would have been the longest thing on it. */}
      <div className="mx-auto w-full" style={{ maxWidth: "clamp(186px, 56vw, 244px)" }}>
        <div className="rounded-[2.1rem] p-2.5"
          style={{
            background: "#000",
            border: "1px solid rgba(255,255,255,.16)",
            boxShadow: "0 40px 80px -44px rgba(0,0,0,.95)",
          }}>
          {/* One background for all three frames. They are a set, and a screen
              that is a shade darker than the one beside it reads as a mistake
              rather than as a different screen. #111827 is the sheet colour
              RatingCapture actually renders on. */}
          <div className="rounded-[1.7rem] overflow-hidden flex flex-col"
            style={{ background: "#111827", aspectRatio: "9 / 16" }}>
            {children}
          </div>
        </div>
      </div>
      <p className="rst-eyebrow mt-6 text-center" style={{ color: GOLD }}>{label}</p>
      <p className="mt-2.5 text-sm text-center leading-relaxed font-light"
        style={{ color: "rgba(245,245,244,.6)" }}>{caption}</p>
    </div>
  );
}

/** @param {{ children?: any, delay?: any, className?: any, [key: string]: any }} props */
function Reveal({ children, delay = 0, className = "" }) {
  const reduced = useReducedMotion();
  // Read once at mount: over a prerendered snapshot the content is already on
  // screen, so it starts visible instead of fading in a second time.
  const [takeover] = useState(isSnapshotBoot);
  if (reduced) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={takeover ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

/**
 * The instant path, kept beside the form it no longer competes with.
 *
 * The form is a name and an email and gets a call back within a business day.
 * This is for the owner who would rather not wait: sign in, add the
 * restaurant, and the 30 days start (TRIAL_DAYS in worker/routes/functions.js).
 * @param {{ className?: string }} props
 */
function SelfServeLink({ className = "" }) {
  return (
    <p className={`text-sm ${className}`} style={{ color: "rgba(245,245,244,.6)" }}>
      Rather not wait for a call?{" "}
      <Link to="/login?next=/restaurant-dashboard" className="underline underline-offset-4" style={{ color: GOLD }}>
        Set it up yourself now
      </Link>
    </p>
  );
}

export default function Restaurants() {
  const heroRef = useRef(null);
  const formRef = useRef(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({ target: heroRef, offset: ["start start", "end start"] });
  const heroY = useTransform(scrollYProgress, [0, 1], ["0%", reduced ? "0%" : "18%"]);
  const heroFade = useTransform(scrollYProgress, [0, 0.9], [1, reduced ? 1 : 0.15]);

  const [form, setForm] = useState({
    restaurant_name: "", contact_name: "", email: "", phone: "",
    locations: "1", company_website: "",
  });
  const [status, setStatus] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  /**
   * What the owner is asking for: the trial, or a demo page with their name on
   * it. Same form, same endpoint — the difference is the source the lead is
   * filed under, so whoever calls back knows whether to switch on a trial or
   * build a page at /new first.
   */
  const [intent, setIntent] = useState("trial");
  // Opens a folded panel when the URL points into it (blog posts link #turns).
  useEffect(() => {
    const open = () => {
      const key = window.location.hash.slice(1);
      const target = key ? document.getElementById(key) : null;
      const panel = target?.closest("details");
      if (panel) { panel.open = true; requestAnimationFrame(() => target.scrollIntoView()); }
      // The home page links straight to the form (/restaurants?intent=demo#signup).
      // A client-side navigation does not scroll to a hash on its own.
      else if (key === "signup") requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  // Set once from the URL: the monthly report's "forward this to an owner"
  // link carries utm_campaign=owner_referral (worker/routes/monthly-report.js).
  const [referral, setReferral] = useState(false);

  useEffect(() => {
    if (typeof window.fbq === "function") window.fbq("trackCustom", "RestaurantsPageView");
    try {
      const params = new URLSearchParams(window.location.search);
      setReferral(params.get("utm_campaign") === "owner_referral");
      // "See it with your name on it" on the home page arrives with this set,
      // so the form opens on the demo rather than the trial.
      if (params.get("intent") === "demo") setIntent("demo");
    } catch { /* no URL to read — not a referral */ }
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const scrollToForm = () =>
    formRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  const chooseIntent = (next) => {
    setIntent(next);
    if (status === "error") setStatus(null);
    scrollToForm();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status === "loading") return;

    const restaurant_name = form.restaurant_name.trim();
    const email = form.email.trim().toLowerCase();
    if (!restaurant_name) { setErrorMsg("Tell us the restaurant's name."); setStatus("error"); return; }
    if (!EMAIL_RE.test(email)) { setErrorMsg("That email doesn't look right."); setStatus("error"); return; }

    setStatus("loading");
    setErrorMsg("");

    const payload = {
      restaurant_name,
      contact_name: form.contact_name.trim(),
      email,
      phone: form.phone.trim(),
      locations: form.locations,
      company_website: form.company_website,
      source: (intent === "demo" ? "restaurants_page_demo" : "restaurants_page")
        + (referral ? "+owner_referral" : ""),
    };

    // The alert is now the whole of the save.
    //
    // This used to write a RestaurantLead row from the browser and treat the
    // email as a nicety on top. The row went to Base44 and there is nothing
    // writing one now — so the notification is the lead, and it is checked
    // rather than fired and forgotten. A lead that produces neither a row nor
    // an email is a restaurant that filled in a form and never heard back.
    try {
      const res = await fetch("/api/restaurant-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`restaurant-lead responded ${res.status}`);
    } catch {
      setErrorMsg("Couldn't save that. Call (702) 844-0938 and we'll set you up by hand.");
      setStatus("error");
      return;
    }

    if (typeof window.fbq === "function") window.fbq("trackCustom", "RestaurantLead");
    if (typeof window.gtag === "function") window.gtag("event", "generate_lead", { value: 149, currency: "USD", lead_type: intent });
    setStatus("done");
  };

  return (
    <div className="min-h-screen font-body" style={{ background: INK, color: "#f5f5f4" }}>
      <Seo
        path="/restaurants"
        title="Guest Recovery for Restaurants: Catch Unhappy Guests Before They Leave | BillTap"
        description="A low rating emails and texts your manager the table and what went wrong, often while the guest is still there. No review gating. 30-day free trial, from $149/month."
        // ?v= because Facebook, LinkedIn and Slack cache a preview by image URL.
        // Bump it whenever scripts/build-brand-images.mjs redraws this card.
        image="https://billtap.app/img/og-restaurants.png?v=3"
        schema={[
          {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "BillTap for Restaurants",
            applicationCategory: "BusinessApplication",
            operatingSystem: "Web",
            description: "Guest bill-splitting that captures Google reviews and customer contact info at the moment of payment, with a real-time alert to owners on low ratings.",
            url: "https://billtap.app/restaurants",
            /**
             * The price is per month, and the markup did not say so.
             *
             * ── What a crawler read before ──────────────────────────────────
             *
             * `price: "149"` with no unit is a one-time purchase. Google has
             * no way to know this is a subscription, so a rich result could
             * present BillTap as a $149 product rather than $149/month — which
             * is both wrong and, for an operator comparing it against Podium's
             * monthly pricing, wrong in the direction that loses the click.
             *
             * UnitPriceSpecification with unitCode "MON" (the UN/CEFACT code
             * for month) plus billingDuration/billingIncrement is the
             * standard way to state a recurring charge. `price` is kept on the
             * Offer itself because consumers that ignore priceSpecification
             * still need a number.
             *
             * ── The trial is deliberately not a second $0 price ─────────────
             *
             * A zero-priced UnitPriceSpecification for the 30 days would be
             * defensible markup and a bad idea: it invites a rich result
             * reading "$0", which is a promise this product does not make past
             * two weeks. `eligibleDuration` was previously carrying the trial
             * and that is a misuse — it describes how long the *offer* stays
             * open, not how long it is free. The trial belongs in the offer
             * description, where it cannot be rendered as the price.
             *
             * ── What is NOT here, on purpose ────────────────────────────────
             *
             * No aggregateRating and no review. Schema.org will happily accept
             * both, an audit of this site flagged the absence of ratings, and
             * BillTap has no customers yet — so any number there would be
             * invented. Fabricated review markup is also precisely what earns
             * a Google manual action. It goes in when a real restaurant says a
             * real thing.
             */
            // One Offer per plan, built from the PLANS the page renders, so
            // the markup cannot name a price the pricing block does not.
            offers: PLANS.map((p) => ({
              "@type": "Offer",
              name: p.name,
              price: String(p.price),
              priceCurrency: "USD",
              url: "https://billtap.app/restaurants",
              availability: "https://schema.org/InStock",
              description:
                "$" + p.price + " per month after a 30-day free trial. No card required to start, no contract, cancel anytime.",
              priceSpecification: {
                "@type": "UnitPriceSpecification",
                price: p.price + ".00",
                priceCurrency: "USD",
                unitCode: "MON",
                unitText: "month",
                billingDuration: 1,
                billingIncrement: 1,
              },
              seller: {
                "@type": "Organization",
                name: "BillTap",
                url: "https://billtap.app",
              },
              // Venmo, Cash App and Zelle are US-only rails and the phone
              // number is a US line, so the service genuinely is US-only.
              // Saying so keeps it out of results it cannot serve.
              areaServed: { "@type": "Country", name: "US" },
            })),
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            // Built from the same FAQ constant the page renders, so the markup
            // cannot drift from what a visitor actually reads.
            mainEntity: FAQ.map(({ q, a }) => ({
              "@type": "Question",
              name: q,
              acceptedAnswer: { "@type": "Answer", text: a },
            })),
          },
        ]}
      />
      <style>{`

        .font-display { font-family: 'Instrument Serif', Georgia, serif; font-weight: 400; }
        .font-body    { font-family: 'Inter Tight', system-ui, sans-serif; }
        .font-mono    { font-family: 'JetBrains Mono', ui-monospace, monospace; }

        /*
          Eyebrow / micro-label: the one place we use caps + wide tracking.

          12px on a phone, 10px from the sm breakpoint up. Ten was chosen for a desktop
          canvas and carried straight down: on a 390px screen the hero's label
          — "Guests split the bill free — you get the reviews", the first line
          of copy an owner reads — wrapped onto two lines at a size that is
          hard work in a dim restaurant. Caps and .2em tracking cost legibility
          on top of the size, which is why this is the one label that needs the
          bump rather than a site-wide change.

          Tracking eases slightly with it. At 12px, .2em is enough to break a
          short phrase into something you read letter by letter.
        */
        .rst-eyebrow {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 12px; text-transform: uppercase; letter-spacing: .14em;
        }
        @media (min-width: 640px) {
          .rst-eyebrow { font-size: 10px; letter-spacing: .2em; }
        }

        .rst-grain::after {
          content: ''; position: absolute; inset: 0; pointer-events: none; opacity: .26;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='.5'/%3E%3C/svg%3E");
          mix-blend-mode: overlay;
        }

        /* One grade across every frame so fifteen separate renders read as one shoot. */
        .rst-grade { filter: saturate(.88) contrast(1.06) brightness(.94); }

        .rst-img { opacity: 0; transition: opacity .9s ease, transform 1.2s cubic-bezier(.16,1,.3,1); }
        .rst-img.is-loaded { opacity: var(--to, 1); }

        .rst-card {
          background: linear-gradient(168deg, rgba(255,255,255,.055), rgba(255,255,255,.012));
          border: 1px solid rgba(255,255,255,.09);
          border-radius: 14px;
          transition: border-color .4s ease, transform .5s cubic-bezier(.16,1,.3,1);
        }
        .rst-card:hover { border-color: rgba(240,180,41,.28); }
        .rst-card:hover .rst-zoom { transform: scale(1.045); }

        .rst-cell:hover .rst-img { --to: .5; }

        .rst-rule { height:1px; border:0; background:linear-gradient(90deg,transparent,rgba(240,180,41,.4),transparent); }

        .rst-field {
          width:100%; background-color:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.11);
          border-radius:12px; padding:13px 15px; color:#f5f5f4; font-size:15px;
          transition:border-color .18s ease, background-color .18s ease;
        }
        .rst-field::placeholder { color:rgba(245,245,244,.3); }
        .rst-field:focus { outline:none; border-color:rgba(240,180,41,.6); background-color:rgba(240,180,41,.06); }
        .rst-field:focus-visible { outline:2px solid rgba(240,180,41,.35); outline-offset:2px; }
        select.rst-field {
          appearance:none; -webkit-appearance:none; padding-right:38px; line-height:1.35;
          background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%23f5f5f4' stroke-opacity='.5' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
          background-repeat:no-repeat; background-position:right 14px center;
        }

        /*
          The product rail. Horizontal and snapping on a phone, an ordinary
          grid from 640px up where all three fit side by side.

          scroll-padding matches the section's own gutter so a snapped frame
          lands aligned with the heading above it rather than flush to the
          viewport edge. The scrollbar is hidden because this rail is swiped,
          not dragged, and a scrollbar under the frames reads as chrome — the
          content is still reachable by keyboard and by trackpad.
        */
        .rst-rail { scroll-snap-type: x mandatory; scroll-padding-left: 20px; -webkit-overflow-scrolling: touch; }
        .rst-rail > * { scroll-snap-align: start; flex: 0 0 76%; }
        .rst-rail::-webkit-scrollbar { display: none; }
        .rst-rail { scrollbar-width: none; }
        @media (min-width: 640px) {
          .rst-rail { scroll-snap-type: none; scroll-padding-left: 0; }
          .rst-rail > * { flex: initial; }
        }

        /*
          FAQ disclosure. The marker is drawn here rather than imported as an
          icon because it is two borders and a rotation, and this section is
          otherwise entirely free of JavaScript.

          list-style/::-webkit-details-marker are both cleared: Safari draws
          its own triangle from the shadow DOM and ignores the standard
          property, so removing one without the other leaves a stray triangle
          on exactly the browser most of these owners are holding.
        */
        .rst-faq { border-bottom: 1px solid rgba(255,255,255,.08); padding-bottom: 14px; }
        .rst-faq > summary {
          cursor: pointer; list-style: none; padding: 12px 0;
          transition: color .2s ease;
        }
        .rst-faq > summary::-webkit-details-marker { display: none; }
        .rst-faq > summary:hover { color: ${GOLD}; }
        .rst-faq > summary:focus-visible { outline: 2px solid rgba(240,180,41,.45); outline-offset: 4px; border-radius: 6px; }
        .rst-faq-mark {
          width: 9px; height: 9px; border-right: 2px solid rgba(240,180,41,.75);
          border-bottom: 2px solid rgba(240,180,41,.75); transform: rotate(45deg);
          transition: transform .25s ease;
        }
        .rst-faq[open] > summary .rst-faq-mark { transform: rotate(-135deg); }
        @media (prefers-reduced-motion: reduce) { .rst-faq-mark { transition: none; } }

        @keyframes rst-kenburns { from { transform: scale(1.04); } to { transform: scale(1.13); } }
        .rst-kb { animation: rst-kenburns 28s ease-in-out infinite alternate; transform-origin: 62% 40%; }

        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior:auto; }
          .rst-kb { animation: none; }
          .rst-img { transition: none; }
        }
      `}</style>

      {/* ── Nav ─────────────────────────────────────────────── */}
      <nav className="fixed top-0 inset-x-0 z-50 backdrop-blur-xl"
        style={{ background: "rgba(11,11,13,.8)", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: GOLD }}>
              <span className="font-black text-sm" style={{ color: INK }}>B</span>
            </div>
            <span className="font-display text-xl tracking-tight" style={{ color: "#f5f5f4" }}>BillTap</span>
            <span className="hidden sm:inline rst-eyebrow px-2 py-1 rounded-full"
              style={{ background: "rgba(240,180,41,.1)", color: GOLD, border: "1px solid rgba(240,180,41,.25)" }}>
              For Restaurants
            </span>
          </Link>
          {/* Every "Start free trial" button opens the two-field form: a name
              and an email, before any login wall. The instant path (sign in,
              add the restaurant, the 30 days start) stays one link away as
              SelfServeLink, beside the hero, the form and the final call. */}
          <button type="button" onClick={() => chooseIntent("trial")}
            className="inline-flex items-center text-sm font-semibold px-4 py-2 rounded-full transition-transform hover:scale-[1.03]"
            style={{ background: GOLD, color: INK }}>
            Start free trial
          </button>
        </div>
      </nav>

      {/* ── Hero ────────────────────────────────────────────── */}
      <header ref={heroRef} className="relative overflow-hidden rst-grain"
        style={{ minHeight: "clamp(660px, 98vh, 940px)" }}>
        <motion.div className="absolute inset-0" style={{ y: heroY, opacity: heroFade }}>
          <div className="absolute inset-0 overflow-hidden">
            <Img name="hero" alt="" eager to={1} position="62% 40%"
              className="rst-kb absolute inset-0 w-full h-full object-cover" />
          </div>
          <div className="absolute inset-0" aria-hidden="true"
            style={{
              background:
                "radial-gradient(120% 85% at 74% 26%, rgba(240,180,41,.16) 0%, transparent 56%), linear-gradient(180deg, rgba(11,11,13,.62) 0%, rgba(11,11,13,.82) 44%, " + INK + " 96%)",
            }} />
        </motion.div>

        <div className="relative max-w-6xl mx-auto px-5 sm:px-8 flex flex-col justify-center"
          style={{ minHeight: "clamp(660px, 98vh, 940px)" }}>
          <div className="pt-24 pb-16 max-w-3xl">
            <Reveal>
              <div className="inline-flex items-center gap-2 rst-eyebrow px-3 py-1.5 rounded-full mb-8"
                style={{ background: "rgba(240,180,41,.1)", color: GOLD, border: "1px solid rgba(240,180,41,.3)" }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: GOLD }} />
                At the table or at the counter
              </div>
            </Reveal>

            <Reveal delay={0.06}>
              {/*
                Sans for the problem, serif italic for the promise — the mix is
                the signature.

                Was "Turn every split check into more 5-star reviews." Two things
                wrong with it. It spoke only to table service, which RESTAURANTS_PAGE.md
                calls a minority of the rooms this is for — an owner behind a
                counter read "split check" and left. And "more 5-star reviews" is
                the line every review tool leads with, which makes $149 a price
                comparison. The problem this product solves that nothing else in
                the room does is the unhappy guest who leaves without a word.
              */}
              <h1 className="leading-[0.94]" style={{ fontSize: "clamp(2.4rem, 6.2vw, 4.6rem)" }}>
                <span className="font-body font-semibold tracking-[-0.04em] block">
                  Find out when a guest is unhappy.
                </span>
                <span className="font-display italic block mt-2" style={{
                  fontSize: "1.12em",
                  background: "linear-gradient(100deg, #f0b429 0%, #ffd97a 45%, #e0952a 100%)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>
                  While you can still make it right.
                </span>
              </h1>
            </Reveal>

            <Reveal delay={0.12}>
              <p className="mt-8 text-lg sm:text-xl leading-relaxed max-w-xl font-light"
                style={{ color: "rgba(245,245,244,.74)" }}>
                BillTap alerts your manager by email and text the moment a guest rates a visit low —{" "}
                <em className="font-display not-italic" style={{ color: "#fff", fontSize: "1.12em" }}>often while they&apos;re still in the room</em>.
                Every guest can still leave an honest Google review.
              </p>
            </Reveal>

            <Reveal delay={0.15}>
              <ul className="mt-7 grid sm:grid-cols-3 gap-3 max-w-2xl">
                {[
                  ["Instant alerts", "The table, the rating and what went wrong."],
                  ["A chance to make it right", "Your manager can reach the guest, often before they leave."],
                  ["Honest public reviews", "Every guest gets the same Google link."],
                ].map(([t, d]) => (
                  <li key={t} className="text-sm leading-snug">
                    <span className="flex items-center gap-1.5 font-semibold" style={{ color: "#f5f5f4" }}>
                      <Check className="w-4 h-4 shrink-0" style={{ color: GOLD }} aria-hidden="true" />{t}
                    </span>
                    <span className="block mt-1 font-light" style={{ color: "rgba(245,245,244,.6)" }}>{d}</span>
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay={0.18}>
              <div className="mt-10 flex flex-col sm:flex-row gap-3 sm:items-center">
                <button type="button" onClick={() => chooseIntent("trial")}
                  className="group inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-transform hover:scale-[1.02]"
                  style={{ background: GOLD, color: INK, boxShadow: "0 18px 50px -18px rgba(240,180,41,.8)" }}>
                  Start free trial
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </button>
                <button onClick={() => chooseIntent("demo")}
                  className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-colors"
                  style={{ color: "#f5f5f4", border: "1px solid rgba(245,245,244,.28)", background: "rgba(255,255,255,.04)" }}>
                  See it with your name on it
                </button>
              </div>
              <a href="tel:+17028440938" className="mt-4 inline-flex items-center gap-2 text-sm font-medium"
                style={{ color: "rgba(245,245,244,.82)" }}>
                <Phone className="w-3.5 h-3.5" style={{ color: GOLD }} aria-hidden="true" />
                Rather talk to a person? Call the founder: (702) 844-0938
              </a>
              <p className="mt-3 text-sm" style={{ color: "rgba(245,245,244,.6)" }}>
                Takes 20 seconds. No credit card required. 30-day free trial, cancel anytime.
              </p>
              <SelfServeLink className="mt-2" />
            </Reveal>
          </div>
        </div>
      </header>

      {/* ── Demo loop ── */}
      <section id="demo" className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20">
        <p className="rst-eyebrow mb-6" style={{ color: GOLD }}>See it in 20 seconds</p>
        <DemoLoop />
      </section>

      {/* ── The Guest Recovery Loop ──────────────────────────
          The category line: guest recovery, not review software. Every step
          named here is something the product does today — the alert carries
          the table and the guest's own words (worker/routes/rating-alert.js).
          The outcome step is the dashboard's "I'm handling it" and outcome
          buttons (updateGuestRecovery, migration 0027). */}
      <section id="recovery" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>The Guest Recovery Loop</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            This isn&apos;t review software. It&apos;s how you stop losing guests you never knew were unhappy.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            Slow mains, a cold plate, a missing side, a rough interaction. Most unhappy guests
            don&apos;t complain. They pay, they leave — and then they never come back, post it
            online, or tell their friends. You can&apos;t personally watch every table in a
            dinner rush. BillTap watches them for you.
          </p>
        </Reveal>

        <Reveal delay={0.06}>
          <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              ["Guest rates the visit", "One tap, as they finish — at the table or the counter."],
              ["Unhappy? Asked what went wrong", "In their own words, while it's fresh."],
              ["Your manager is alerted", "With the table and the comment, often while the guest is still there."],
              ["You recover the table", "Tap \u201cI\u2019m handling it,\u201d walk over, then mark how it went."],
              ["Every guest can still review you", "Same Google button for everyone. Genuine, never gated."],
              ["You see what keeps going wrong", "Top problems and your recovery rate, in the dashboard and the monthly report."],
            ].map(([t, d], n) => (
              <li key={t} className="p-5 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)" }}>
                <p className="text-xs font-bold" style={{ color: GOLD }}>{String(n + 1).padStart(2, "0")}</p>
                <p className="mt-2 font-semibold leading-snug">{t}</p>
                <p className="mt-2 text-sm font-light leading-relaxed" style={{ color: "rgba(245,245,244,.6)" }}>{d}</p>
              </li>
            ))}
          </ol>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="mt-10 p-7 sm:p-9 rounded-2xl" style={{ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)" }}>
            <p className="rst-eyebrow" style={{ color: "#e5484d" }}>Ask yourself</p>
            <ul className="mt-5 grid sm:grid-cols-2 gap-x-8 gap-y-3">
              {[
                "How many guests left unhappy last week without telling anyone?",
                "Why didn't they say something while they were here?",
                "Which complaint keeps coming back — and on which shift?",
                "How did you find out about your last 1-star review?",
              ].map((q) => (
                <li key={q} className="font-display text-[1.25rem] leading-snug" style={{ color: "#f5f5f4" }}>{q}</li>
              ))}
            </ul>
            <p className="mt-6 text-sm font-light" style={{ color: "rgba(245,245,244,.66)" }}>
              If the honest answer is &ldquo;I don&apos;t know,&rdquo; that&apos;s the leak.{" "}
              <Link to="/guest-recovery-audit" className="underline underline-offset-4" style={{ color: GOLD }}>
                Take the 5-minute Guest Recovery Audit →
              </Link>
            </p>
          </div>
        </Reveal>
      </section>

      {/* ── Order of the page ────────────────────────────────
          Hero, the 20-second demo, what it is, then the price and the form.
          Trust, the FAQ and the folded detail follow for anyone who wants
          more before deciding. Pricing used to sit seventh, behind three
          explanatory sections; the split walkthrough that was one of them
          now lives in the folded detail below. */}
      {/* ── Pricing + form ──────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-28">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">
          <Reveal>
            <div>
              <p className="rst-eyebrow" style={{ color: GOLD }}>Your Guest Recovery System</p>
              <h2 className="mt-4 font-display leading-none" style={{ fontSize: "clamp(3rem, 6.4vw, 4.4rem)" }}>
                $149<span className="font-body font-light" style={{ color: "rgba(245,245,244,.6)", fontSize: "0.28em" }}>/month</span>
              </h2>
              <p className="mt-5 leading-relaxed font-light" style={{ color: "rgba(245,245,244,.66)" }}>
                One recovered regular can bring in about a month's subscription in sales.
              </p>

              {/*
                The same sentence as arithmetic the reader can check, rather than
                as a claim they have to take on faith.

                Every number here is either the price or division. $4.90 is
                149/30.4. The two-check line states its own assumption — $75 a
                check — instead of leaning on an "average check size" statistic
                this company has not measured and could not source. And $0 is
                the literal fact that no money passes through BillTap, which is
                the one cost comparison on this page that needs no qualifier.

                Deliberately not here: a competitor's price. Naming what Podium
                or Ovation charge from memory, on the page that tore out its own
                proof section for claiming things it could not stand behind,
                would be the same failure wearing a different hat.
              */}
              <div className="mt-7 grid grid-cols-3 gap-px rounded-2xl overflow-hidden"
                style={{ background: "rgba(240,180,41,.16)", border: "1px solid rgba(240,180,41,.28)" }}>
                {[
                  { n: "$4.90", l: "a day, flat" },
                  { n: "2 checks", l: "of $75 ≈ your monthly subscription, in sales" },
                  { n: "$0", l: "of your revenue — we take no cut" },
                ].map((s) => (
                  <div key={s.l} className="p-4 sm:p-5" style={{ background: INK }}>
                    <div className="font-display text-xl sm:text-2xl leading-none" style={{ color: GOLD }}>{s.n}</div>
                    <div className="mt-2 text-[11px] leading-snug font-light" style={{ color: "rgba(245,245,244,.55)" }}>{s.l}</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                Two additional $75 customer checks equal approximately your monthly subscription in sales. Your actual
                return depends on your restaurant&apos;s margins and customer retention.
              </p>

              <ul className="mt-8 space-y-3">
                {/*
                  Two additions, both simply true and both previously unsaid.

                  "Every guest can rate you" is what shipped this week: the
                  review prompt used to open only at the end of a completed
                  bill split, so a solo diner, a business lunch on one card or
                  anyone in a hurry never reached the thing this $149 buys. It
                  is now one tap from the table tent, no receipt required \u2014
                  which is the single largest change to what an operator gets
                  for the money.

                  "Billing by Stripe" is the trust mark this page has earned
                  and was not claiming. An outside audit listed "no visible
                  payment processor" next to the missing logo wall; that one
                  is fixable without inventing a customer.
                */}
                {["Real-time unhappy-guest alerts, with the table and what went wrong",
                  "Recovery tracking: \u201cI\u2019m handling it\u201d and outcomes, top problems, recovery rate",
                  "Monthly guest report in your inbox", "Guest email list, built every service",
                  "30-day free trial", "Cancel anytime", "Printed QR table tents included",
                  "Every guest can rate you in one tap \u2014 no bill split required",
                  "Unlimited tables and covers", "Setup in under 10 minutes",
                  "Billing by Stripe \u2014 card details never touch BillTap",
                  "No merchant account \u2014 your money never passes through us"].map((f) => (
                  <li key={f} className="flex items-start gap-3">
                    <Check className="w-4 h-4 mt-1 shrink-0" style={{ color: GOLD }} aria-hidden="true" />
                    <span className="text-sm font-light" style={{ color: "rgba(245,245,244,.8)" }}>{f}</span>
                  </li>
                ))}
              </ul>

              {/* The three plans from shared/finance.js TIERS. Every plan gets
                  the same 30-day trial; the form below starts it. */}
              <div className="mt-10">
                <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Choose your plan</p>
                <div className="grid gap-3">
                  {PLANS.map((p) => (
                    <div key={p.id} className="p-5 rounded-2xl flex items-start justify-between gap-4"
                      style={{ background: p.best ? "rgba(240,180,41,.08)" : "rgba(255,255,255,.03)", border: `1px solid ${p.best ? "rgba(240,180,41,.4)" : "rgba(255,255,255,.08)"}` }}>
                      <div>
                        <p className="font-semibold" style={{ color: "#f5f5f4" }}>
                          {p.name}
                          {p.best && <span className="ml-2 text-[10px] uppercase tracking-[.12em] px-2 py-0.5 rounded-full align-middle" style={{ background: GOLD, color: INK }}>Best value</span>}
                        </p>
                        <p className="mt-1.5 text-xs font-light leading-relaxed" style={{ color: "rgba(245,245,244,.6)" }}>{p.desc}</p>
                      </div>
                      <p className="font-display text-2xl leading-none shrink-0" style={{ color: GOLD }}>
                        ${p.price}<span className="font-body text-xs font-light" style={{ color: "rgba(245,245,244,.6)" }}>/mo</span>
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                  Every plan: 30-day free trial, no contract, cancel anytime. More than one location? Each additional room or location is $99 a month. Already on a trial? Switch Financial Intelligence on from your dashboard.
                </p>
              </div>

              {/*
                The comparison this page was missing, and it was already
                written. /blog/podium-alternative argues the difference on
                mechanism — asked at the table versus texted days later, no POS
                integration to schedule — and it was reachable only from the
                blog index, which nobody arriving on a sales page visits. An
                operator weighing this against the tool they have heard of is
                the reader it was written for.
              */}
              <Link to="/blog/podium-alternative"
                className="mt-7 inline-flex items-center gap-2 text-sm font-medium"
                style={{ color: GOLD }}>
                Comparing us against Podium?
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
              <button type="button" onClick={() => chooseIntent("demo")}
                className="mt-3 flex items-center gap-2 text-sm font-medium"
                style={{ color: "rgba(245,245,244,.82)" }}>
                Not ready for a trial? See it with your name on it
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <hr className="rst-rule my-8" />
              <p className="rst-eyebrow" style={{ color: GOLD }}>Questions? Let's talk.</p>
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <a href="tel:+17028440938" className="flex items-center gap-2" style={{ color: "rgba(245,245,244,.82)" }}>
                  <Phone className="w-3.5 h-3.5" style={{ color: GOLD }} aria-hidden="true" />
                  (702) 844-0938
                </a>
                <a href="mailto:hello@billtap.app" className="flex items-center gap-2" style={{ color: "rgba(245,245,244,.82)" }}>
                  <Mail className="w-3.5 h-3.5" style={{ color: GOLD }} aria-hidden="true" />
                  hello@billtap.app
                </a>
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.1}>
            {/* The scroll target is the form card, not the section: on a phone
                the pricing column stacks above it, and centring the section
                left the form itself below the fold. */}
            <div id="signup" ref={formRef} className="p-7 sm:p-9 rounded-3xl scroll-mt-20"
              style={{
                background: "linear-gradient(165deg, rgba(255,255,255,.05) 0%, rgba(255,255,255,.015) 100%)",
                border: "1px solid rgba(255,255,255,.1)",
                boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)",
              }}>
              {status === "done" ? (
                <div className="py-10 text-center" role="status" aria-live="polite">
                  <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center mb-6"
                    style={{ background: "rgba(240,180,41,.14)", border: "1px solid rgba(240,180,41,.35)" }}>
                    <Check className="w-7 h-7" style={{ color: GOLD }} aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-3xl">{intent === "demo" ? "Your demo is on its way." : "You're in."}</h3>
                  <p className="mt-3 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
                    {intent === "demo"
                      ? "We'll build a live page with your restaurant's name on it and send you the link within one business day. Sooner is fine too — (702) 844-0938."
                      : "We'll call within one business day to get your table tents printed and your trial switched on. Sooner is fine too — (702) 844-0938."}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate>
                  {/*
                    Two offers, one form.

                    The trial asks an owner who has never heard of us to commit
                    to thirty days of table tents. The demo asks for nothing:
                    we build a live page with their name on it (the /new tool,
                    on the 168-hour clock in wrangler.jsonc), and they scan it
                    on their own phone. For an owner who does not know us yet,
                    that is the better first step — so it is offered beside the
                    trial rather than hidden behind a sales call.
                  */}
                  <div role="group" aria-label="What would you like?"
                    className="mb-7 grid grid-cols-2 gap-1 p-1 rounded-full"
                    style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)" }}>
                    {[["trial", "Free trial"], ["demo", "Free demo page"]].map(([value, label]) => (
                      <button key={value} type="button" onClick={() => setIntent(value)}
                        aria-pressed={intent === value}
                        className="py-2.5 rounded-full text-sm font-semibold transition-colors"
                        style={intent === value
                          ? { background: GOLD, color: INK }
                          : { background: "transparent", color: "rgba(245,245,244,.7)" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <h3 className="font-display text-3xl leading-tight">
                    {intent === "demo" ? "See it with your name on it" : "Start your free trial"}
                  </h3>
                  <p className="mt-2 text-sm font-light" style={{ color: "rgba(245,245,244,.54)" }}>
                    {intent === "demo"
                      ? "We build a live BillTap page for your restaurant. Scan it, tap a rating, and see exactly what your guests would. The demo page stays live for 7 days. No card."
                      : "30 days free. No card. Takes about twenty seconds."}
                  </p>

                  <div className="mt-7 space-y-4">
                    <div>
                      <label htmlFor="rst-name" className="block text-xs font-medium mb-2" style={{ color: "rgba(245,245,244,.64)" }}>
                        Restaurant name <span style={{ color: GOLD }}>*</span>
                      </label>
                      <input id="rst-name" className="rst-field" type="text" autoComplete="organization"
                        placeholder="Rosewood Kitchen" value={form.restaurant_name}
                        onChange={set("restaurant_name")} required />
                    </div>
                    <div>
                      <label htmlFor="rst-contact" className="block text-xs font-medium mb-2" style={{ color: "rgba(245,245,244,.64)" }}>
                        Your name
                      </label>
                      <input id="rst-contact" className="rst-field" type="text" autoComplete="name"
                        placeholder="Alex Rivera" value={form.contact_name} onChange={set("contact_name")} />
                    </div>
                    <div>
                      <label htmlFor="rst-email" className="block text-xs font-medium mb-2" style={{ color: "rgba(245,245,244,.64)" }}>
                        Email <span style={{ color: GOLD }}>*</span>
                      </label>
                      <input id="rst-email" className="rst-field" type="email" autoComplete="email" inputMode="email"
                        placeholder="you@restaurant.com" value={form.email} onChange={set("email")} required />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="rst-phone" className="block text-xs font-medium mb-2" style={{ color: "rgba(245,245,244,.64)" }}>Phone</label>
                        <input id="rst-phone" className="rst-field" type="tel" autoComplete="tel" inputMode="tel"
                          placeholder="(555) 012-3456" value={form.phone} onChange={set("phone")} />
                      </div>
                      <div>
                        <label htmlFor="rst-locations" className="block text-xs font-medium mb-2" style={{ color: "rgba(245,245,244,.64)" }}>Locations</label>
                        <select id="rst-locations" className="rst-field" value={form.locations} onChange={set("locations")}>
                          {["1", "2-5", "6-20", "21+"].map((v) => (
                            <option key={v} value={v} style={{ background: INK }}>{v.replace("-", "–")}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Honeypot — hidden from people, catnip for bots. */}
                    <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", opacity: 0 }}>
                      <label htmlFor="rst-website">Company website</label>
                      <input id="rst-website" type="text" tabIndex={-1} autoComplete="off"
                        value={form.company_website} onChange={set("company_website")} />
                    </div>
                  </div>

                  {status === "error" && (
                    <p className="mt-4 text-sm" style={{ color: "#ff8080" }} role="alert">{errorMsg}</p>
                  )}

                  <button type="submit" disabled={status === "loading"}
                    className="mt-7 w-full inline-flex items-center justify-center gap-2 font-semibold px-6 py-4 rounded-full transition-transform hover:scale-[1.015] disabled:opacity-60 disabled:hover:scale-100"
                    style={{ background: GOLD, color: INK, boxShadow: "0 18px 50px -22px rgba(240,180,41,.85)" }}>
                    {status === "loading"
                      ? (<><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Sending</>)
                      : (<>{intent === "demo" ? "Send me my demo" : "Start my free trial"}<ArrowRight className="w-4 h-4" aria-hidden="true" /></>)}
                  </button>

                  <p className="mt-4 text-xs text-center leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                    We'll only use this to talk to you about {intent === "demo" ? "your demo" : "your trial"}. No lists, no resale.
                  </p>
                  {intent === "trial" && <SelfServeLink className="mt-3 text-center" />}
                </form>
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── We never hide the review button ──────────────────
          The one true story this company can tell that its competitors cannot.
          Routing happy guests to Google and unhappy ones to a private form is
          review gating. BillTap used to do it and removed it on purpose — see
          "The threshold does not hide the link" in RESTAURANTS_PAGE.md. Every
          claim here is about the practice and the published rules, not about a
          named competitor, for the same reason the pricing block below names no
          competitor's price. */}
      <section id="honest-reviews" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Why we ask every guest</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            We never hide the review button.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            A common review-tool trick is to send happy guests to Google and quietly route
            unhappy ones to a private form. It&apos;s called review gating. It looks like a
            shortcut to a better rating, and it&apos;s the fastest way to lose the reviews
            you paid for.
          </p>
        </Reveal>

        <div className="mt-10 grid md:grid-cols-2 gap-4">
          <Reveal delay={0.05}>
            <div className="h-full p-7 rounded-2xl" style={{ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)" }}>
              <h3 className="rst-eyebrow" style={{ color: "#e5484d" }}>Review gating</h3>
              <ul className="mt-5 space-y-3">
                {[
                  "Happy guest → sent to Google",
                  "Unhappy guest → sent to a private form, never shown the link",
                  "Google's review policy prohibits selectively asking happy customers — reviews collected that way can be removed",
                  "The FTC's rule on consumer reviews targets suppressing negative ones",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.72)" }}>
                    <X className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#e5484d" }} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={0.1}>
            <div className="h-full p-7 rounded-2xl" style={{ background: "rgba(48,164,108,.07)", border: "1px solid rgba(48,164,108,.25)" }}>
              <h3 className="rst-eyebrow" style={{ color: "#30a46c" }}>BillTap</h3>
              <ul className="mt-5 space-y-3">
                {[
                  "Every guest gets the same one-tap Google button, whatever they rated",
                  "An unhappy guest is asked what went wrong — and you get an email right then",
                  "A manager can often walk over while the guest is still there",
                  "More genuine reviews give future guests more real experiences to judge you by when they find you on Google",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
                    <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#30a46c" }} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.12}>
          <p className="mt-8 font-display text-[1.5rem] leading-snug max-w-2xl" style={{ color: "#f5f5f4" }}>
            The unhappy guests still get the button. They just reach you first.
          </p>
        </Reveal>
      </section>

      {/* ── Proof ──────────────────────────────────────
          ── What was here, and why it had to go ─────────────────────────────

          This section named a real restaurant — "Mariposa | Cocina & Cocktails
          runs BillTap every service" — under the heading "Live in Las Vegas",
          beside "taking real tables today" and "30 sec average time to split &
          pay". Mariposa is not a customer. They are a prospect who has not said
          yes, and the comment that used to sit here claimed the section carried
          "deliberately no invented numbers" while the thirty seconds was
          invented and the customer was too.

          Three separate reasons it could not stay, in the order they bite:

          The owner can read this page. He is being pitched. Finding his
          restaurant already listed as a paying customer is the end of that
          conversation and probably of the relationship, and he would be right.

          Naming a business as a customer when it is not is a false endorsement.
          The FTC's rule on endorsements is about exactly this, and it does not
          care that the intent was optimism about a deal expected to close.

          And it is the one thing this product cannot be caught doing. BillTap's
          pitch is that it gets a restaurant honest reviews from real guests. A
          page that manufactures its own social proof is selling review
          integrity while faking its own.

          ── What replaced it ────────────────────────────────────────────────

          Only claims that are true on the day they are read. The price is the
          real price. The trial length is TRIAL_DAYS in worker/routes/
          functions.js. "Founder-led" is a fact about a company of one.

          There is no customer count here, and there should not be one until
          there is a customer who agreed to be named. When that happens the
          numbers to put here are the ones the dashboard already computes —
          reviews captured, contacts collected, low ratings caught — pulled from
          a real account, with permission. Not before. */}
      <section id="proof" className="py-16 sm:py-20" style={{ borderTop: "1px solid rgba(255,255,255,.07)" }}>
        <div className="max-w-5xl mx-auto px-5 sm:px-8">
          {/* Proof an owner can test, in place of quotes nobody has given yet.
              The demo is the existing "demo" intent on the form below: built
              by hand within a business day (NewDemo.jsx is operator-only),
              live for 7 days (DEMO_TTL_HOURS = 168), no card. A demo's alerts go
              to whoever created it (createDemoRestaurant sets alert_email to the
              operator), so the copy says they are forwarded, not that they land
              in the prospect's inbox. */}
          <div className="text-center">
            <span className="rst-eyebrow inline-block px-3 py-1.5 rounded-full mb-6"
              style={{ background: "rgba(240,180,41,.1)", color: GOLD, border: "1px solid rgba(240,180,41,.25)" }}>
              Built in Las Vegas
            </span>
            <h2 className="font-display text-3xl sm:text-4xl leading-tight" style={{ color: "#f5f5f4" }}>
              Don&apos;t take our word for it. Watch it work with your name on it.
            </h2>
            <p className="mt-4 text-base leading-relaxed max-w-2xl mx-auto" style={{ color: "rgba(245,245,244,.62)" }}>
              Give us your restaurant&apos;s name and we&apos;ll build a live BillTap page with it on,
              within one business day. Scan it, rate it two stars yourself, and see the alert
              your manager would get: demo alerts come to us, and we&apos;ll send yours straight
              on. Your demo page stays live for 7 days. The trial is 30 days, no card.
            </p>
            <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
              <button type="button" onClick={() => chooseIntent("trial")}
                className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full transition-transform hover:scale-[1.02]"
                style={{ background: GOLD, color: INK }}>
                Start free trial <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button onClick={() => chooseIntent("demo")}
                className="inline-flex items-center justify-center gap-2 font-semibold px-7 py-4 rounded-full"
                style={{ color: "#f5f5f4", border: "1px solid rgba(245,245,244,.28)" }}>
                See it with your name on it
              </button>
            </div>
          </div>

          <div className="mt-14 grid md:grid-cols-2 gap-4 text-left">
            {/* Self-serve cancel is "Manage billing or cancel" on the dashboard
                (Stripe's portal, /api/billing-portal). The trial takes no card,
                so it has nothing to cancel. */}
            <div className="rst-card p-7">
              <h3 className="font-display text-2xl" style={{ color: "#f5f5f4" }}>The BillTap promise</h3>
              <ul className="mt-5 space-y-3 text-sm leading-relaxed" style={{ color: "rgba(245,245,244,.7)" }}>
                {[
                  "30 days free. No card. No contract. If it doesn't catch a single unhappy table in your trial, you've lost nothing.",
                  "No card during the trial, so there's nothing to cancel. After it, cancel yourself from your dashboard any time, with no fee.",
                  "Setup in under 10 minutes. We bring the printed table tents.",
                  "No cut of your sales. Ever.",
                ].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: GOLD }} aria-hidden="true" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rst-card p-7">
              <h3 className="font-display text-2xl" style={{ color: "#f5f5f4" }}>Who&apos;s behind BillTap</h3>
              <p className="mt-5 text-sm leading-relaxed" style={{ color: "rgba(245,245,244,.7)" }}>
                BillTap is built in Las Vegas by Kai Cogmon: 15+ years in safety and compliance
                (PCI DSS, TCPA, Nevada privacy law), 8 years as a JPO/Investigator for Clark County, and
                time on the floor at Fogo de Chão. It was built by someone who has worked a dining
                room and knows what an unhappy table costs, and who builds compliance in from day one.
              </p>
            </div>
          </div>

          {/* No logo, quote or result goes here until a restaurant agrees in
              writing (see the note above #proof). When a trial catches a table,
              one line with the real numbers replaces this block. */}
          <div className="mt-4 rst-card p-7 text-center">
            <h3 className="font-display text-2xl" style={{ color: "#f5f5f4" }}>Founding restaurants</h3>
            <p className="mt-3 text-sm leading-relaxed max-w-2xl mx-auto" style={{ color: "rgba(245,245,244,.7)" }}>
              We&apos;re picking our first 10 restaurants. Founding restaurants get Kai&apos;s cell,
              setup in person, and a say in what we build next. In return, we ask for an honest 30-day
              review of the results, good or bad.
            </p>
            <button onClick={() => chooseIntent("trial")}
              className="mt-6 inline-flex items-center justify-center gap-2 font-semibold px-6 py-3 rounded-full transition-colors"
              style={{ border: "1px solid rgba(240,180,41,.45)", color: GOLD }}>
              Apply to be a founding restaurant <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* ── The reassurance band ─────────────────────────────
          What used to be here: a "How it works" heading over three photographed
          steps — scan, split, rate — each a frame of hospitality photography
          with a serif numeral set into it.

          It went because #product above now shows those same three steps as the
          actual screens. Running both meant telling the same story twice, the
          second time in pictures of people rather than pictures of the product,
          and charging the reader three more image loads for the weaker version.

          The one thing those captions said that the screens do not — that the
          restaurant still gets paid exactly the way it always has — was the
          reassurance worth keeping, so it moved into the band copy below. */}
      <section className="relative py-14 sm:py-24" style={{ background: "linear-gradient(180deg, #0b0b0d 0%, #131315 50%, #0b0b0d 100%)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8">
          <Reveal delay={0.3}>
            <div className="relative rounded-2xl overflow-hidden rst-grain"
              style={{ background: "linear-gradient(150deg, #1b1a17 0%, #0b0b0d 70%)", border: "1px solid rgba(255,255,255,.08)", minHeight: 260 }}>
              <Img name="band" alt="" to={0.62} position="70% 50%"
                className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" aria-hidden="true"
                style={{ background: "linear-gradient(90deg, rgba(11,11,13,.96) 26%, rgba(11,11,13,.35) 100%)" }} />
              <div className="relative p-8 sm:p-12 max-w-md flex flex-col justify-center" style={{ minHeight: 260 }}>
                <p className="font-display text-[1.9rem] leading-[1.1]">Your servers do nothing differently.</p>
                <p className="mt-4 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.64)" }}>
                  The table tent does the work. No new hardware, no POS change, live in
                  minutes — and you still get paid exactly the way you always have. The one
                  new job is your manager&apos;s: answering low-rating alerts.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────
          Plain stacked Q&A, not an accordion — matches Seo.jsx's own
          "dependency-free by design" stance: no new state, no new imports for
          something five owners standing at a host stand will just read once. */}
      <section id="faq" className="py-16 sm:py-20" style={{ background: "rgba(255,255,255,.02)" }}>
        <div className="max-w-3xl mx-auto px-5 sm:px-8">
          <h2 className="font-display text-3xl sm:text-4xl text-center mb-12" style={{ color: "#f5f5f4" }}>
            Questions owners actually ask
          </h2>
          {/*
            Native <details>, not an accordion component.

            The comment that used to sit above this section defended a plain
            stacked list on the grounds that an accordion would mean new state
            and new imports for something an owner reads once. That objection
            is real and <details> answers it exactly: it is one HTML element,
            no useState, no library, no JavaScript at all. It keeps working
            with JS disabled and it is keyboard- and screen-reader-accessible
            without any aria plumbing.

            What it buys is the scan. Six questions open was the tallest thing
            on this page — an owner hunting for "does it replace my POS" had to
            scroll past five answers he did not ask for. Closed, all six
            questions fit in about one screen, which is how somebody actually
            uses an FAQ.

            The first is open by default so the section never reads as an inert
            list of headings, and every answer stays in the DOM either way, so
            the FAQPage markup above still matches the page.
          */}
          <div className="space-y-3">
            {FAQ.map((item, i) => (
              <details key={item.q} className="rst-faq group" open={i === 0}>
                <summary className="font-semibold text-lg flex items-start justify-between gap-4"
                  style={{ color: "#f5f5f4" }}>
                  <span>{item.q}</span>
                  <span className="rst-faq-mark shrink-0 mt-1" aria-hidden="true" />
                </summary>
                <p className="mt-3 leading-relaxed" style={{ color: "rgba(245,245,244,.64)" }}>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── The detail, folded ───────────────────────────────
          A business reviewer's order for the page: hero, demo, three steps,
          founding offer, pricing, objections, final call. Everything else is
          still here, one click away, so an owner who wants the detail gets it
          and one who doesn't reaches the price without scrolling past it. */}
      <section id="detail" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>The detail, for owners who want it</p>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            How splitting the check works for your guests
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── How the split actually works ──
          Each step is what the code does: guests claim items on /r/<slug>,
          settle up with whoever paid by Venmo, Cash App or Zelle (Claim.jsx),
          then RatingCapture asks for a rating and a low one emails the
          manager. No money passes through BillTap. */}
      <section id="how-split-works" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>No POS connection</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            How the split actually works
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            Your server runs the check exactly like tonight. Nothing changes at the register.
          </p>
        </Reveal>
        <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            ["Your server drops the check.", "One card or several, the same way you do now. BillTap never touches your payments, and you keep 100% of every check."],
            ["The table scans the code.", "One guest photographs the check, and everyone else joins from their own phone and taps the items they had. BillTap does the math: tax, tip, and who owes whom."],
            ["Friends settle with each other.", "Whoever paid gets paid back through Venmo, Cash App or Zelle. No app to download, no account to create."],
            ["Then they rate the visit.", "Five empty stars, and the guest picks one. A low rating alerts your manager by email and text, often while that table is still in the room."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.06} className="h-full">
                <div className="rst-card h-full p-6">
                  <p className="font-display text-3xl" style={{ color: GOLD }}>{i + 1}</p>
                  <h3 className="mt-3 font-semibold text-lg" style={{ color: "#f5f5f4" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
        <Reveal delay={0.1}>
          <p className="mt-8 max-w-3xl text-base leading-relaxed" style={{ color: "rgba(245,245,244,.75)" }}>
            <span style={{ color: "#f5f5f4", fontWeight: 600 }}>What this means for your staff:</span>{" "}
            no more &ldquo;can you split this five ways?&rdquo; at 9pm on a Friday. One check, one card, and the table sorts it out on their phones.
          </p>
          <p className="mt-4 max-w-3xl text-base leading-relaxed" style={{ color: "rgba(245,245,244,.75)" }}>
            <span style={{ color: "#f5f5f4", fontWeight: 600 }}>Splitting is optional.</span>{" "}
            Guests who&apos;d rather pay the usual way just do. Your restaurant is paid through your own
            POS exactly as it is today; any paying back happens between friends, so there&apos;s no payment
            dispute for your manager to sort out.
          </p>
        </Reveal>
        <Reveal delay={0.12}>
          <div className="mt-8 rst-card p-6" role="img"
            aria-label="Payment flow: the table pays your POS as usual. Friends pay the person who paid back through Venmo, Cash App, Zelle or cash. BillTap only does the math.">
            <div className="grid sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 text-center text-sm">
              <div className="rounded-xl p-4" style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.1)" }}>
                <p className="font-semibold" style={{ color: "#f5f5f4" }}>Friends at the table</p>
                <p className="mt-1 font-light" style={{ color: "rgba(245,245,244,.6)" }}>See their share on BillTap</p>
              </div>
              <p aria-hidden="true" style={{ color: GOLD }}>Venmo · Cash App · Zelle · cash →</p>
              <div className="rounded-xl p-4" style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.1)" }}>
                <p className="font-semibold" style={{ color: "#f5f5f4" }}>The guest who paid</p>
                <p className="mt-1 font-light" style={{ color: "rgba(245,245,244,.6)" }}>Gets paid back</p>
              </div>
              <p aria-hidden="true" style={{ color: GOLD }}>one or several cards →</p>
              <div className="rounded-xl p-4" style={{ background: "rgba(240,180,41,.1)", border: "1px solid rgba(240,180,41,.35)" }}>
                <p className="font-semibold" style={{ color: "#f5f5f4" }}>Your POS</p>
                <p className="mt-1 font-light" style={{ color: "rgba(245,245,244,.6)" }}>Paid in full, as today</p>
              </div>
            </div>
            <p className="mt-4 text-xs text-center font-light" style={{ color: "rgba(245,245,244,.5)" }}>
              No money passes through BillTap. It only does the math.
            </p>
          </div>
        </Reveal>
        <Reveal delay={0.14}>
          <dl className="mt-6 grid sm:grid-cols-2 gap-4 max-w-4xl">
            <div>
              <dt className="font-semibold" style={{ color: "#f5f5f4" }}>Someone taps the wrong item?</dt>
              <dd className="mt-1 text-sm font-light leading-relaxed" style={{ color: "rgba(245,245,244,.62)" }}>
                They tap it again to take it back, and everyone&apos;s totals update live. Anything nobody claims
                shows as unclaimed, so the table can see what&apos;s left. Your server isn&apos;t involved.
              </dd>
            </div>
            <div>
              <dt className="font-semibold" style={{ color: "#f5f5f4" }}>A guest doesn&apos;t have a payment app?</dt>
              <dd className="mt-1 text-sm font-light leading-relaxed" style={{ color: "rgba(245,245,244,.62)" }}>
                They still see exactly what they owe and can pay their friend in cash. The split works without
                any payment app.
              </dd>
            </div>
          </dl>
        </Reveal>
      </section>
          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            What one unhappy regular costs you (calculator)
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── One recovered regular ── */}
      <section id="roi" className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>The math</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              A guest who leaves unhappy doesn&apos;t cost you one check. It costs you every visit after it.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
              BillTap costs $149 a month. Keeping one or two tables that would have walked out
              unhappy can bring in about that much in sales. Your actual return depends on your
              restaurant&apos;s margins and customer retention.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <RegularCalculator />
          </Reveal>
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            Everything BillTap does, in four parts
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Four pillars ────────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-28">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PILLARS.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.07} className="h-full">
              <article className="group h-full flex flex-col overflow-hidden rst-card">
                <div className="relative overflow-hidden" style={{ aspectRatio: "3 / 2" }}>
                  {/* Gradient sits underneath, so a failed image still looks composed. */}
                  <div className="absolute inset-0" aria-hidden="true"
                    style={{ background: `linear-gradient(150deg, ${p.tone}22 0%, rgba(11,11,13,.9) 70%)` }} />
                  <Img name={p.img} alt={p.alt}
                    className="rst-zoom absolute inset-0 w-full h-full object-cover" />
                  <div className="absolute inset-0" aria-hidden="true"
                    style={{ background: "linear-gradient(180deg, rgba(11,11,13,.1) 40%, rgba(11,11,13,.92) 100%)" }} />
                  <div className="absolute left-5 -bottom-5 w-10 h-10 rounded-xl flex items-center justify-center backdrop-blur-md"
                    style={{ background: `${p.tone}26`, border: `1px solid ${p.tone}55` }}>
                    <p.icon className="w-[18px] h-[18px]" style={{ color: p.tone }} aria-hidden="true" />
                  </div>
                </div>

                <div className="flex-1 p-6 pt-9">
                  <p className="rst-eyebrow mb-3" style={{ color: `${p.tone}cc` }}>{p.kicker}</p>
                  {/* h2, not h3: these are the page's top-level claims and sit
                      directly under the h1 with no intervening section heading. */}
                  <h2 className="font-display text-[1.4rem] leading-[1.12] tracking-[-0.005em]">{p.title}</h2>
                  <p className="mt-3 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>{p.desc}</p>
                </div>
              </article>
            </Reveal>
          ))}
        </div>

        {/* Trust strip — type on the ink, no frames. See BULLETS. */}
        <Reveal delay={0.1}>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-2xl overflow-hidden"
            style={{ background: "rgba(240,180,41,.16)", border: "1px solid rgba(240,180,41,.3)" }}>
            {BULLETS.map((b) => (
              <div key={b.title} className="p-5 flex flex-col justify-end" style={{ background: INK, minHeight: 148 }}>
                <b.icon className="w-4 h-4 mb-3" style={{ color: GOLD }} aria-hidden="true" />
                <p className="rst-eyebrow leading-normal" style={{ color: "#f5f5f4" }}>{b.title}</p>
                <p className="mt-2 text-xs font-light" style={{ color: "rgba(245,245,244,.55)" }}>{b.desc}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            The actual screens
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── What it actually looks like ──────────────────────
          The gap this closes: every claim above this point was a sentence over
          a photograph of somebody in a restaurant. An owner deciding on $149 a
          month had not, at any point on this page, been shown the product. */}
      <section id="product" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Start to finish</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            What your guest sees. What you get.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            Three screens, start to finish. These are the real ones, filled in with a
            sample restaurant — there is no customer account to screenshot yet, and
            this page is not going to invent one.
          </p>
        </Reveal>

        {/*
          A snap-scrolling row on a phone, three across from `sm` up.

          Stacked, these three frames were about 1,400px of scroll on a 390px
          screen — this section, added to shorten the page, was the longest
          thing on it. Swiping sideways through them costs one frame's height
          instead of three and is how somebody holds a phone anyway. The row is
          a real overflow container with snap points, not a carousel widget:
          no state, no library, no autoplay, and it degrades to a plain
          horizontal scroll if snap is unsupported.
        */}
        <div className="rst-rail mt-12 flex gap-6 overflow-x-auto sm:overflow-visible sm:grid sm:grid-cols-3 sm:gap-8">
          {/* 1 — the table tent */}
          <Reveal delay={0.05}>
            <PhoneFrame
              label="On the table"
              caption="A printed tent, included. The guest scans it with their own camera — no app, no download, nothing to install.">
              <div className="flex-1 flex flex-col items-center justify-center px-5 text-center">
                <p className="rst-eyebrow" style={{ color: GOLD }}>Scan to split</p>
                <div className="mt-4 p-2.5 rounded-xl" style={{ background: "#fff" }}>
                  {/* A real code, pointing at this page — scannable off the screen. */}
                  <QRCodeSVG value="https://billtap.app/restaurants" size={96} level="M" fgColor="#0b0b0d" />
                </div>
                <p className="mt-4 font-display text-[1.05rem] leading-tight" style={{ color: "#f5f5f4" }}>
                  {SAMPLE_RESTAURANT}
                </p>
                <p className="mt-1.5 text-[10px] font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                  Split the check · Pay your share
                </p>
              </div>
            </PhoneFrame>
          </Reveal>

          {/* 2 — the rating screen. Mirrors RatingCapture's "rate" phase. */}
          <Reveal delay={0.12}>
            <PhoneFrame
              label="After they pay"
              caption="One tap, every guest — not just the happy ones. Nothing is gated or hidden by rating.">
              <div className="flex-1 flex flex-col justify-center px-5 py-6 text-center">
                <p className="text-[15px] font-black" style={{ color: "#fff" }}>
                  How was {SAMPLE_RESTAURANT}?
                </p>
                <p className="mt-1.5 text-[11px]" style={{ color: "rgba(255,255,255,.55)" }}>Takes one tap.</p>
                <div className="mt-6 flex justify-center gap-1" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} className="w-[26px] h-[26px]"
                      style={{ color: n <= 5 ? GOLD : "rgba(255,255,255,.22)", fill: n <= 5 ? GOLD : "transparent" }} />
                  ))}
                </div>
                <div className="mt-7 py-3 rounded-2xl flex items-center justify-center gap-2"
                  style={{ background: GOLD, color: "#1a1200" }}>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="text-[12px] font-black">Review us on Google</span>
                </div>
                <p className="mt-4 text-[10px] leading-relaxed font-light" style={{ color: "rgba(255,255,255,.42)" }}>
                  Every guest reaches this button, whatever they rated.
                </p>
              </div>
            </PhoneFrame>
          </Reveal>

          {/* 3 — the alert. Mirrors the alert in worker/routes/rating-alert.js. */}
          <Reveal delay={0.19}>
            <PhoneFrame
              label="On your phone, by email and text"
              caption="A low rating emails and texts your manager right away, often while the guest is still sitting there — with the table number, so they know where to walk.">
              <div className="flex-1 flex flex-col justify-center px-4">
                <div className="rounded-2xl p-3.5 backdrop-blur-md"
                  style={{ background: "rgba(229,72,77,.13)", border: "1px solid rgba(229,72,77,.4)" }}>
                  <div className="flex items-center gap-1.5">
                    <Bell className="w-3 h-3" style={{ color: "#e5484d" }} aria-hidden="true" />
                    <span className="rst-eyebrow" style={{ color: "#e5484d", fontSize: 9 }}>BillTap · now</span>
                  </div>
                  <p className="mt-2.5 text-[12px] font-black leading-snug" style={{ color: "#fff" }}>
                    TABLE 12 — 2★ at {SAMPLE_RESTAURANT}
                  </p>
                  <p className="mt-2 text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,.72)" }}>
                    &ldquo;Waited 25 min for the mains and nobody checked on us.&rdquo;
                  </p>
                  <p className="mt-2 text-[10px]" style={{ color: "rgba(255,255,255,.45)" }}>
                    Reply: guest@example.com
                  </p>
                </div>
                <p className="mt-5 text-[10px] text-center leading-relaxed font-light"
                  style={{ color: "rgba(255,255,255,.4)" }}>
                  Email, the moment it lands. Often while the guest is still there.
                </p>
              </div>
            </PhoneFrame>
          </Reveal>
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            Your guest email list
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Your guest list is clean ──
          Every line is checked against the code (Oct 13):
          - Opt-in is an optional, empty "Offers from <restaurant>" email field
            in RatingCapture, with its own state. A reply address typed into a
            complaint is NOT added; only marketing_opt_in puts a guest on the
            list. (Before Oct 13 the two shared one field; see RatingCapture.)
          - GuestContact stores restaurant_id, email, opted_in and first_seen,
            and the audit log records the opt-in. No table code is stored, so
            the page does not claim one.
          - BillTap sends guests no email at all, so there is no unsubscribe
            link to promise; the owner's own email tool carries it.
          - CSV export is on /restaurant-dashboard. */}
      <section id="guest-list" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Consent, built in</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your guest list is clean. Here&apos;s why.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            Every contact on your BillTap list asked to be there.
          </p>
        </Reveal>
        <ul className="mt-10 grid sm:grid-cols-2 gap-4">
          {[
            ["Opt-in only.", "Guests type their email into an optional offers field themselves. It starts empty, it's never needed to pay or review, and nobody is added just for scanning or leaving a comment."],
            ["Email only.", "Guests sign up to hear from you by email. BillTap collects email consent only and never texts your guests, so the list was never built on texting consent."],
            ["Time-stamped.", "Each contact records which restaurant they opted in at and when. If anyone ever asks, you have the date."],
            ["Your list is yours.", "Export it as a spreadsheet any time. BillTap never sells it, shares it, or emails your guests itself. You send from your own email tool, with its own unsubscribe link."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.05} className="h-full">
                <div className="rst-card h-full p-6">
                  <h3 className="font-semibold text-lg" style={{ color: "#f5f5f4" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
        <Reveal delay={0.1}>
          <p className="mt-8 max-w-3xl text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
            <span style={{ color: "#f5f5f4", fontWeight: 600 }}>Why this matters:</span>{" "}
            texting a guest without proper written consent can cost $500 to $1,500 per message under the TCPA. Tools that collect phone numbers at checkout can leave that risk on you. BillTap was built by a compliance professional and asks guests for an email address only, never a number to text.
          </p>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            The monthly report
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The monthly report ───────────────────────────────
          The fourth pillar, shown instead of described. This mirrors the email
          worker/routes/monthly-report.js actually sends — same rows, same
          labels, same closing line — so a wording change there that made this
          wrong is a visible diff. The numbers are a sample restaurant's, labelled
          as such, for the reason given above #product: there is no customer
          account to show yet, and this page does not invent one. */}
      <section id="report" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>First of every month</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Your month, in one email.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
              No dashboard to log into. On the first of the month you get the numbers that
              matter — your rating, how many guests you asked, how many went on to Google,
              how many unhappy guests you heard from in time, and how big your guest list
              has grown. Walk into your next partner meeting already knowing.
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <figure>
              <div className="rounded-2xl p-5 sm:p-6" style={{ background: "#fff", color: "#111", boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)" }}>
                <div className="rounded-xl p-5 mb-4" style={{ background: "#111827" }}>
                  {/* The caption under this card was missed by an outside reviewer,
                      who read these as claimed results. The tag sits with the numbers. */}
                  <span className="float-right text-[10px] font-bold tracking-[.14em] px-2 py-0.5 rounded-full" style={{ background: "rgba(240,180,41,.18)", color: GOLD, border: "1px solid rgba(240,180,41,.4)" }}>SAMPLE</span>
                  <p className="text-[11px] uppercase tracking-[.12em]" style={{ color: GOLD }}>September</p>
                  <p className="mt-1 text-xl font-bold" style={{ color: "#fff" }}>{SAMPLE_RESTAURANT}</p>
                </div>
                <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                  <tbody>
                    {REPORT_SAMPLE.map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-2.5 pr-3" style={{ color: "#666", borderBottom: "1px solid #eee" }}>{k}</td>
                        <td className="py-2.5 text-right font-bold" style={{ borderBottom: "1px solid #eee" }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4 text-xs leading-relaxed" style={{ color: "#888" }}>
                  3 unhappy guests reached you the moment they rated, while there was still time to make it right.
                </p>
              </div>
              <figcaption className="mt-3 text-xs text-center font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                Sample report for a sample restaurant — illustrative numbers, not a customer&apos;s results.
              </figcaption>
            </figure>
          </Reveal>
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            The problems it does and doesn&apos;t solve
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── What keeps owners up at night ─────────────────────
          Three of the pains owners and GMs name most, and only the three this
          product actually touches. Staffing is framed as consistency, not
          hiring: BillTap detects inconsistent service, it does not fix the
          labor market, and the card says so. Costs and traffic are left off
          on purpose rather than promised indirectly. */}
      <section id="pains" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>What keeps owners and GMs up at night</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            When a guest has a bad experience during a busy shift, how do you find out?
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            And is there still time to fix it before they leave? For most rooms the honest answer is
            &ldquo;a review, days later.&rdquo; That&apos;s the gap BillTap closes.
          </p>
        </Reveal>
        <div className="mt-10 grid md:grid-cols-3 gap-4">
          {[
            {
              tone: "#e5484d",
              pain: "\u201cHow many will tell the internet before they tell me?\u201d",
              title: "Unhappy guests and bad reviews",
              fix: "A low rating alerts your manager with the table and what went wrong, often while the guest is still there. Every guest still gets the same Google button: no gating, just a chance to make it right first.",
              proof: "Real-time alert · \u201cI\u2019m handling it\u201d · recovery outcome",
            },
            {
              tone: GOLD,
              pain: "\u201cI can\u2019t fix a problem I don\u2019t know about.\u201d",
              title: "Finding out too late",
              fix: "Every alert, every recovery and every guest\u2019s pick of what went wrong adds up. Your dashboard and monthly report show the top problems, your recovery rate, and the day and shift where things go wrong most.",
              proof: "Top problems · recovery rate · most affected shift",
            },
            {
              tone: "#3b82f6",
              pain: "\u201cI can\u2019t be everywhere, and my team isn\u2019t consistent.\u201d",
              title: "Inconsistent service",
              fix: "BillTap won\u2019t hire or train your staff. It will tell you when service slips on a night you\u2019re not on the floor, and which shift keeps slipping, so you know where to put your best people.",
              proof: "Alerts when you\u2019re off the floor · patterns by shift",
            },
          ].map((c, i) => (
            <Reveal key={c.title} delay={0.05 * (i + 1)} className="h-full">
              <div className="h-full p-7 rounded-2xl flex flex-col" style={{ background: "rgba(255,255,255,.03)", border: `1px solid ${c.tone}55` }}>
                <p className="font-display text-[1.15rem] leading-snug italic" style={{ color: "rgba(245,245,244,.85)" }}>{c.pain}</p>
                <h3 className="mt-5 rst-eyebrow" style={{ color: c.tone }}>{c.title}</h3>
                <p className="mt-3 text-sm leading-relaxed font-light flex-1" style={{ color: "rgba(245,245,244,.7)" }}>{c.fix}</p>
                <p className="mt-5 pt-4 text-xs font-semibold" style={{ color: "rgba(245,245,244,.55)", borderTop: "1px solid rgba(255,255,255,.08)" }}>{c.proof}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            How it compounds over time
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The flywheel ── */}
      <section id="flywheel" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>The BillTap flywheel</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Every guest makes the next one better.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
              Happy guests build your reputation on Google. Unhappy guests reach your manager
              while they&apos;re still there, and every recovery is recorded. Over a month that
              becomes a clear picture of what keeps going wrong and when, so you fix the cause,
              not just the table. A better room earns more reviews and more return visits,
              and the loop goes round again.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <Flywheel />
          </Reveal>
        </div>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            New restaurant, or one that&apos;s struggling
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Openers and strugglers ───────────────────────────
          The two moments an owner feels Google most: a new place with no
          reviews, and an established one watching its rating slide. The 50 is
          a goal an owner sets, not a result BillTap claims. */}
      <section id="stage" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Wherever you are right now</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your Google listing decides who walks in.
          </h2>
        </Reveal>
        <div className="mt-10 grid md:grid-cols-2 gap-4">
          {[
            {
              tone: "#30a46c",
              kicker: "Just opened?",
              title: "Get to your first 50 reviews faster.",
              body: "A new place with a handful of reviews looks like a gamble next to the one down the street with hundreds. Every guest you serve is a chance at a review — BillTap asks every one of them, from your first night, with one tap to your listing. No waiting for regulars to remember.",
              points: ["Ask every guest from day one", "Catch opening-week hiccups before they're posted", "Start your guest list before your first slow week"],
            },
            {
              tone: "#e5484d",
              kicker: "Rating slipping?",
              title: "Find out what's wrong while you can still fix it.",
              body: "A few bad nights can drag a rating down fast, and the guests who post them usually never said a word in the room. BillTap emails and texts you the moment someone rates you low — with the table — so a manager can walk over tonight, not answer a review next week.",
              points: ["Hear the complaint in the room, not online", "More of your happy guests reviewing, too", "See your monthly average move in one email"],
            },
          ].map((c, i) => (
            <Reveal key={c.kicker} delay={0.05 * (i + 1)}>
              <div className="h-full p-7 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: `1px solid ${c.tone}40` }}>
                <p className="rst-eyebrow" style={{ color: c.tone }}>{c.kicker}</p>
                <h3 className="mt-3 font-display text-[1.6rem] leading-tight">{c.title}</h3>
                <p className="mt-4 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.66)" }}>{c.body}</p>
                <ul className="mt-5 space-y-2.5">
                  {c.points.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
                      <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: c.tone }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
      </section>


          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            Your first 30 days
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── The first 30 days ── */}
      <section id="first-30-days" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>What happens in the first 30 days</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            No vague promises. Here&apos;s the month.
          </h2>
        </Reveal>
        <Reveal delay={0.06}>
          <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FIRST_30.map(([t, d]) => (
              <li key={t} className="p-5 rounded-2xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)" }}>
                <p className="text-xs font-bold" style={{ color: GOLD }}>{t}</p>
                <p className="mt-2 text-sm font-light leading-relaxed" style={{ color: "rgba(245,245,244,.75)" }}>{d}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            Getting guests to actually use it
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Getting guests to use it ──
          The biggest risk an outside reviewer named: tents nobody scans. Every
          step here is something the product supports today — printed tents,
          the dashboard's "Send a test alert" (sendTestAlert), and the rate-only
          code at /r/<slug>/rate for counters. Nothing here is a measured rate. */}
      <section id="adoption" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>The part that decides whether it works</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Getting guests to actually use it
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
            A table tent nobody scans catches nothing. Four things make the difference, and none of them slow service down.
          </p>
        </Reveal>
        <ol className="mt-10 grid sm:grid-cols-2 gap-4">
          {[
            ["Put the code where the check lands.", "On the table, facing the guest, next to where your server drops the check. Not by the salt, not behind the menu stand. We bring the printed tents."],
            ["Give your server one line.", "\u201cIf you're splitting, scan this, it does the math.\u201d Said once, when the check drops. That's the whole script, and it's optional."],
            ["Counter service? Use the rate-only code.", "No check to split, so guests get a one-scan rating instead. Put it where the meal ends: the cup, the bag, the order-number card. Not at the register."],
            ["Test it before your first shift.", "Your dashboard has a \u201cSend a test alert\u201d button. Press it with your manager watching, so the first real alert isn't the first one they've ever seen."],
          ].map(([title, desc], i) => (
            <li key={title} className="h-full">
              <Reveal delay={i * 0.05} className="h-full">
                <div className="rst-card h-full p-6">
                  <h3 className="font-semibold text-lg" style={{ color: "#f5f5f4" }}>{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>{desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            For GMs and for owners
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── GM view / Owner view ── */}
      <section id="roles" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Who it&apos;s for</p>
          <h2 className="font-display mb-8" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            Your GM runs the floor. You run the business. It works for both.
          </h2>
          <RoleTabs />
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            BillTap compared with the alternatives
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Comparison ── */}
      <section id="compare" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <Reveal>
          <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>BillTap vs. typical review tools</p>
          <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
            They collect reviews. BillTap saves the table.
          </h2>
        </Reveal>
        <Reveal delay={0.06}>
          <div className="mt-10 overflow-x-auto rounded-2xl" style={{ border: "1px solid rgba(255,255,255,.08)" }}>
            <table className="w-full text-sm text-left min-w-[520px]">
              <thead>
                <tr style={{ background: "rgba(255,255,255,.04)" }}>
                  <th scope="col" className="p-4 font-semibold"><span className="sr-only">Feature</span></th>
                  <th scope="col" className="p-4 font-semibold" style={{ color: "rgba(245,245,244,.6)" }}>Typical review tools</th>
                  <th scope="col" className="p-4 font-semibold" style={{ color: GOLD }}>BillTap</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([f, them, us]) => (
                  <tr key={f} style={{ borderTop: "1px solid rgba(255,255,255,.07)" }}>
                    <th scope="row" className="p-4 font-light" style={{ color: "rgba(245,245,244,.85)" }}>{f}</th>
                    <td className="p-4 font-light" style={{ color: "rgba(245,245,244,.55)" }}>{them}</td>
                    <td className="p-4 font-semibold" style={{ color: "#f5f5f4" }}>{us}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </section>

          </div>
        </details>
        <details className="rst-card mb-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
            A night without BillTap, and with it
            <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
          </summary>
          <div className="pt-2">
      {/* ── Without / With ──────────────────────────────────── */}
      <section className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-20 sm:pb-28">
        <div className="grid lg:grid-cols-3 gap-6">
          <Reveal>
            <div className="relative h-full overflow-hidden rst-card">
              <Img name="strip-setup" alt="" to={0.16}
                className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" aria-hidden="true"
                style={{ background: "linear-gradient(180deg, rgba(11,11,13,.82) 0%, rgba(11,11,13,.97) 70%)" }} />
              <div className="relative p-7">
                <h3 className="font-display text-2xl" style={{ color: GOLD }}>Perfect for</h3>
                <ul className="mt-5 space-y-2.5">
                  {PERFECT_FOR.map((t) => (
                    <li key={t} className="text-sm font-light" style={{ color: "rgba(245,245,244,.8)" }}>{t}</li>
                  ))}
                </ul>
                <hr className="rst-rule my-6" />
                <p className="text-sm leading-relaxed font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                  Built for independent restaurants that want more repeat customers
                  without changing their POS.
                </p>
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.08} className="lg:col-span-2">
            <div className="h-full grid sm:grid-cols-2 gap-4">
              <div className="p-7 rounded-2xl" style={{ background: "rgba(229,72,77,.06)", border: "1px solid rgba(229,72,77,.22)" }}>
                <h3 className="rst-eyebrow" style={{ color: "#e5484d" }}>Without BillTap</h3>
                <ul className="mt-5 space-y-3">
                  {WITHOUT.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.72)" }}>
                      <X className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#e5484d" }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-7 rounded-2xl" style={{ background: "rgba(48,164,108,.07)", border: "1px solid rgba(48,164,108,.25)" }}>
                <h3 className="rst-eyebrow" style={{ color: "#30a46c" }}>With BillTap</h3>
                <ul className="mt-5 space-y-3">
                  {WITH.map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
                      <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#30a46c" }} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

          </div>
        </details>
      </section>

      {/* ── More detail, folded ──────────────────────────────
          Table turns and Financial Intelligence are real, but secondary to
          guest recovery; folded so the main story reads in one pass. Opens
          itself when linked to #turns or #finances (blog posts link #turns). */}
      <section id="more" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>If you want the detail</p>
        {[
          { key: "turns", label: "Faster table turns, and the calculator", body: (
<section id="turns" className="px-6 pb-8">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-start">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>Turn tables faster</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              The meal is over. The table isn&apos;t.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
              The slowest part of a table is the end. Flag the server. Wait for the check.
              Work out who had what. Wait for the cards. Wait to sign. Meanwhile your
              host is quoting a wait to the party at the door.
            </p>
            <ul className="mt-6 space-y-3">
              {[
                "Guests split on their own phones the moment they're ready — no waiting to be noticed",
                "No server standing at the table doing math on six cards",
                "Your servers are back on the floor, not stuck at the terminal",
                "The table clears sooner, and the next party sits sooner",
              ].map((t) => (
                <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "rgba(245,245,244,.85)" }}>
                  <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#30a46c" }} aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm font-light" style={{ color: "rgba(245,245,244,.5)" }}>
              Counter service already turns on its own — there, BillTap is about the reviews.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <TurnCalculator />
          </Reveal>
        </div>
      </section>
          ) },
          { key: "finances", label: "Optional add-on: Financial Intelligence (your P&L, read for you)", body: (
<section id="finances" className="px-6 pb-8">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: GOLD }}>New · Financial Intelligence</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Your P&amp;L, read for you.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "rgba(245,245,244,.62)" }}>
              Drop in last month&apos;s P&amp;L and get back the numbers that decide whether the month
              worked — prime cost, labor and margin — without retyping a spreadsheet. Then see them
              beside your guest ratings for the same month, so the money and the dining room are on
              one page.
            </p>
            <ol className="mt-8 space-y-5">
              {FINANCE_STEPS.map((s, i) => (
                <li key={s.t} className="flex gap-4">
                  <span className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold"
                    style={{ background: "rgba(240,180,41,.14)", color: GOLD }}>{i + 1}</span>
                  <div>
                    <p className="font-semibold" style={{ color: "#f5f5f4" }}>{s.t}</p>
                    <p className="mt-1 text-sm font-light leading-relaxed" style={{ color: "rgba(245,245,244,.62)" }}>{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-7 text-xs font-light leading-relaxed" style={{ color: "rgba(245,245,244,.6)" }}>
              Your files stay private to your account and the originals are deleted after 90 days.
              The AI never does the sums — every ratio is calculated from figures you confirmed.
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <figure>
              <div className="rounded-2xl p-5 sm:p-6" style={{ background: "#fff", color: "#111", boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)" }}>
                <div className="rounded-xl p-5 mb-4" style={{ background: "#111827" }}>
                  <span className="float-right text-[10px] font-bold tracking-[.14em] px-2 py-0.5 rounded-full" style={{ background: "rgba(240,180,41,.18)", color: GOLD, border: "1px solid rgba(240,180,41,.4)" }}>SAMPLE</span>
                  <p className="text-[11px] uppercase tracking-[.12em]" style={{ color: GOLD }}>September · Finances</p>
                  <p className="mt-1 text-xl font-bold" style={{ color: "#fff" }}>{SAMPLE_RESTAURANT}</p>
                </div>
                <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                  <tbody>
                    {FINANCE_SAMPLE.map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-2.5 pr-3" style={{ color: "#666", borderBottom: "1px solid #eee" }}>{k}</td>
                        <td className="py-2.5 text-right font-bold" style={{ borderBottom: "1px solid #eee" }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4 text-xs leading-relaxed" style={{ color: "#888" }}>
                  In the same month, your average rating was 4.6 and three unhappy guests reached a manager in time.
                </p>
              </div>
              <figcaption className="mt-3 text-xs text-center font-light" style={{ color: "rgba(245,245,244,.6)" }}>
                Sample month for a sample restaurant — illustrative numbers, not a customer&apos;s results.
              </figcaption>
            </figure>
          </Reveal>
        </div>
      </section>
          ) },
        ].map(({ key, label, body }) => (
          <details key={key} className="rst-card mb-4 group">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "#f5f5f4" }}>
              {label}
              <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: GOLD }} aria-hidden="true" />
            </summary>
            <div className="pt-6">{body}</div>
          </details>
        ))}
      </section>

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
            style={{ color: "#f5f5f4", border: "1px solid rgba(245,245,244,.28)" }}>
            See it with your name on it
          </button>
        </div>
        <a href="tel:+17028440938" className="mt-5 inline-flex items-center gap-2 text-sm font-medium" style={{ color: "rgba(245,245,244,.82)" }}>
          <Phone className="w-3.5 h-3.5" style={{ color: GOLD }} aria-hidden="true" />
          Call the founder: (702) 844-0938
        </a>
        <p className="mt-3 text-sm" style={{ color: "rgba(245,245,244,.6)" }}>$149 a month · 30-day free trial · No credit card required</p>
        <SelfServeLink className="mt-2" />
      </section>

      {/* ── Footer ────────────────────────────────────── */}
      <footer style={{ borderTop: "1px solid rgba(255,255,255,.07)" }}>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12">
          <p className="font-display text-2xl" style={{ color: GOLD }}>
            Every guest asked. Every unhappy one heard first.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
            <p className="text-sm font-light" style={{ color: "rgba(245,245,244,.6)" }}>© {new Date().getFullYear()} BillTap</p>
            <div className="flex gap-6 text-sm">
              <Link to="/split-bills" style={{ color: "rgba(245,245,244,.58)" }}>Split a bill</Link>
              <Link to="/privacy" style={{ color: "rgba(245,245,244,.58)" }}>Privacy</Link>
              <Link to="/terms" style={{ color: "rgba(245,245,244,.58)" }}>Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
