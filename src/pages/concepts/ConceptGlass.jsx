/**
 * Concept D — Glass (internal prototype, Dec 2026).
 *
 * Kai's reference: an airy, frosted money app on a soft sky. A glass balance
 * card with an iridescent ribbon, pill actions and a black round "+", a white
 * activity sheet, a tick-bar and a wave chart with dark pills, and groups as a
 * fanned stack of glass cards. This is BillTap's own version of that idea: no
 * borrowed names or logos, original sky and ribbon art (concept-d.css, inline
 * SVG), and BillTap's words for BillTap's money (what comes back, what you owe).
 *
 * Phone: three views (Home, Insights, Groups) under a five-tab bar. Tablet and
 * desktop: one composed page with a floating glass pill nav.
 *
 * Real data through ./kit.jsx and shared/; nothing here writes, and no button
 * here records a payment: Settle up only opens the screen where you choose to.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowDownLeft, ArrowUpRight, Bell, ChevronDown, Eye, EyeOff, Home as HomeIcon, LineChart, MoreHorizontal,
  Plus, ScanLine, Search, SlidersHorizontal, UserRound, UserPlus, Users, Wallet, ReceiptText,
} from "lucide-react";
import Seo from "@/components/Seo";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { Avatar } from "@/components/groups/ui";
import { CAT_ICON, KIND_ICON, KIND_LABEL, byDay, money, shortDate, useConceptData } from "./kit";
import "./concept-d.css";

const HIDDEN = "••••••";

/** The iridescent ribbon: soft pastel bands, blurred. Original art, inline. */
function Ribbon({ className = "", id }) {
  return (
    <svg viewBox="0 0 320 220" className={`d-ribbon ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-a`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#ffd1a8" />
          <stop offset="0.45" stopColor="#f7a8cf" />
          <stop offset="1" stopColor="#c9b8ff" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#bfeedd" />
          <stop offset="0.5" stopColor="#fbe4a6" />
          <stop offset="1" stopColor="#f6a6c4" />
        </linearGradient>
        <filter id={`${id}-blur`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
        <filter id={`${id}-soft`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>
      <g filter={`url(#${id}-blur)`} opacity="0.75">
        <path d="M40 210 C 120 150, 170 120, 300 30 L 320 60 C 210 140, 150 180, 90 220 Z" fill={`url(#${id}-a)`} />
        <path d="M110 220 C 170 170, 230 120, 320 90 L 320 130 C 250 160, 200 190, 160 220 Z" fill={`url(#${id}-b)`} />
      </g>
      <g filter={`url(#${id}-soft)`} opacity="0.9" fill="none" strokeLinecap="round">
        <path d="M70 214 C 150 156, 200 118, 306 44" stroke={`url(#${id}-a)`} strokeWidth="5" />
        <path d="M96 218 C 170 164, 222 128, 314 74" stroke={`url(#${id}-b)`} strokeWidth="3.5" />
        <path d="M128 220 C 190 176, 240 142, 318 106" stroke={`url(#${id}-a)`} strokeWidth="2.5" />
        <path d="M58 206 C 132 152, 186 108, 296 22" stroke="#ffffff" strokeWidth="1.6" className="d-ribbon-glint" />
      </g>
    </svg>
  );
}

/** A round category tile, no brand logos: the category's icon on a soft chip. */
function CatDot({ category, size = 44 }) {
  const Icon = CAT_ICON[category] || CAT_ICON.other;
  return (
    <span className="d-chip flex shrink-0 items-center justify-center rounded-full d-ink" style={{ width: size, height: size }}>
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" />
    </span>
  );
}

/** The words under an activity amount: what the entry did to you. */
function effectLabel(effect, currency) {
  const amt = money(effect.cents, currency);
  switch (effect.kind) {
    case "lent": return { text: `you lent ${amt}`, tone: "d-up" };
    case "borrowed": return { text: `you owe ${amt}`, tone: "d-down" };
    case "received": return { text: "paid you", tone: "d-up" };
    case "paid": return { text: "you paid", tone: "d-ink-3" };
    case "pending": return { text: "waiting to confirm", tone: "d-wait" };
    default: return { text: "not involved", tone: "d-ink-3" };
  }
}

function IconButton({ label, onClick = undefined, children, solid = false, size = 44 }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} data-no-constraint
      className={`d-press flex shrink-0 items-center justify-center rounded-full ${solid ? "d-solid" : "d-glass d-ink"}`} style={{ width: size, height: size }}>
      {children}
    </button>
  );
}

/* ─────────────────────────────── Home ─────────────────────────────── */

function BalanceCard({ d, hidden, onToggle }) {
  const tone = d.net > 0 ? "d-up" : d.net < 0 ? "d-down" : "d-ink-3";
  return (
    <div className="relative">
      {/* A second card peeking behind, as in a wallet: purely decorative. */}
      <div aria-hidden="true" className="d-glass absolute inset-y-4 -right-3 left-8 rounded-[30px] opacity-70" />
      <section aria-label="Your balance" className="d-glass relative overflow-hidden rounded-[30px] p-6">
        <Ribbon id="ribbon-home" className="pointer-events-none absolute -bottom-6 -right-10 h-[230px] w-[330px]" />
        <div className="relative flex items-center gap-2.5">
          <span className="d-solid flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-medium">$</span>
          <span className="text-[15px] font-medium">{d.cur}</span>
        </div>
        <p className="d-ink-2 relative mt-7 text-[15px]">Your position</p>
        <div className="relative mt-1 flex items-center gap-3">
          <p className="d-figure text-[40px] leading-[1.05]">
            {hidden ? HIDDEN : d.loading ? "—" : money(d.net, d.cur, true)}
          </p>
          <button type="button" onClick={onToggle} aria-label={hidden ? "Show amounts" : "Hide amounts"} aria-pressed={hidden} data-no-constraint
            className="d-press d-ink-2 flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/30">
            {hidden ? <EyeOff className="h-[19px] w-[19px]" strokeWidth={1.6} aria-hidden="true" /> : <Eye className="h-[19px] w-[19px]" strokeWidth={1.6} aria-hidden="true" />}
          </button>
        </div>
        <p className={`relative mt-1 text-[13px] font-medium ${tone}`}>{d.net > 0 ? "Coming back to you overall" : d.net < 0 ? "You owe overall" : "All settled"}</p>
        <div className="relative mt-7 grid grid-cols-2 gap-4">
          <div><p className="d-ink-3 text-[13px]">Coming back</p><p className="d-num mt-1 text-[17px]">{hidden ? HIDDEN : money(d.owed, d.cur)}</p></div>
          <div><p className="d-ink-3 text-[13px]">You owe</p><p className="d-num mt-1 text-[17px]">{hidden ? HIDDEN : money(d.owe, d.cur)}</p></div>
        </div>
      </section>
    </div>
  );
}

function ActionRow({ navigate }) {
  const [open, setOpen] = useState(false);
  const pill = "d-press d-glass d-ink flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[15px]";
  return (
    <div className="relative mt-5 flex items-center gap-2.5">
      {/* Opens the settle-up screen. Opening it, or a payment app from it, never marks anyone paid. */}
      <button type="button" data-no-constraint onClick={() => navigate("/people")} className={pill}>Settle up <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></button>
      <button type="button" data-no-constraint onClick={() => navigate("/people")} className={pill}>Request <ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></button>
      <IconButton label="More" onClick={() => navigate("/home")}><MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></IconButton>
      <span className="flex-1" />
      <IconButton label={open ? "Close add menu" : "Add"} solid onClick={() => setOpen((o) => !o)} size={48}>
        <Plus className={`h-[22px] w-[22px] transition-transform ${open ? "rotate-45" : ""}`} strokeWidth={2} aria-hidden="true" />
      </IconButton>
      {open && (
        <div role="menu" aria-label="Add" className="d-glass absolute right-0 top-[56px] z-20 w-56 overflow-hidden rounded-[22px] p-1.5">
          {/** @type {any[]} */ ([[ScanLine, "Scan a receipt", "/new-receipt"], [ReceiptText, "Add an expense", "/add"], [Users, "New group", "/home?new=1"]]).map(([Icon, label, to]) => (
            <button key={label} role="menuitem" type="button" data-no-constraint onClick={() => navigate(to)} className="d-press flex w-full items-center gap-3 rounded-[16px] px-3 py-2.5 text-left text-[15px] hover:bg-white/30">
              <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ActivitySheet({ d, navigate, hidden, className = "" }) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? d.timeline.filter((x) => `${x.title} ${x.groupName} ${x.categoryLabel}`.toLowerCase().includes(q)) : d.timeline;
    return list.slice(0, 12);
  }, [d.timeline, query]);
  return (
    <section aria-label="Activity" className={`d-sheet rounded-t-[32px] px-5 pb-8 pt-3 shadow-[0_-10px_40px_-20px_rgba(20,40,60,0.25)] ${className}`}>
      <div aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-[var(--d-sheet-line)]" />
      <div className="mt-3 flex items-center justify-between">
        <button type="button" aria-label="Filter" data-no-constraint className="d-press d-chip d-ink-2 flex h-10 w-10 items-center justify-center rounded-full"><SlidersHorizontal className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden="true" /></button>
        <h2 className="text-[20px] font-normal">Activity</h2>
        <button type="button" aria-label="Search activity" aria-expanded={searching} data-no-constraint onClick={() => setSearching((s) => !s)} className="d-press d-chip d-ink-2 flex h-10 w-10 items-center justify-center rounded-full"><Search className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden="true" /></button>
      </div>
      {searching && (
        <label className="d-chip mt-4 flex h-11 items-center gap-2 rounded-full px-4">
          <Search className="d-ink-3 h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
          <span className="sr-only">Search activity</span>
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search activity" className="h-full w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--d-ink-3)]" />
        </label>
      )}
      {!items.length && <p className="d-ink-3 mt-10 text-center text-[15px]">{query ? "Nothing matches that." : "Nothing here yet. Add an expense to a group to see it."}</p>}
      {byDay(items, d.today).map(({ day, heading, items: rows }) => (
        <div key={day} className="mt-5">
          <p className="d-ink-3 text-[13px]">{heading}</p>
          <ul className="mt-1">
            {rows.map((x) => {
              const label = effectLabel(x.effect, x.currency);
              return (
                <li key={x.id}>
                  <button type="button" data-no-constraint onClick={() => navigate(`/g/${x.groupId}`)}
                    className="d-press -mx-2 flex w-[calc(100%+1rem)] items-center gap-3.5 rounded-[18px] px-2 py-2.5 text-left hover:bg-[var(--d-chip)]">
                    <CatDot category={x.category} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px]">{x.title}</span>
                      <span className="d-ink-3 block truncate text-[13px]">{x.groupName} · {shortDate(x.day)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="d-num block text-[16px]">{hidden ? HIDDEN : money(x.cents, x.currency)}</span>
                      <span className={`block text-[12.5px] ${label.tone}`}>{hidden && x.effect.cents ? label.text.replace(/\$[\d,.]+/, HIDDEN) : label.text}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/* ───────────────────────────── Insights ───────────────────────────── */

function Change({ value, label }) {
  if (value === null || value === undefined) return <p className="d-ink-3 mt-2 text-[13px]">No earlier period to compare</p>;
  const up = value > 0;
  return (
    <p className="d-ink-2 mt-2 flex items-center gap-1.5 text-[13px]">
      <span aria-hidden="true" className="text-[10px]">{up ? "▲" : value < 0 ? "▼" : "•"}</span>
      <span className="d-num">{Math.abs(value * 100).toFixed(1)}%</span>
      <span className="d-ink-3">{up ? "more than" : value < 0 ? "less than" : "same as"} {label}</span>
    </p>
  );
}

function PeriodChip({ children }) {
  return <span className="d-chip d-ink-2 inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12.5px]">{children}<ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /></span>;
}

/** Last 30 days as ticks, one per day; the chosen day is the solid bar with a pill. */
function TickChart({ days, cur, hidden }) {
  const lastWithSpend = useMemo(() => { for (let i = days.length - 1; i >= 0; i -= 1) if (days[i].total > 0) return i; return days.length - 1; }, [days]);
  const [sel, setSel] = useState(/** @type {number|null} */ (null));
  const at = sel ?? lastWithSpend;
  const max = Math.max(1, ...days.map((x) => x.total));
  const H = 92;
  const weekLabel = (i) => new Date(`${days[i].day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <div className="mt-6">
      <div className="relative flex items-end justify-between gap-[3px]" style={{ height: H + 34 }} role="group" aria-label="Your share by day, last 30 days">
        {days.map((x, i) => {
          const h = x.total > 0 ? Math.max(14, (x.total / max) * H) : 10;
          const on = i === at;
          return (
            <button key={x.day} type="button" data-no-constraint onClick={() => setSel(i)}
              aria-label={`${weekLabel(i)}: ${money(x.total, cur)}`} aria-pressed={on}
              className="relative flex h-full flex-1 items-end justify-center">
              {on && (
                <span className={`d-pill d-num absolute z-10 -translate-y-2 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] ${i > days.length - 5 ? "right-0" : i < 4 ? "left-0" : "left-1/2 -translate-x-1/2"}`} style={{ bottom: h }}>
                  {hidden ? HIDDEN : money(x.total, cur)}
                </span>
              )}
              <span className={`block rounded-[2px] ${on ? "w-[10px] bg-[var(--d-solid)]" : "w-[2px]"}`}
                style={{ height: h, background: on ? undefined : x.total > 0 ? "var(--d-ink-2)" : "var(--d-tick)" }} />
            </button>
          );
        })}
      </div>
      <div className="d-ink-3 mt-2 flex justify-between text-[12px]">
        {[0, 7, 14, 21, 29].map((i) => <span key={i} className={i === at ? "d-ink font-medium" : ""}>{weekLabel(i)}</span>)}
      </div>
    </div>
  );
}

/** Six months as one smooth line; the selected month gets a rule, a dot and a pill. */
function WaveChart({ months, cur, hidden }) {
  const [sel, setSel] = useState(months.length - 1);
  const W = 340; const H = 150; const pad = 14;
  const vals = months.map((m) => m.total);
  const hi = Math.max(1, ...vals);
  const lo = Math.max(0, Math.min(...vals) - (hi - Math.min(...vals)) * 0.35);
  const span = Math.max(1, hi - lo);
  const pts = months.map((m, i) => [pad + (i * (W - 2 * pad)) / (months.length - 1), H - 16 - ((m.total - lo) / span) * (H - 48)]);
  // Catmull-Rom through the points, as cubic Béziers: geometry, not money.
  const path = pts.reduce((acc, p, i, a) => {
    if (i === 0) return `M${p[0]},${p[1]}`;
    const p0 = a[i - 2] || a[i - 1]; const p1 = a[i - 1]; const p2 = p; const p3 = a[i + 1] || p;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    return `${acc} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }, "");
  const [sx, sy] = pts[sel];
  return (
    <div className="mt-5">
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="d-wave-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--d-ink)" stopOpacity="0.10" />
              <stop offset="1" stopColor="var(--d-ink)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={pad} x2={W - pad} y1={16 + f * (H - 48)} y2={16 + f * (H - 48)} stroke="var(--d-tick)" strokeOpacity="0.45" strokeDasharray="2 5" />)}
          <path d={`${path} L${pts[pts.length - 1][0]},${H - 16} L${pts[0][0]},${H - 16} Z`} fill="url(#d-wave-fill)" />
          <path d={path} fill="none" stroke="var(--d-ink)" strokeWidth="2" strokeLinecap="round" />
          <line x1={sx} x2={sx} y1={sy} y2={H - 16} stroke="var(--d-ink)" strokeWidth="1.25" />
          <circle cx={sx} cy={sy} r="5" fill="var(--d-ink)" />
          <circle cx={sx} cy={sy} r="9" fill="var(--d-ink)" opacity="0.12" />
        </svg>
        <span className="d-pill d-num pointer-events-none absolute whitespace-nowrap rounded-full px-2.5 py-1 text-[12px]"
          style={{ left: `${(sx / W) * 100}%`, top: `${(sy / H) * 100}%`, transform: `translate(${sel === 0 ? "-14%" : sel === months.length - 1 ? "-86%" : "-50%"}, -150%)` }}>
          {hidden ? HIDDEN : money(months[sel].total, cur)}
        </span>
      </div>
      <div className="mt-1 flex justify-between" role="group" aria-label="Your share by month">
        {months.map((m, i) => (
          <button key={m.month} type="button" data-no-constraint onClick={() => setSel(i)} aria-pressed={i === sel}
            aria-label={`${m.long}: ${money(m.total, cur)}`}
            className={`d-press h-8 rounded-full px-2 text-[12px] ${i === sel ? "d-ink font-medium" : "d-ink-3"}`}>{m.label}</button>
        ))}
      </div>
    </div>
  );
}

function Insights({ d, hidden }) {
  const cats = d.thisMonth.byCategory.slice(0, 4);
  return (
    <>
      <section aria-label="This week" className="d-glass rounded-[30px] p-6">
        <div className="flex items-center justify-between"><h2 className="text-[17px] font-normal">Your share</h2><PeriodChip>Last 30 days</PeriodChip></div>
        <p className="d-figure mt-4 text-[34px] leading-none">{hidden ? HIDDEN : money(d.last7, d.cur)}<span className="d-ink-3 ml-2 text-[14px] font-normal tracking-normal">this week</span></p>
        <Change value={d.weekChange} label="last week" />
        <TickChart days={d.days} cur={d.cur} hidden={hidden} />
      </section>
      <section aria-label="By month" className="d-glass rounded-[30px] p-6">
        <div className="flex items-center justify-between"><h2 className="text-[17px] font-normal">Spending</h2><PeriodChip>6 months</PeriodChip></div>
        <p className="d-figure mt-4 text-[34px] leading-none">{hidden ? HIDDEN : money(d.thisMonth.total, d.cur)}<span className="d-ink-3 ml-2 text-[14px] font-normal tracking-normal">in {d.thisMonth.long}</span></p>
        <Change value={d.change} label={d.lastMonth.long} />
        <WaveChart months={d.months} cur={d.cur} hidden={hidden} />
        {cats.length > 0 && (
          <ul className="d-sheet mt-5 rounded-[22px] px-4 py-1.5">
            {cats.map((c, i) => (
              <li key={c.id} className={`flex items-center gap-3 py-2.5 ${i ? "border-t d-line" : ""}`}>
                <CatDot category={c.id} size={34} />
                <span className="flex-1 text-[15px]">{c.label}</span>
                <span className="d-num text-[15px]">{hidden ? HIDDEN : money(c.cents, d.cur)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/* ────────────────────────────── Groups ────────────────────────────── */

function GroupCard({ s, hidden }) {
  const Icon = KIND_ICON[s.kind] || KIND_ICON.other;
  const tone = s.myNet > 0 ? "d-up" : s.myNet < 0 ? "d-down" : "d-ink-2";
  return (
    <div className="d-glass relative h-[208px] overflow-hidden rounded-[26px] p-5">
      <Ribbon id={`ribbon-${s.id}`} className="pointer-events-none absolute -bottom-4 -right-2 h-[230px] w-[320px] opacity-95" />
      <div className="relative flex items-start justify-between">
        <span className="flex items-center gap-2.5"><Icon className="h-[20px] w-[20px]" strokeWidth={1.6} aria-hidden="true" /><span className="max-w-[200px] truncate text-[19px]">{s.name}</span></span>
        <span className="flex -space-x-2">{s.members.slice(0, 3).map((m) => <span key={m.id} className="rounded-full ring-2 ring-white/70"><Avatar id={m.id} name={m.name} size={26} /></span>)}</span>
      </div>
      <div className="absolute inset-x-5 bottom-5 flex items-end justify-between">
        <div>
          <p className="d-ink-2 text-[12.5px]">{s.myNet === null ? "Pick who you are" : s.myNet > 0 ? "Coming back to you" : s.myNet < 0 ? "You owe here" : "Your position"}</p>
          <p className={`d-figure mt-0.5 text-[24px] ${tone}`}>{s.myNet === null ? "—" : s.myNet === 0 ? "Settled" : hidden ? HIDDEN : money(Math.abs(s.myNet), s.currency)}</p>
        </div>
        <p className="d-ink-2 text-[12px] font-medium uppercase tracking-[0.14em]">{KIND_LABEL[s.kind]} · {s.members.length}</p>
      </div>
    </div>
  );
}

function GroupsView({ d, navigate, hidden, compact = false }) {
  const [picked, setAt] = useState(/** @type {number|null} */ (null));
  const at = picked ?? Math.min(1, Math.max(0, d.spaces.length - 1));
  const s = d.spaces[at];
  const before = d.spaces.slice(0, at).slice(-3);
  const after = d.spaces.slice(at + 1, at + 4);
  if (!s) {
    return (
      <section aria-label="Groups" className="d-glass rounded-[30px] p-6 text-center">
        <p className="text-[17px]">No groups yet</p>
        <p className="d-ink-3 mt-1 text-[14px]">Start one for a trip, a flat or a couple.</p>
        <button type="button" data-no-constraint onClick={() => navigate("/home?new=1")} className="d-press d-solid mt-5 h-12 rounded-full px-6 text-[15px]">New group</button>
      </section>
    );
  }
  return (
    <section aria-label="Groups">
      <div className="flex items-center justify-between">
        <h2 className={`${compact ? "text-[22px]" : "text-[30px]"} font-light tracking-[-0.02em]`}>Groups</h2>
        <button type="button" data-no-constraint onClick={() => navigate("/home?new=1")} className="d-press d-sheet h-10 rounded-full px-4 text-[14px] shadow-sm">New group</button>
      </div>

      {/* The fanned stack: earlier groups peek above with their names, later ones below with their positions. */}
      <div className="relative mt-6">
        {before.map((g, i) => {
          const depth = before.length - i;
          return (
            <button key={g.id} type="button" data-no-constraint onClick={() => setAt(d.spaces.indexOf(g))} aria-label={`Show ${g.name}`}
              className="d-glass d-press d-ink-2 relative block h-[38px] w-full rounded-t-[22px] px-5 text-left text-[13px]"
              style={{ marginInline: `${depth * 14}px`, width: `calc(100% - ${depth * 28}px)`, marginBottom: -8, opacity: 1 - depth * 0.18 }}>
              <span className="relative top-1.5">{g.name}</span>
            </button>
          );
        })}
        <div className="relative z-10"><GroupCard s={s} hidden={hidden} /></div>
        {after.map((g, i) => {
          const depth = i + 1;
          return (
            <button key={g.id} type="button" data-no-constraint onClick={() => setAt(d.spaces.indexOf(g))} aria-label={`Show ${g.name}`}
              className="d-glass d-press d-ink-2 relative flex h-[40px] items-end justify-between rounded-b-[22px] px-5 pb-2.5 text-[13px]"
              style={{ marginInline: `${depth * 14}px`, width: `calc(100% - ${depth * 28}px)`, marginTop: -6, opacity: 1 - depth * 0.2, zIndex: 9 - i }}>
              <span className="truncate">{g.name}</span>
              <span className={`d-num ${g.myNet > 0 ? "d-up" : g.myNet < 0 ? "d-down" : ""}`}>{g.myNet === null ? "—" : g.myNet === 0 ? "Settled" : hidden ? HIDDEN : money(Math.abs(g.myNet), g.currency)}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-8 grid grid-cols-3 gap-2" role="group" aria-label={`Actions for ${s.name}`}>
        {/** @type {any[]} */ ([[ReceiptText, "Add expense", `/add?group=${s.id}`], [ScanLine, "Scan receipt", "/new-receipt"], [Wallet, "Settle up", `/g/${s.id}`]]).map(([Icon, label, to]) => (
          <button key={label} type="button" data-no-constraint onClick={() => navigate(to)} className="d-press flex flex-col items-center gap-2.5 text-[14px]">
            <span className="d-sheet flex h-16 w-16 items-center justify-center rounded-full shadow-[0_10px_30px_-14px_rgba(20,40,60,0.35)]"><Icon className="h-[22px] w-[22px]" strokeWidth={1.6} aria-hidden="true" /></span>
            {label}
          </button>
        ))}
      </div>

      <div className="mt-7 space-y-3">
        <button type="button" data-no-constraint onClick={() => navigate(`/g/${s.id}`)} className="d-press d-solid flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px]">Open {s.name}</button>
        <button type="button" data-no-constraint onClick={() => navigate(`/g/${s.id}`)} className="d-press d-sheet flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px]"><UserPlus className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" />Invite people</button>
      </div>
    </section>
  );
}

/* ─────────────────────────────── Page ─────────────────────────────── */

const TABS = [
  { key: "home", label: "Home", Icon: HomeIcon },
  { key: "insights", label: "Insights", Icon: LineChart },
  { key: "groups", label: "Groups", Icon: Users },
  { key: "people", label: "Settle", Icon: Wallet, to: "/people" },
  { key: "profile", label: "Profile", Icon: UserRound, to: "/profile" },
];

function Brand() {
  return (
    <span className="flex items-center gap-2 text-[19px] font-normal tracking-[-0.01em]">
      <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" aria-hidden="true"><path d="M5 3h9a5 5 0 0 1 2.6 9.3A5 5 0 0 1 14 21H5z" fill="currentColor" /><path d="M9 7h4.5a1.75 1.75 0 0 1 0 3.5H9zM9 13.5h5a1.75 1.75 0 0 1 0 3.5H9z" fill="var(--d-sheet)" /></svg>
      BillTap
    </span>
  );
}

export default function ConceptGlass() {
  const d = useConceptData();
  const navigate = useNavigate();
  const [tab, setTab] = useState("home");
  const [hidden, setHidden] = useState(false);
  const show = (k) => (tab === k ? "block" : "hidden md:block");

  const go = (t) => (t.to ? navigate(t.to) : (setTab(t.key), window.scrollTo({ top: 0 })));
  const title = tab === "insights" ? "Insights" : null;

  return (
    <div data-concept="d" className="min-h-screen">
      <Seo title="Concept D · Glass · BillTap" description="Internal design concept." path="/concepts/d" noindex />
      <div className="d-sky" aria-hidden="true" />

      {/* Header */}
      <header className="mx-auto flex max-w-[1320px] items-center gap-3 px-5 pt-5 md:px-8 md:pt-7">
        <Brand />
        <nav aria-label="Main navigation" className="d-glass mx-auto hidden items-center gap-1 rounded-full p-1.5 md:flex">
          {TABS.map((t) => (
            <button key={t.key} type="button" data-no-constraint onClick={() => go(t)} aria-current={!t.to && t.key === "home" ? "page" : undefined}
              className={`d-press flex h-10 items-center gap-2 rounded-full px-3.5 text-[14.5px] lg:px-4 ${!t.to && t.key === "home" ? "d-solid" : "d-ink-2 hover:bg-white/30"}`}>
              <t.Icon className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden="true" /><span className="sr-only lg:not-sr-only">{t.label}</span>
            </button>
          ))}
        </nav>
        <span className="flex-1 md:hidden" />
        <ThemeSwitcher compact />
        <IconButton label="Notifications"><Bell className="h-[18px] w-[18px]" strokeWidth={1.6} aria-hidden="true" /></IconButton>
        <button type="button" data-no-constraint onClick={() => navigate("/profile")} aria-label="Profile" className="d-press rounded-full ring-2 ring-white/70"><Avatar id={d.user?.id || "me"} name={d.firstName || "You"} size={42} /></button>
      </header>

      <main className="mx-auto max-w-[1320px] px-5 pb-32 md:px-8 md:pb-16 md:pt-4">
        {title && <h1 className="mt-6 text-[30px] font-light tracking-[-0.02em] md:hidden">{title}</h1>}

        <div className="md:grid md:grid-cols-2 md:items-start md:gap-6 xl:grid-cols-[400px_minmax(0,1fr)_400px] xl:gap-8">
          {/* Left: welcome, balance, actions; on wide screens the groups stack sits under it */}
          <div className={show("home")}>
            <p className="d-ink-2 mt-7 text-[15px]">Your money overview</p>
            <h1 className="mt-1 text-[34px] font-light leading-[1.1] tracking-[-0.025em] md:text-[38px]">{d.firstName ? `Welcome back, ${d.firstName}` : "Welcome to BillTap"}</h1>
            <div className="mt-7"><BalanceCard d={d} hidden={hidden} onToggle={() => setHidden((h) => !h)} /></div>
            <ActionRow navigate={navigate} />
            <div className="mt-12 hidden md:block"><GroupsView d={d} navigate={navigate} hidden={hidden} compact /></div>
          </div>

          {/* Middle: the activity sheet (phone: under Home; tablet: right column) */}
          <div className={`${show("home")} -mx-5 mt-8 md:mx-0 md:mt-7`}>
            <ActivitySheet d={d} navigate={navigate} hidden={hidden} className="min-h-[60vh] md:rounded-[32px] md:shadow-[0_28px_60px_-30px_rgba(36,60,82,0.35)]" />
          </div>

          {/* Right: insights (phone: its own tab; tablet: full width below; desktop: third column) */}
          <div className={`${show("insights")} mt-6 md:col-span-2 md:mt-8 xl:col-span-1 xl:mt-7`}>
            <div className="space-y-4 md:grid md:grid-cols-2 md:items-start md:gap-6 md:space-y-0 xl:block xl:space-y-4"><Insights d={d} hidden={hidden} /></div>
          </div>

          {/* Groups as its own tab on a phone */}
          <div className={`${tab === "groups" ? "block" : "hidden"} mt-7 md:hidden`}><GroupsView d={d} navigate={navigate} hidden={hidden} /></div>
        </div>
      </main>

      {/* Phone: five tabs on a frosted bar */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-30 md:hidden" style={{ paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}>
        <div className="d-glass mx-3 flex items-center justify-around rounded-[26px] px-1 py-1.5" style={{ background: "var(--d-glass-solid)" }}>
          {TABS.map((t) => {
            const on = !t.to && tab === t.key;
            return (
              <button key={t.key} type="button" data-no-constraint onClick={() => go(t)} aria-current={on ? "page" : undefined}
                className={`d-press flex h-[54px] flex-1 flex-col items-center justify-center gap-1 text-[11.5px] ${on ? "d-ink font-medium" : "d-ink-3"}`}>
                <span className={`flex h-7 w-7 items-center justify-center rounded-full ${on ? "d-solid" : ""}`}><t.Icon className="h-[17px] w-[17px]" strokeWidth={on ? 2 : 1.6} aria-hidden="true" /></span>
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
