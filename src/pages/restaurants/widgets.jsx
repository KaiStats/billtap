/**
 * Small interactive pieces used across the /restaurants page.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { useState, useEffect } from "react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Check,
} from "lucide-react";
import { isSnapshotBoot } from "@/lib/lazyPage";
import { art, artSrcSet, artSizes } from "@/lib/restaurant-assets";
import { GOLD, INK, ROLES, DEMO_STEPS } from "./content";


/**
 * The table-turn argument, as arithmetic on the owner's own numbers.
 *
 * Nothing here is a BillTap measurement — the guard in src/csp.test.mjs
 * exists because this page once shipped an invented "30 sec" stat. Every
 * input is the operator's, including the minutes saved, which is labelled as
 * their estimate. The math only counts turns while there is a wait at the
 * door: freed minutes at an empty table earn nothing, and the copy says so.
 */
export function TurnCalculator() {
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
    <div className="rounded-2xl p-6 sm:p-8" style={{ background: "var(--card-fill)", border: "1px solid rgba(240,180,41,.25)" }}>
      <div className="grid sm:grid-cols-2 gap-4">
        {fields.map(([k, label]) => (
          <label key={k} className="block text-sm font-light" style={{ color: "var(--text-secondary)" }}>
            {label}
            <input type="number" inputMode="decimal" min="0" value={v[k]} onChange={num(k)}
              className="mt-1.5 w-full rounded-lg px-3 py-2.5 text-base font-semibold"
              style={{ background: "var(--card-edge)", border: "1px solid var(--card-edge)", color: "var(--text-primary)" }} />
          </label>
        ))}
      </div>
      <div className="mt-6 pt-6 grid grid-cols-3 gap-3 text-center" style={{ borderTop: "1px solid var(--card-edge)" }} aria-live="polite">
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: "var(--notice-text)" }}>{extraTurns.toFixed(1)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>extra tables seated a night</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: "var(--notice-text)" }}>{money(perNight)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>a busy night</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: "var(--notice-text)" }}>{money(perMonth)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>a month, vs. $149</p>
        </div>
      </div>
      <p className="mt-5 text-center text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
        {perNight > 0
          ? perMonth >= 149
            ? `On these numbers, BillTap's $149 is covered by ${Math.max(1, Math.ceil(149 / perNight))} busy night${Math.ceil(149 / perNight) > 1 ? "s" : ""} a month — about ${Math.floor(perMonth / 149)}× what it costs.`
            : "On these numbers the turns alone don't cover $149 — the reviews and the alerts have to."
          : "Enter your numbers to see the payback."}
      </p>
      <p className="mt-3 text-xs leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
        A projection from your numbers, not a BillTap result — we haven&apos;t timed your room. Only the hours with guests
        waiting count; a minute freed at an empty table earns nothing.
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
export function RegularCalculator() {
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
    <div className="rounded-2xl p-6 sm:p-8" style={{ background: "var(--card-fill)", border: "1px solid rgba(240,180,41,.25)" }}>
      <p className="font-display text-2xl leading-snug">How much is one recovered regular worth to you?</p>
      <div className="mt-5 grid sm:grid-cols-2 gap-4">
        {fields.map(([k, label]) => (
          <label key={k} className="block text-sm font-light" style={{ color: "var(--text-secondary)" }}>
            {label}
            <input type="number" inputMode="decimal" min="0" value={v[k]} onChange={num(k)}
              className="mt-1.5 w-full rounded-lg px-3 py-2.5 text-base font-semibold"
              style={{ background: "var(--card-edge)", border: "1px solid var(--card-edge)", color: "var(--text-primary)" }} />
          </label>
        ))}
      </div>
      <div className="mt-6 pt-6 grid grid-cols-2 gap-3 text-center" style={{ borderTop: "1px solid var(--card-edge)" }} aria-live="polite">
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: "var(--notice-text)" }}>{money(perYear)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>one regular, per year</p>
        </div>
        <div>
          <p className="text-2xl sm:text-3xl font-bold" style={{ color: "var(--notice-text)" }}>{money(perYear * 52 / 2)}</p>
          <p className="mt-1 text-xs font-light" style={{ color: "var(--text-tertiary)" }}>first year, saving one a week</p>
        </div>
      </div>
      <p className="mt-5 text-center text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
        {perYear > 0
          ? perYear >= 149 * 12
            ? `BillTap costs $1,788 a year. Keeping one regular who would have walked covers it.`
            : `BillTap costs $1,788 a year — about ${Math.ceil(1788 / perYear)} kept regulars on these numbers.`
          : "Enter your numbers to see what a regular is worth."}
      </p>
      <p className="mt-3 text-xs leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
        A projection from your numbers, not a BillTap result. &ldquo;One a week&rdquo; counts each regular only from the week you keep
        them, so it&apos;s half of 52 full years. We won&apos;t promise how many you&apos;ll keep — your dashboard will show you.
      </p>
    </div>
  );
}

