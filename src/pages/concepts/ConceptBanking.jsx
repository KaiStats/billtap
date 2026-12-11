/**
 * Concept C — Modern banking experience (internal prototype, Dec 2026).
 *
 * The idea: a phone-first money app that also opens wide. The balance is a
 * ring that shows its two sides (what comes back, what goes out) around the
 * net figure. Actions are round, thumb-sized, with Scan the one in ink. What
 * needs you is a single card at a time. Activity has category tiles you can
 * read without the words; groups are "spaces" you swipe through. On a desktop
 * the wallet becomes a fixed left pane and the content gets the room.
 *
 * Real data through ./kit.jsx; nothing here writes.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Home as HomeIcon, PieChart, Plus, ReceiptText, ScanLine, Search, Users, Wallet } from "lucide-react";
import Seo from "@/components/Seo";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { Avatar } from "@/components/groups/ui";
import { CAT_ICON, CAT_TINT, KIND_ICON, KIND_LABEL, byDay, money, shortDate, useConceptData } from "./kit";

/** The balance ring: owed (emerald) and owe (red) as arcs of one circle, to scale. */
function Ring({ owed, owe, children }) {
  const R = 92; const C = 2 * Math.PI * R; const total = owed + owe;
  const a = total ? (owed / total) * C : 0; const b = total ? (owe / total) * C : 0;
  const gap = total && owed && owe ? 6 : 0;
  return (
    <div className="relative mx-auto h-[232px] w-[232px]">
      <svg viewBox="0 0 220 220" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="110" cy="110" r={R} fill="none" stroke="var(--hairline)" strokeWidth="10" />
        {a > 0 && <circle cx="110" cy="110" r={R} fill="none" stroke="var(--money-owed)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${Math.max(0, a - gap)} ${C}`} />}
        {b > 0 && <circle cx="110" cy="110" r={R} fill="none" stroke="var(--money-owe)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${Math.max(0, b - gap)} ${C}`} strokeDashoffset={-a} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

function Tile({ category, size = 40 }) {
  const Icon = CAT_ICON[category] || CAT_ICON.other;
  const tint = CAT_TINT[category];
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[12px]" style={{ width: size, height: size, background: tint ? `hsl(var(${tint}) / 0.16)` : "var(--canvas-2)", color: tint ? `hsl(var(${tint}))` : "var(--text-secondary)" }}>
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

export default function ConceptBanking() {
  const d = useConceptData();
  const navigate = useNavigate();
  const [tab, setTab] = useState("activity");
  const [todo, setTodo] = useState(0);
  const item = d.attention[todo] || null;

  return (
    <div data-concept className="min-h-screen bg-background text-ink">
      <Seo title="Concept C · Banking · BillTap" description="Internal design concept." path="/concepts/c" noindex />
      <div className="mx-auto max-w-[1320px] lg:grid lg:grid-cols-[420px_minmax(0,1fr)] lg:gap-0">

        {/* The wallet */}
        <section aria-label="Your balance" className="px-5 pb-6 pt-5 sm:px-8 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-r lg:border-hairline lg:pt-8">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => navigate("/profile")} aria-label="Profile" className="press rounded-full"><Avatar id={d.user?.id || "me"} name={d.firstName || "You"} size={36} /></button>
            <div className="min-w-0 flex-1"><p className="text-[12px] text-ink-3">BillTap</p><p className="truncate text-[15px] font-semibold">{d.firstName ? `Hi, ${d.firstName}` : "Hi there"}</p></div>
            <button type="button" aria-label="Search" className="press flex h-11 w-11 items-center justify-center rounded-full bg-canvas-2 text-ink-2"><Search className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></button>
            <ThemeSwitcher compact />
          </div>

          <div className="mt-8">
            <Ring owed={d.owed} owe={d.owe}>
              <p className="text-[12px] font-medium text-ink-3">Net balance</p>
              <p className="figure mt-1 max-w-[176px] text-[30px] font-semibold leading-none">{money(d.net, d.cur, true)}</p>
              <p className={`mt-2 text-[12px] font-medium ${d.net > 0 ? "text-owed" : d.net < 0 ? "text-owe" : "text-ink-3"}`}>{d.net > 0 ? "You're owed overall" : d.net < 0 ? "You owe overall" : "All settled"}</p>
            </Ring>
            <div className="mx-auto mt-5 flex max-w-xs justify-between text-center">
              <div><p className="flex items-center justify-center gap-1.5 text-[12px] text-ink-3"><span className="h-2 w-2 rounded-full bg-owed" />Coming back</p><p className="figure mt-1 text-[18px] font-semibold">{money(d.owed, d.cur)}</p></div>
              <div><p className="flex items-center justify-center gap-1.5 text-[12px] text-ink-3"><span className="h-2 w-2 rounded-full bg-owe" />You owe</p><p className="figure mt-1 text-[18px] font-semibold">{money(d.owe, d.cur)}</p></div>
            </div>
          </div>

          {/* Round actions, thumb-sized; Scan is the one in ink */}
          <div className="mx-auto mt-8 grid max-w-sm grid-cols-4 gap-2" role="group" aria-label="Actions">
            {/** @type {any[]} */ ([[ScanLine, "Scan", "/new-receipt", true], [Plus, "Add", "/add"], [Users, "Group", "/home?new=1"], [Wallet, "Settle", "/people"]]).map(([Icon, label, to, lead]) => (
              <button key={label} type="button" onClick={() => navigate(to)} className="press flex flex-col items-center gap-2 text-[12px] font-medium text-ink-2" data-no-constraint>
                <span className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors ${lead ? "bg-ink-fill text-on-ink shadow-md" : "bg-canvas-2 text-ink hover:bg-hairline"}`}><Icon className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden="true" /></span>
                {label}
              </button>
            ))}
          </div>

          {/* One thing to do at a time */}
          {item && (
            <div className="mx-auto mt-8 max-w-sm">
              <div className="relative">
                {d.attention.length > 1 && <div aria-hidden="true" className="absolute inset-x-3 -bottom-1.5 h-6 rounded-[16px] border border-hairline bg-card-fill" />}
                <div className="relative rounded-[16px] border border-hairline bg-card-fill p-4 shadow-md">
                  <p className="flex items-center justify-between text-[12px] font-medium text-gold-ink"><span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-gold" />To confirm</span><span className="text-ink-3">{todo + 1} of {d.attention.length}</span></p>
                  <p className="mt-2 text-[14px] text-ink-2"><span className="font-medium text-ink">{item.from}</span> says they sent you <span className="amount font-semibold text-ink">{money(item.cents, item.currency)}</span>{item.method ? ` by ${item.method[0].toUpperCase()}${item.method.slice(1)}` : ""}.</p>
                  <p className="mt-0.5 text-[12px] text-ink-3">{item.groupName} · {shortDate(item.day)}</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => navigate(`/g/${item.groupId}`)} className="press h-9 flex-1 rounded-full bg-ink-fill text-[13px] font-medium text-on-ink">Review</button>
                    {d.attention.length > 1 && <button type="button" onClick={() => setTodo((todo + 1) % d.attention.length)} className="press h-9 rounded-full border border-hairline px-4 text-[13px] font-medium">Next</button>}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="mx-auto mt-8 flex max-w-sm items-end justify-between border-t border-hairline pt-5">
            <div><p className="text-[12px] text-ink-3">{d.thisMonth.long}, your share</p><p className="figure mt-1 text-[22px] font-semibold">{money(d.thisMonth.total, d.cur)}</p></div>
            <div className="flex h-10 items-end gap-1" aria-hidden="true">
              {d.months.map((m, i) => { const max = Math.max(1, ...d.months.map((x) => x.total)); return <span key={m.month} className={`w-2 rounded-full ${i === 5 ? "bg-ink-fill" : "bg-hairline"}`} style={{ height: `${Math.max(4, (m.total / max) * 40)}px` }} />; })}
            </div>
          </div>
        </section>

        {/* The content pane */}
        <section className="px-5 pb-36 sm:px-8 lg:pb-16 lg:pt-8">
          <div className="sticky top-0 z-10 -mx-5 bg-background/90 px-5 py-3 backdrop-blur-xl sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
            <div className="inline-flex rounded-full bg-canvas-2 p-1" role="tablist" aria-label="Sections">
              {/** @type {any[]} */ ([["activity", "Activity"], ["spaces", "Spaces"], ["settle", "Settle up"]]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`press h-9 rounded-full px-4 text-[13.5px] font-medium transition-colors ${tab === k ? "bg-card-fill text-ink shadow-sm" : "text-ink-2"}`}>{label}</button>
              ))}
            </div>
          </div>

          {/* Spaces are always one swipe away above the list on a phone */}
          {tab === "activity" && (
            <div className="mt-6">
              <div className="-mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0">
                {d.spaces.map((s) => <Space key={s.id} s={s} onOpen={() => navigate(`/g/${s.id}`)} compact />)}
              </div>
              {byDay(d.timeline.slice(0, 14), d.today).map(({ day, heading, items }) => (
                <div key={day} className="mt-7">
                  <p className="text-[13px] font-semibold text-ink-2">{heading}</p>
                  <ul className="mt-1">
                    {items.map((x) => (
                      <li key={x.id}>
                        <button type="button" data-no-constraint onClick={() => navigate(`/g/${x.groupId}`)} className="press -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3.5 rounded-[14px] px-3 py-2.5 text-left transition-colors hover:bg-canvas-2/70">
                          <Tile category={x.category} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-medium">{x.title}</span>
                            <span className="block truncate text-[13px] text-ink-3">{x.type === "payment" ? x.groupName : `${x.payer} · ${x.groupName}`}</span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="amount block text-[15px] font-semibold">{money(x.cents, x.currency)}</span>
                            {x.status === "reported" ? <span className="inline-flex items-center gap-1 rounded-full bg-brand-muted px-1.5 text-[12px] font-medium text-gold-ink">Pending</span>
                              : x.myShare ? <span className="amount block text-[12px] text-ink-3">you {money(x.myShare, x.currency)}</span> : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {tab === "spaces" && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {d.spaces.map((s) => <Space key={s.id} s={s} onOpen={() => navigate(`/g/${s.id}`)} />)}
              <button type="button" data-no-constraint onClick={() => navigate("/home?new=1")} className="press flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-hairline text-[14px] font-medium text-ink-2 hover:text-ink"><Plus className="h-5 w-5" aria-hidden="true" />New space</button>
            </div>
          )}

          {tab === "settle" && (
            <ul className="mt-6 divide-y divide-hairline">
              {d.lines.map((l) => (
                <li key={l.key} className="flex items-center gap-3.5 py-3.5">
                  <Avatar id={l.member} name={l.name} size={40} />
                  <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{l.dir === "owe" ? `You owe ${l.name}` : `${l.name} owes you`}</span><span className="block text-[13px] text-ink-3">{l.group.name}</span></span>
                  <span className={`amount text-[15px] font-semibold ${l.dir === "owe" ? "text-owe" : "text-owed"}`}>{money(l.cents, l.currency)}</span>
                  <button type="button" onClick={() => navigate(`/g/${l.group.id}`)} className={`press h-9 rounded-full px-4 text-[13px] font-medium ${l.dir === "owe" ? "bg-ink-fill text-on-ink" : "bg-canvas-2 text-ink"}`}>{l.dir === "owe" ? "Pay" : "Remind"}</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Phone navigation: a floating bar with room left for it, so it never covers money */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 lg:hidden" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <div className="flex w-full max-w-md items-center justify-around rounded-[22px] bg-card-fill/92 px-2 py-2 shadow-lg ring-1 ring-hairline backdrop-blur-xl">
          {/** @type {any[]} */ ([[HomeIcon, "Home", "/concepts/c"], [ReceiptText, "Bills", "/dashboard"], [PieChart, "Spending", "/spending"], [Wallet, "Settle", "/people"]]).map(([Icon, label, to], i) => (
            <button key={label} type="button" onClick={() => navigate(to)} aria-current={i === 0 ? "page" : undefined} className={`press flex h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-[14px] text-[12px] font-medium ${i === 0 ? "bg-canvas-2 text-ink" : "text-ink-3"}`}>
              <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** A group as a financial space. */
function Space({ s, onOpen, compact = false }) {
  const Icon = KIND_ICON[s.kind] || KIND_ICON.other;
  return (
    <button type="button" data-no-constraint onClick={onOpen}
      className={`press group flex shrink-0 snap-start flex-col rounded-[20px] bg-card-fill text-left shadow-sm ring-1 ring-hairline transition-shadow hover:shadow-md ${compact ? "w-[250px] p-4" : "min-h-[220px] p-5"}`}>
      <span className="flex items-center justify-between">
        <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-canvas-2 text-ink"><Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
        <span className="flex -space-x-1.5">{s.members.slice(0, 4).map((m) => <span key={m.id} className="rounded-full ring-2 ring-card"><Avatar id={m.id} name={m.name} size={24} /></span>)}</span>
      </span>
      <span className="mt-4 flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-[0.1em] text-ink-3">{KIND_LABEL[s.kind]}{s.recentlyActive && <span className="inline-flex items-center gap-1 normal-case tracking-normal text-gold-ink"><span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />active</span>}</span>
      <span className="mt-1 truncate text-[17px] font-semibold">{s.name}</span>
      <span className={`figure mt-3 text-[24px] font-semibold ${s.myNet > 0 ? "text-owed" : s.myNet < 0 ? "text-owe" : "text-ink"}`}>{s.myNet === null ? "—" : s.myNet === 0 ? "Settled" : money(s.myNet, s.currency, true)}</span>
      <span className="text-[12px] text-ink-3">{s.myNet > 0 ? "coming back to you" : s.myNet < 0 ? "you owe here" : "your position"}</span>
      {!compact && (
        <span className="mt-auto grid grid-cols-2 gap-3 border-t border-hairline pt-4 text-[12px]">
          <span><span className="block text-ink-3">This month</span><span className="amount text-[14px] text-ink">{money(s.monthSpent, s.currency)}</span></span>
          <span><span className="block text-ink-3">Outstanding</span><span className="amount text-[14px] text-ink">{money(s.outstanding, s.currency)}</span></span>
        </span>
      )}
      {compact && <span className="mt-3 flex items-center justify-between text-[12px] text-ink-3"><span>Outstanding <span className="amount text-ink">{money(s.outstanding, s.currency)}</span></span><ChevronRight className="h-4 w-4" aria-hidden="true" /></span>}
    </button>
  );
}
