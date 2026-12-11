/**
 * Concept A — Editorial luxury fintech (internal prototype, Dec 2026).
 *
 * The idea: a financial statement, not a dashboard. No sidebar: a quiet top
 * bar. Your position is written as a sentence in a serif, with a ledger bar
 * that shows the two sides of it. Actions are one considered strip. What needs
 * you sits in the margin as a note. Activity is a dated journal on a timeline;
 * groups are "spaces" given room, not squeezed into cards.
 *
 * Real data through ./kit.jsx; nothing here writes.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowUpRight, ChevronRight, Plus, ScanLine, Search, Users, Wallet, Home as HomeIcon, ReceiptText, PieChart, UserCircle } from "lucide-react";
import Seo from "@/components/Seo";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { Avatar } from "@/components/groups/ui";
import { CAT_ICON, KIND_ICON, KIND_LABEL, byDay, money, shortDate, useConceptData } from "./kit";

const NAV = [["Overview", "/concepts/a"], ["Groups", "/home"], ["Bills", "/dashboard"], ["Settle up", "/people"], ["Spending", "/spending"]];

export default function ConceptEditorial() {
  const d = useConceptData();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(null);
  const groupsWord = ["no groups", "one group", "two groups", "three groups", "four groups", "five groups"][d.spaces.length] || `${d.spaces.length} groups`;
  const total = d.owed + d.owe;
  const max = Math.max(1, ...d.months.map((m) => m.total));
  const date = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <div data-concept className="min-h-screen bg-background text-ink">
      <Seo title="Concept A · Editorial · BillTap" description="Internal design concept." path="/concepts/a" noindex />

      {/* Top bar: wordmark, words for navigation, the few tools */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-8 px-5 sm:px-8">
          <span className="font-display text-[19px] font-semibold tracking-tight">BillTap<span className="text-gold">.</span></span>
          <nav aria-label="Main navigation" className="hidden flex-1 items-center gap-7 md:flex">
            {NAV.map(([label, to], i) => (
              <button key={label} type="button" onClick={() => navigate(to)} aria-current={i === 0 ? "page" : undefined}
                className={`relative h-16 text-[14px] font-medium transition-colors ${i === 0 ? "text-ink" : "text-ink-2 hover:text-ink"}`}>
                {label}
                {i === 0 && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-gold" />}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" aria-label="Search" className="press hidden h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-canvas-2 hover:text-ink sm:flex"><Search className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></button>
            <ThemeSwitcher compact />
            <button type="button" onClick={() => navigate("/profile")} aria-label="Profile" className="press flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-canvas-2"><UserCircle className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-5 pb-36 sm:px-8 md:pb-24">
        {/* The statement */}
        <section className="grid gap-12 pt-10 sm:pt-14 lg:grid-cols-12 lg:gap-16 lg:pt-20">
          <div className="lg:col-span-7">
            <p className="text-[13px] font-medium text-ink-3">{date} · Your position</p>
            <h1 className="mt-5 font-serif text-[40px] leading-[1.08] tracking-[-0.01em] text-ink sm:text-[56px] lg:text-[64px]">
              {d.net > 0 && <>You&rsquo;re owed <span className="text-owed">{money(d.net, d.cur)}</span> across {groupsWord}.</>}
              {d.net < 0 && <>You owe <span className="text-owe">{money(-d.net, d.cur)}</span> across {groupsWord}.</>}
              {d.net === 0 && <>Everything is settled, across {groupsWord}.</>}
            </h1>

            {/* The ledger bar: both sides of the position, to scale. */}
            <div className="mt-10 max-w-xl">
              <div className="flex h-[6px] overflow-hidden rounded-full bg-canvas-2" role="img" aria-label={`Owed to you ${money(d.owed, d.cur)}, you owe ${money(d.owe, d.cur)}`}>
                <span className="h-full bg-owed" style={{ width: `${total ? (d.owed / total) * 100 : 0}%` }} />
                <span className="h-full bg-owe" style={{ width: `${total ? (d.owe / total) * 100 : 0}%` }} />
              </div>
              <div className="mt-4 flex justify-between gap-6">
                <div>
                  <p className="text-[13px] text-ink-2">Owed to you</p>
                  <p className="figure mt-0.5 text-[22px] font-medium text-owed">{money(d.owed, d.cur)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[13px] text-ink-2">You owe</p>
                  <p className="figure mt-0.5 text-[22px] font-medium text-owe">{money(d.owe, d.cur)}</p>
                </div>
              </div>
            </div>
          </div>

          {/* The month, with its trend */}
          <aside className="lg:col-span-5 lg:border-l lg:border-hairline lg:pl-12">
            <p className="text-[13px] font-medium text-ink-3">{d.thisMonth.long}, your share</p>
            <p className="mt-3 font-serif text-[44px] leading-none text-ink">{money(d.thisMonth.total, d.cur)}</p>
            <p className="mt-2 text-[14px] text-ink-2">
              {d.change === null ? "Your first month of spending here." : <>
                <span className={d.change > 0 ? "text-ink" : "text-owed"}>{d.change > 0 ? "▲" : "▼"} {Math.abs(Math.round(d.change * 100))}%</span> {d.change > 0 ? "more" : "less"} than {d.lastMonth.long}
              </>}
            </p>
            <ul className="sr-only">{d.months.map((m) => <li key={m.month}>{m.long}: {money(m.total, d.cur)}</li>)}</ul>
            <div className="mt-8 flex h-28 items-end gap-3" aria-hidden="true">
              {d.months.map((m, i) => (
                <div key={m.month} className="flex flex-1 flex-col items-center gap-2">
                  <div className="w-full rounded-[3px]" title={`${m.long}: ${money(m.total, d.cur)}`}
                    style={{ height: `${Math.max(2, (m.total / max) * 88)}px`, background: i === 5 ? "var(--accent-gold)" : "color-mix(in srgb, var(--text-tertiary) 28%, transparent)" }} />
                  <span className={`text-[12px] ${i === 5 ? "font-semibold text-ink" : "text-ink-3"}`}>{m.label}</span>
                </div>
              ))}
            </div>
            {d.thisMonth.byCategory.length > 0 && (
              <p className="mt-6 text-[13px] leading-relaxed text-ink-2">
                Mostly {d.thisMonth.byCategory.slice(0, 3).map((c, i, a) => <span key={c.id}><span className="text-ink">{c.label.toLowerCase()}</span> {money(c.cents, d.cur)}{i < a.length - 2 ? ", " : i === a.length - 2 ? " and " : "."}</span>)}
              </p>
            )}
          </aside>
        </section>

        {/* The action strip: one considered row, Scan the clear lead */}
        <section aria-label="Actions" className="mt-14 grid grid-cols-2 border-y border-hairline sm:grid-cols-4">
          {[
            { icon: ScanLine, label: "Scan a receipt", hint: "Photo, library or file", to: "/new-receipt", lead: true },
            { icon: Plus, label: "Add an expense", hint: "Rent, groceries, a trip", to: "/add" },
            { icon: Users, label: "Start a group", hint: "Roommates, couples, trips", to: "/home?new=1" },
            { icon: Wallet, label: "Settle up", hint: "Venmo, Cash App, Zelle", to: "/people" },
          ].map(({ icon: Icon, label, hint, to, lead }, i) => (
            <button key={label} type="button" data-no-constraint onClick={() => navigate(to)}
              className={`press group flex items-center gap-4 px-1 py-5 text-left transition-colors sm:px-5 ${i % 2 ? "border-l border-hairline pl-4" : ""} ${i > 0 ? "sm:border-l sm:border-hairline" : ""} ${i > 1 ? "border-t border-hairline sm:border-t-0" : ""} hover:bg-canvas-2/50`}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${lead ? "bg-ink-fill text-on-ink" : "border border-hairline text-ink"}`}>
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink">{label}</span>
                <span className="hidden text-[13px] text-ink-3 sm:block">{hint}</span>
              </span>
            </button>
          ))}
        </section>

        {/* Phones read: what needs you, the journal, then spaces. Desktops: the
            journal on the left, the note and spaces stacked on the right. */}
        <div className="mt-16 grid gap-16 lg:grid-cols-12 lg:grid-rows-[auto_1fr]">
          {/* The margin note: what needs you */}
          {(d.attention.length > 0 || d.unknown.length > 0) && (
            <aside aria-label="Needs your attention" className="border-l-2 border-gold pl-6 lg:col-span-5 lg:col-start-8 lg:row-start-1">
              <p className="font-serif text-[22px] italic text-ink">Waiting on you</p>
              <ul className="mt-3 space-y-4">
                {d.attention.map((a) => (
                  <li key={a.id} className="text-[14px] leading-relaxed text-ink-2">
                    <span className="text-ink">{a.from}</span> says they sent you <span className="amount font-medium text-ink">{money(a.cents, a.currency)}</span>{a.method ? ` by ${a.method[0].toUpperCase()}${a.method.slice(1)}` : ""}, {shortDate(a.day)}, in {a.groupName}.
                    <button type="button" onClick={() => navigate(`/g/${a.groupId}`)} className="press ml-1 inline-flex items-center gap-0.5 font-medium text-gold-ink hover:text-ink">Confirm it arrived<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  </li>
                ))}
                {d.unknown.length > 0 && <li className="text-[14px] text-ink-2">Tell us which one you are in {d.unknown.join(", ")} to count it.</li>}
              </ul>
            </aside>
          )}

          {/* The journal */}
          <section aria-labelledby="journal" className="min-w-0 lg:col-span-7 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            <div className="flex items-baseline justify-between">
              <h2 id="journal" className="font-serif text-[32px] leading-none text-ink">Journal</h2>
              <button type="button" onClick={() => navigate("/home")} className="press text-[14px] font-medium text-gold-ink hover:text-ink">Everything</button>
            </div>
            <div className="mt-6">
              {byDay(d.timeline.slice(0, 12), d.today).map(({ day, heading, items }) => (
                <div key={day} className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-4 sm:grid-cols-[104px_minmax(0,1fr)]">
                  <p className="pt-4 font-serif text-[17px] italic text-ink-2">{heading}</p>
                  <ul className="relative border-l border-hairline">
                    {items.map((x) => {
                      const Icon = CAT_ICON[x.category] || CAT_ICON.other;
                      const on = selected === x.id;
                      return (
                        <li key={x.id}>
                          <button type="button" data-no-constraint onClick={() => setSelected(on ? null : x.id)} onDoubleClick={() => navigate(`/g/${x.groupId}`)} aria-pressed={on}
                            className={`press relative -ml-px flex w-full items-start gap-4 border-l-2 py-4 pl-5 pr-2 text-left transition-colors ${on ? "border-gold bg-canvas-2/70" : "border-transparent hover:bg-canvas-2/50"}`}>
                            <span className="absolute -left-[17px] top-4 flex h-8 w-8 items-center justify-center rounded-full border border-hairline bg-background text-ink-2">
                              <Icon className="h-[15px] w-[15px]" strokeWidth={1.75} aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1 pl-3">
                              <span className="block truncate text-[15px] font-medium text-ink">{x.title}</span>
                              <span className="mt-0.5 block truncate text-[13px] text-ink-2">
                                {x.type === "payment" ? `${x.method ? x.method[0].toUpperCase() + x.method.slice(1) : "Payment"} · ` : `Paid by ${x.payer} · `}{x.groupName}
                              </span>
                              {x.status === "reported" && <span className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-gold-ink"><span className="h-1.5 w-1.5 rounded-full bg-gold" />Awaiting confirmation</span>}
                              {on && (
                                <span className="mt-3 block text-[13px] text-ink-2">
                                  {x.split.map((s) => `${s.name} ${money(s.cents, x.currency)}`).join(" · ")}
                                  <span onClick={(e) => { e.stopPropagation(); navigate(`/g/${x.groupId}`); }} className="ml-2 inline-flex items-center gap-0.5 font-medium text-gold-ink">Open<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></span>
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-right">
                              <span className={`amount block text-[15px] font-medium ${x.type === "payment" ? "text-ink-2" : "text-ink"}`}>{money(x.cents, x.currency)}</span>
                              {x.myShare ? <span className="amount block text-[12px] text-ink-3">yours {money(x.myShare, x.currency)}</span> : null}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* Spaces */}
          <section aria-labelledby="spaces" className="min-w-0 lg:col-span-5 lg:col-start-8 lg:row-start-2">
            <div className="flex items-baseline justify-between">
              <h2 id="spaces" className="font-serif text-[32px] leading-none text-ink">Spaces</h2>
              <button type="button" onClick={() => navigate("/home?new=1")} className="press inline-flex items-center gap-1 text-[14px] font-medium text-gold-ink hover:text-ink"><Plus className="h-4 w-4" aria-hidden="true" />New</button>
            </div>
            <ul className="mt-6 divide-y divide-hairline border-y border-hairline">
              {d.spaces.map((s) => {
                const Icon = KIND_ICON[s.kind] || KIND_ICON.other;
                return (
                  <li key={s.id}>
                    <button type="button" data-no-constraint onClick={() => navigate(`/g/${s.id}`)} className="press group block w-full py-6 text-left">
                      <span className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />{KIND_LABEL[s.kind]}
                        {s.recentlyActive && <span className="ml-1 inline-flex items-center gap-1 normal-case tracking-normal text-gold-ink"><span className="h-1.5 w-1.5 rounded-full bg-gold" />active</span>}
                      </span>
                      <span className="mt-2 flex items-baseline justify-between gap-4">
                        <span className="font-serif text-[28px] leading-tight text-ink group-hover:underline group-hover:decoration-hairline group-hover:underline-offset-[6px]">{s.name}</span>
                        {s.myNet !== null && (
                          <span className={`figure shrink-0 text-[20px] font-medium ${s.myNet > 0 ? "text-owed" : s.myNet < 0 ? "text-owe" : "text-ink-2"}`}>{s.myNet === 0 ? "Settled" : money(s.myNet, s.currency, true)}</span>
                        )}
                      </span>
                      <span className="mt-3 flex items-center gap-2">
                        <span className="flex -space-x-1.5">{s.members.slice(0, 5).map((m) => <span key={m.id} className="rounded-full ring-2 ring-background"><Avatar id={m.id} name={m.name} size={24} /></span>)}</span>
                        <span className="truncate text-[13px] text-ink-2">{s.members.map((m) => m.name).join(", ")}</span>
                      </span>
                      <span className="mt-4 grid grid-cols-3 gap-4 text-[13px]">
                        <span><span className="block text-ink-3">Spent</span><span className="amount text-ink">{money(s.spent, s.currency)}</span></span>
                        <span><span className="block text-ink-3">This month</span><span className="amount text-ink">{money(s.monthSpent, s.currency)}</span></span>
                        <span><span className="block text-ink-3">Outstanding</span><span className="amount text-ink">{money(s.outstanding, s.currency)}</span></span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </main>

      {/* Phone navigation: a floating capsule; the page leaves room for it, so it never covers money. */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-5 md:hidden" style={{ paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
        <div className="flex w-full max-w-sm items-center justify-between rounded-full border border-hairline bg-card-fill/90 px-2 py-1.5 shadow-lg backdrop-blur-xl">
          {/** @type {any[]} */ ([[HomeIcon, "Overview", "/concepts/a"], [ReceiptText, "Bills", "/dashboard"], [ScanLine, "Scan", "/new-receipt"], [Wallet, "Settle", "/people"], [PieChart, "Spending", "/spending"]]).map(([Icon, label, to], i) => (
            <button key={label} type="button" onClick={() => navigate(to)} aria-label={label} aria-current={i === 0 ? "page" : undefined}
              className={`press flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[12px] font-medium ${i === 2 ? "mx-1 bg-ink-fill text-on-ink" : i === 0 ? "text-ink" : "text-ink-3"}`}>
              <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