export function RoleTabs() {
  const [role, setRole] = useState("gm");
  const r = ROLES[role];
  return (
    <div>
      <div role="tablist" aria-label="Who's reading" className="inline-flex p-1 rounded-full" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
        {Object.entries(ROLES).map(([k, x]) => (
          <button key={k} type="button" role="tab" aria-selected={role === k} onClick={() => setRole(k)}
            className="px-5 py-2 rounded-full text-sm font-semibold transition-colors"
            style={role === k ? { background: GOLD, color: INK } : { color: "var(--text-secondary)" }}>
            {x.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="mt-6 p-7 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
        <h3 className="font-display text-2xl">{r.title}</h3>
        <ul className="mt-5 grid sm:grid-cols-2 gap-3">
          {r.points.map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-primary)" }}>
              <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function DemoLoop() {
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
      <div className="mx-auto w-[240px] rounded-[2.2rem] p-3" style={{ background: "#1a1a1d", border: "1px solid var(--card-edge)" }}>
        <div className={`rounded-[1.7rem] min-h-[380px] p-5 flex flex-col justify-center text-center ${i === 3 ? "rst-ink" : ""}`} style={{ background: i === 3 ? "#2a1214" : "#f5f5f4", color: i === 3 ? "#fff" : INK, transition: "background .4s" }}>
          <motion.div key={i} initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
            <p className="text-xs font-bold uppercase tracking-[.14em]" style={{ color: i === 3 ? "var(--error-text)" : "#5c3a05" }}>{step.label}</p>
            <p className="mt-3 text-xl font-bold leading-tight">{step.title}</p>
            {i === 2 && <p className="mt-4 text-3xl" style={{ color: GOLD }} aria-hidden="true">★★★★★</p>}
            <p className="mt-4 text-sm leading-relaxed opacity-75">{step.body}</p>
          </motion.div>
        </div>
      </div>
      <ol className="space-y-3">
        {DEMO_STEPS.map((d, n) => (
          <li key={d.label}>
            {/* data-no-constraint: the app caps buttons at 40px tall on a
                desktop, which cut this two-line card in half and left its
                second line hanging outside the border. */}
            <button data-no-constraint onClick={() => setI(n)} className="w-full text-left p-4 rounded-xl transition-colors"
              style={{ background: n === i ? "rgba(240,180,41,.1)" : "transparent", border: `1px solid ${n === i ? "rgba(240,180,41,.35)" : "var(--card-edge)"}` }}>
              <span className="font-semibold">{d.title}</span>
              <span className="block text-sm font-light mt-1" style={{ color: "var(--text-secondary)" }}>{d.body}</span>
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
export function FlyNode({ children, tone = "var(--card-edge)", strong = false }) {
  return (
    <div className="px-4 py-3 rounded-xl text-center text-sm font-bold tracking-wide uppercase"
      style={{
        background: strong ? "rgba(240,180,41,.12)" : "var(--card-fill)",
        border: `1px solid ${tone}`,
        color: "var(--text-primary)",
      }}>
      {children}
    </div>
  );
}

export function FlyArrow() {
  return <div className="flex justify-center py-1.5" aria-hidden="true" style={{ color: "var(--text-tertiary)" }}>↓</div>;
}

export function Flywheel() {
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
          <p className="mt-2 text-[11px] leading-snug text-center font-light" style={{ color: "var(--text-tertiary)" }}>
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
      <p className="mt-2 text-center text-xs font-light" style={{ color: "var(--text-tertiary)" }} aria-hidden="true">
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
export function Img({ name, alt, className = "", to = 1, eager = false, position = "center" }) {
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
export function PhoneFrame({ label, caption, children }) {
  return (
    <div className="flex flex-col">
      {/* Clamped rather than fixed: three of these stack vertically on a phone,
          and at a fixed 250px that was most of a screen each — the section
          meant to shorten this page would have been the longest thing on it. */}
      <div className="mx-auto w-full" style={{ maxWidth: "clamp(186px, 56vw, 244px)" }}>
        <div className="rounded-[2.1rem] p-2.5"
          style={{
            background: "#000",
            border: "1px solid var(--card-edge)",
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
      <p className="rst-eyebrow mt-6 text-center" style={{ color: "var(--notice-text)" }}>{label}</p>
      <p className="mt-2.5 text-sm text-center leading-relaxed font-light"
        style={{ color: "var(--text-secondary)" }}>{caption}</p>
    </div>
  );
}

/** @param {{ children?: any, delay?: any, className?: any, [key: string]: any }} props */
export function Reveal({ children, delay = 0, className = "" }) {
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
export function SelfServeLink({ className = "" }) {
  return (
    <p className={`text-sm ${className}`} style={{ color: "var(--text-secondary)" }}>
      Rather not wait for a call?{" "}
      <Link to="/login?next=/restaurant-dashboard" className="underline underline-offset-4" style={{ color: "var(--notice-text)" }}>
        Set it up yourself now
      </Link>
    </p>
  );
}
