/**
 * Copy and sample data for the /restaurants page.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { BarChart3, Bell, Clock, Cpu, Mail, Smartphone, Star, ThumbsUp, Zap } from "lucide-react";
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const GOLD = "#f0b429";
export const INK = "#0b0b0d";

export const PILLARS = [
  {
    icon: Bell,
    tone: "var(--error-text)",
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
    tone: "var(--notice-text)",
    img: "pillar-reviews",
    alt: "A guest's hand tapping a star rating on their phone over a table set with dessert and wine.",
    kicker: "Genuine, never gated",
    title: "More genuine Google reviews",
    desc: "Every guest gets a one-tap route to your listing the moment they finish — happy or not. No staff asking.",
  },
  {
    icon: Mail,
    tone: "var(--money-owed)",
    img: "pillar-list",
    alt: "A long communal table full of guests dining together by candlelight.",
    kicker: "Every service",
    title: "Build a customer list every night",
    desc: "Guests opt in at checkout. Those emails become your list — for promos, events, and bringing them back.",
  },
  {
    icon: BarChart3,
    tone: "hsl(var(--info-muted-foreground))",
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
export const BULLETS = [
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

export const PERFECT_FOR = [
  "Steakhouses", "Mexican Restaurants", "Sushi", "BBQ",
  "Breweries", "Sports Bars", "Family Restaurants",
  "Coffee Shops", "Fast Casual", "Bakeries & Delis",
];

export const WITHOUT = ["Tables stuck waiting on the check", "Missed reviews", "Lost customer emails", "Surprise 1-star reviews", "No guest insights", "Harder to grow"];
export const WITH = ["Faster check-out, faster turns", "More Google reviews", "Build your customer list", "Instant bad-experience alerts", "Know your numbers", "More repeat customers"];

/**
 * The rows of the sample monthly report, in the order and wording
 * worker/routes/monthly-report.js sends them. Pairs rather than `{ n, l }`
 * stat objects: these are an illustration of an email, not claims about
 * BillTap's performance, and the no-invented-metrics guard in
 * src/csp.test.mjs is aimed at the stat blocks.
 */
export const REPORT_SAMPLE = [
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
export const FAQ = [
  {
    q: "Does BillTap replace my POS?",
    a: "No. BillTap runs alongside whatever you already use — Toast, Clover, Square, anything. There's no integration, no new hardware, and no changes to how your kitchen or servers ring in orders.",
  },
  {
    q: "What does my staff have to do differently?",
    a: 'Nothing. Guests who want to scan the table tent, split on their own phones, and rate their visit. Anyone who would rather pay the usual way still can: BillTap is an option for your guests, not a replacement for your servers. The only "new" step is putting a table tent out, and we send you those.',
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
    q: "Does this actually help us turn tables faster?",
    a: "At a table-service restaurant, yes — here's how. The slowest stretch of a table is usually the end: guests wait to flag the server, wait for the check, work out who owes what, wait for cards to be run, and wait again to sign. With BillTap they split on their own phones the moment they're ready, so the check doesn't sit on the table and nobody holds the server up doing math. How many minutes that frees depends on your room, so we won't quote you a number we haven't timed — the calculator on this page runs it on yours. It matters most on a busy night with a wait at the door. Counter service already turns on its own, so there it's all about the reviews.",
  },
  {
    q: "Where do the reviews actually go?",
    a: "Straight to your Google Business Profile — the same place customers already look you up. Every guest gets a one-tap link the moment they finish — not just the happy ones.",
  },
  {
    q: "What happens if a guest leaves a bad rating?",
    a: "Every guest gets the same Google link — nothing is gated or hidden by rating. A low rating instead emails you right away, often while the guest is still there, so a manager can walk over and make it right in person.",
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
    a: "No. Your POS takes payment exactly as it does today, and the money goes straight to you. BillTap splits the bill between the guests and lets them pay each other back. That's why it needs no POS integration and takes no cut.",
  },
  {
    q: "Can I text the guests on my list?",
    a: "Not through BillTap. The list is built on email consent: guests type their email into an optional offers field. If texting is ever added, it will have its own separate opt-in, and email consent will never be reused for texts.",
  },
];

export const FIRST_30 = [
  ["Days 1–3", "Table tents arrive. You put them on tables. Service doesn't change; one optional line when the check drops helps (see below)."],
  ["Days 4–14", "Ratings start coming in. A low one alerts your manager with the table and what went wrong, often while the guest is still there."],
  ["Days 15–30", "Your dashboard shows your recovery rate, the problems that keep coming up, and the guests who tapped through to Google."],
  ["Day 30", "You keep it because it's working, or you cancel. No contract, no hardware to send back."],
];

export const ROLES = {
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

/**
 * Against the category, never a named competitor: a claim about a specific
 * product's price or features goes stale the day they change it. The named
 * comparison lives in /blog/podium-alternative.
 */
export const COMPARE = [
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
export const DEMO_STEPS = [
  { label: "1 · Scan", title: "Guest scans the table tent", body: "No app. The check opens on their phone." },
  { label: "2 · Split", title: "Everyone pays their share", body: "They split and settle the moment they're ready — no waiting on the folder." },
  { label: "3 · Rate", title: "One tap: how was it?", body: "Every guest gets the same one-tap route to your Google listing." },
  { label: "4 · Recover", title: "Your manager gets a recovery alert", body: "Table 12 — 2★ — \u201cWaited 25 minutes for mains.\u201d A manager walks over while the guest is still there." },
];

/**
 * The name used in every mocked screen below.
 *
 * The reference account, not a real restaurant. Naming a real business in a
 * product shot on a sales page is the same mistake the proof section was torn
 * out for — see the comment above #proof — and it is worse here, because a
 * screenshot reads as evidence rather than as an example. Kept as one constant
 * so it cannot drift back into a real name in one frame and not the others.
 */
export const SAMPLE_RESTAURANT = "The Test Kitchen";

/**
 * Financial Intelligence, as sold. Prices come from TIERS in shared/finance.js;
 * if those change, this changes with them. Every row of the sample is the
 * output of shared/finance.js ratios on the sample month below, labelled as a
 * sample, for the same reason the report above is.
 */
export const PLANS = [
  { id: "guest_recovery", name: "Guest Recovery", price: 149, desc: "Real-time unhappy-guest alerts, Google reviews from every guest, the guest list and the monthly report." },
  { id: "finance", name: "Financial Intelligence", price: 249, desc: "Upload your P&L, payroll or bank file. Confirm the figures; get prime cost, labor and margin every month." },
  { id: "platform", name: "Full platform", price: 349, desc: "Guest Recovery and Financial Intelligence on one dashboard, with your money and your guest ratings set side by side each month.", best: true },
];

export const FINANCE_SAMPLE = [
  ["Revenue", "$182,400"],
  ["Prime cost", "61.2% of sales"],
  ["Labor", "29.8% of sales"],
  ["Net margin", "8.4%"],
];

export const FINANCE_STEPS = [
  { t: "Upload", d: "A month's P&L, payroll report or bank export — PDF, CSV or Excel. Several files for one month are fine." },
  { t: "Confirm", d: "BillTap's AI reads it into a draft. You check the figures and confirm. Nothing counts until you do." },
  { t: "See it", d: "Prime cost, labor and margin, month over month, next to your guest ratings — and in your first-of-the-month email." },
];
