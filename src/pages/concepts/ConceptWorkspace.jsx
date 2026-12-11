/**
 * Concept B — Premium financial workspace (internal prototype, Dec 2026).
 *
 * The idea: a desk you work at. A sidebar that carries your spaces and where
 * you stand in each, a command bar, figures with their trend, six months of
 * spending you can read at a glance, and a ledger you can select a row in to
 * see how it was split. The settlement queue sits beside it, so paying and
 * confirming are one glance from the money they move.
 *
 * Real data through ./kit.jsx; nothing here writes.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowDownLeft, ArrowUpRight, ChevronDown, Command, Home as HomeIcon, LayoutGrid, PieChart, Plus, ReceiptText, ScanLine, Search, Users, Wallet, X,
} from "lucide-react";
import Seo from "@/components/Seo";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { Avatar } from "@/components/groups/ui";
import { CAT_ICON, KIND_ICON, money, shortDate, useConceptData } from "./kit";

/** @param {{ label: string, value: string, tone?: string, note?: string, icon?: any }} props */
function Kpi({ label, value, tone = "text-ink", note = "", icon: Icon = null }) {
  return (
    <div className="min-w-[150px] px-5 py-4 first:pl-0">
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">{Icon && <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />}{label}</p>
      <p className={`figure mt-1.5 text-[24px] font-semibold ${tone}`}>{value}</p>
      {note && <p className="mt-0.5 text-[12px] text-ink-3">{note}</p>}
    </div>
  );
}

export default function ConceptWorkspace() {
  const d = useConceptData();
  const navigate = useNavigate();
  const [sel, setSel] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const picked = d.timeline.find((x) => x.id === sel) || null;
  const max = Math.max(1, ...d.months.map((m) => m.total));
  const catMax = Math.max(1, ...d.thisMonth.byCategory.map((c) => c.cents));

  return (
    <div data-concept className="min-h-screen bg-background text-ink md:pl-[72px] lg:pl-[240px]">
      <Seo title="Concept B · Workspace · BillTap" description="Internal design concept." path="/concepts/b" noindex />

      {/* Sidebar: money and spaces */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[72px] flex-col border-r border-hairline bg-canvas-2 md:flex lg:w-[240px]">
        <div className="flex h-14 items-center gap-2.5 px-5">
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-ink-fill font-display text-[13px] font-semibold text-on-ink">B</span>
          <span className="hidden font-display text-[16px] font-semibold tracking-tight lg:inline">BillTap</span>
        </div>
        <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto px-3 pt-3">
          <div className="space-y-0.5">
            <p className="hidden px-2 pb-1 text-[12px] font-medium text-ink-3 lg:block">Money</p>
            {/** @type {any[]} */ ([[LayoutGrid, "Overview", "/concepts/b", true], [ReceiptText, "Bills", "/dashboard"], [Wallet, "Settle up", "/people"], [PieChart, "Spending", "/spending"]]).map(([Icon, label, to, on]) => (
              <button key={label} type="button" onClick={() => navigate(to)} aria-current={on ? "page" : undefined} title={label}
                className={`press flex h-9 w-full items-center justify-center gap-2.5 rounded-[8px] px-2 text-[13.5px] lg:justify-start ${on ? "bg-card-fill font-medium text-ink shadow-sm" : "text-ink-2 hover:bg-card-fill/60 hover:text-ink"}`}>
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /><span className="hidden lg:inline">{label}</span>
              </button>
            ))}
          </div>
          <div className="space-y-0.5">
            <p className="hidden px-2 pb-1 text-[12px] font-medium text-ink-3 lg:block">Spaces</p>
            {d.spaces.map((s) => {
              const Icon = KIND_ICON[s.kind] || KIND_ICON.other;
              return (
                <button key={s.id} type="button" onClick={() => navigate(`/g/${s.id}`)} title={s.name}
                  className="press flex h-9 w-full items-center justify-center gap-2.5 rounded-[8px] px-2 text-[13.5px] text-ink-2 hover:bg-card-fill/60 hover:text-ink lg:justify-start">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden min-w-0 flex-1 truncate text-left lg:inline">{s.name}</span>
                  {s.myNet !== null && s.myNet !== 0 && <span className={`amount hidden text-[12px] lg:inline ${s.myNet > 0 ? "text-owed" : "text-owe"}`}>{money(Math.abs(s.myNet), s.currency)}</span>}
                </button>
              );
            })}
          </div>
        </nav>
        <div className="flex items-center justify-center gap-1 border-t border-hairline p-3 lg:justify-between">
          <span className="hidden text-[12px] text-ink-3 lg:inline">Theme</span>
          <ThemeSwitcher compact />
        </div>
      </aside>

      {/* Command bar */}
      <header className="sticky top-0 z-20 border-b border-hairline bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
          <span className="font-display text-[16px] font-semibold md:hidden">BillTap</span>
          <button type="button" className="press flex h-9 flex-1 items-center gap-2 rounded-[8px] border border-hairline bg-card-fill px-3 text-left text-[13.5px] text-ink-3 sm:max-w-md">
            <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /><span className="flex-1 truncate">Search expenses, people, groups</span>
            <span className="hidden items-center gap-0.5 rounded border border-hairline px-1.5 text-[12px] sm:inline-flex"><Command className="h-3 w-3" aria-hidden="true" />K</span>
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => navigate("/new-receipt")} className="press hidden h-9 items-center gap-2 rounded-[8px] bg-ink-fill px-3.5 text-[13.5px] font-medium text-on-ink sm:inline-flex"><ScanLine className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />Scan receipt</button>
            <div className="relative">
              <button type="button" onClick={() => setNewOpen((o) => !o)} aria-expanded={newOpen} className="press inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-hairline bg-card-fill px-3 text-[13.5px] font-medium text-ink"><Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />New<ChevronDown className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" /></button>
              {newOpen && (
                <div className="absolute right-0 top-11 z-40 w-60 rounded-[10px] border border-hairline bg-card-fill p-1 shadow-lg">
                  {/** @type {any[]} */ ([[ScanLine, "Scan a receipt", "/new-receipt"], [Plus, "Add an expense", "/add"], [Users, "Start a group", "/home?new=1"], [Wallet, "Record a payment", "/people"]]).map(([Icon, label, to]) => (
                    <button key={label} type="button" onClick={() => navigate(to)} className="press flex h-10 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13.5px] text-ink hover:bg-canvas-2"><Icon className="h-4 w-4 text-ink-2" strokeWidth={1.75} aria-hidden="true" />{label}</button>
                  ))}
                </div>
              )}
            </div>
            <span className="md:hidden"><ThemeSwitcher compact /></span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 pb-32 pt-6 sm:px-6 md:pb-16">
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-8">
            {/* Figures with their trend */}
            <section aria-label="Overview" className="overflow-x-auto">
              <div className="flex divide-x divide-hairline border-b border-hairline pb-2">
                <Kpi label="Net position" value={money(d.net, d.cur, true)} note={d.net >= 0 ? "In your favour" : "You owe overall"} />
                <Kpi icon={ArrowDownLeft} label="Owed to you" value={money(d.owed, d.cur)} tone="text-owed" note={((n) => (n === 1 ? "1 person" : `${n} people`))(d.lines.filter((l) => l.dir === "owed").length)} />
                <Kpi icon={ArrowUpRight} label="You owe" value={money(d.owe, d.cur)} tone="text-owe" note={((n) => (n === 1 ? "1 person" : `${n} people`))(d.lines.filter((l) => l.dir === "owe").length)} />
                <Kpi label={`Spent in ${d.thisMonth.long}`} value={money(d.thisMonth.total, d.cur)}
                  note={d.change === null ? "Your share" : `${d.change > 0 ? "+" : "−"}${Math.abs(Math.round(d.change * 100))}% vs ${d.lastMonth.label}`} />
              </div>
            </section>

            {/* Six months, and where this month went */}
            <section aria-label="Spending" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div>
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[14px] font-semibold">Spending, your share</h2>
                  <span className="text-[12px] text-ink-3">Last 6 months</span>
                </div>
                <ul className="sr-only">{d.months.map((m) => <li key={m.month}>{m.long}: {money(m.total, d.cur)}</li>)}</ul>
                <div className="mt-4 grid h-44 grid-cols-6 items-end gap-3 border-b border-hairline" aria-hidden="true">
                  {d.months.map((m, i) => (
                    <div key={m.month} className="group relative flex h-full flex-col justify-end">
                      <span className="amount mb-1 text-center text-[12px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100">{money(m.total, d.cur)}</span>
                      <div className={`rounded-t-[4px] transition-colors ${i === 5 ? "bg-ink-fill" : "bg-ink-3/25 group-hover:bg-ink-3/45"}`} style={{ height: `${Math.max(2, (m.total / max) * 140)}px` }} />
                    </div>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-6 gap-3 text-center text-[12px] text-ink-3">{d.months.map((m, i) => <span key={m.month} className={i === 5 ? "font-semibold text-ink" : ""}>{m.label}</span>)}</div>
              </div>
              <div>
                <h2 className="text-[14px] font-semibold">{d.thisMonth.long} by category</h2>
                <ul className="mt-4 space-y-3">
                  {d.thisMonth.byCategory.slice(0, 5).map((c) => (
                    <li key={c.id}>
                      <div className="flex justify-between text-[13px]"><span className="text-ink-2">{c.label}</span><span className="amount text-ink">{money(c.cents, d.cur)}</span></div>
                      <div className="mt-1.5 h-1 rounded-full bg-canvas-2"><div className="h-full rounded-full bg-ink-3/60" style={{ width: `${(c.cents / catMax) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* The ledger */}
            <section aria-labelledby="ledger">
              <div className="flex items-baseline justify-between pb-3">
                <h2 id="ledger" className="text-[14px] font-semibold">Transactions</h2>
                <span className="text-[12px] text-ink-3">{d.timeline.length} across {d.spaces.length} spaces · select a row</span>
              </div>
              <div className="overflow-hidden rounded-[10px] border border-hairline">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="hidden bg-canvas-2 text-[12px] text-ink-3 sm:table-header-group">
                    <tr><th className="py-2.5 pl-4 font-medium">Date</th><th className="font-medium">Description</th><th className="hidden font-medium lg:table-cell">Paid by</th><th className="hidden font-medium md:table-cell">Status</th><th className="hidden pr-4 text-right font-medium sm:table-cell">Your share</th><th className="pr-4 text-right font-medium">Amount</th></tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {d.timeline.slice(0, 14).map((x) => {
                      const Icon = CAT_ICON[x.category] || CAT_ICON.other;
                      const on = sel === x.id;
                      return (
                        <tr key={x.id} onClick={() => setSel(on ? null : x.id)}
                          className={`cursor-pointer transition-colors ${on ? "bg-canvas-2" : "bg-card-fill hover:bg-canvas-2/60"}`}>
                          <td className="hidden whitespace-nowrap py-3 pl-4 text-ink-3 sm:table-cell">{shortDate(x.day)}</td>
                          <td className="py-3 pl-4 sm:pl-0">
                            {/* The row's keyboard and screen-reader control: a real button with a pressed state. */}
                            <button type="button" aria-pressed={on} onClick={(e) => { e.stopPropagation(); setSel(on ? null : x.id); }} className="flex w-full items-center gap-3 rounded-[8px] text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-canvas-2 text-ink-2"><Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span>
                              <span className="min-w-0"><span className="block truncate font-medium text-ink">{x.title}</span><span className="block truncate text-[12px] text-ink-3">{x.groupName}<span className="sm:hidden"> · {shortDate(x.day)}</span></span></span>
                            </button>
                          </td>
                          <td className="hidden text-ink-2 lg:table-cell">{x.type === "payment" ? "—" : x.payer}</td>
                          <td className="hidden md:table-cell">
                            {x.status === "reported" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-muted px-2 py-0.5 text-[12px] font-medium text-gold-ink"><span className="h-1.5 w-1.5 rounded-full bg-gold" />Awaiting</span>
                              : x.type === "payment" ? <span className="text-[12px] text-ink-3">Confirmed</span> : <span className="text-[12px] text-ink-3">{x.categoryLabel}</span>}
                          </td>
                          <td className="amount hidden pr-4 text-right text-ink-2 sm:table-cell">{x.myShare ? money(x.myShare, x.currency) : "—"}</td>
                          <td className="amount whitespace-nowrap pr-4 text-right font-medium text-ink">{money(x.cents, x.currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Right column: the inspector when a row is picked, else the settlement queue and spaces */}
          <aside className="space-y-8 xl:sticky xl:top-20 xl:self-start">
            {picked && (
              <section aria-label="Selected transaction" className="rounded-[12px] border border-hairline bg-card-fill p-5 shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="text-[12px] text-ink-3">{picked.groupName} · {shortDate(picked.day)}</p><p className="mt-1 truncate text-[16px] font-semibold">{picked.title}</p></div>
                  <button type="button" onClick={() => setSel(null)} aria-label="Close" className="press -mr-2 -mt-2 flex h-9 w-9 items-center justify-center rounded-full text-ink-3 hover:bg-canvas-2"><X className="h-4 w-4" aria-hidden="true" /></button>
                </div>
                <p className="figure mt-4 text-[32px] font-semibold">{money(picked.cents, picked.currency)}</p>
                <p className="text-[13px] text-ink-2">{picked.type === "payment" ? (picked.status === "reported" ? "Reported, waiting to be confirmed" : "Payment, confirmed") : `Paid by ${picked.payer} · ${picked.categoryLabel}`}</p>
                <ul className="mt-5 divide-y divide-hairline border-y border-hairline">
                  {picked.split.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 py-2.5 text-[13.5px]"><Avatar id={s.id} name={s.name} size={24} /><span className="flex-1">{s.name}</span><span className="amount text-ink">{money(s.cents, picked.currency)}</span></li>
                  ))}
                </ul>
                <button type="button" onClick={() => navigate(`/g/${picked.groupId}`)} className="press mt-4 inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-hairline px-3 text-[13px] font-medium">Open in {picked.groupName}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
              </section>
            )}

            <section aria-labelledby="queue">
              <h2 id="queue" className="text-[14px] font-semibold">Settlement queue</h2>
              <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
                {d.attention.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-3">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-gold" />
                    <span className="min-w-0 flex-1 text-[13px] text-ink-2"><span className="font-medium text-ink">{a.from}</span> sent you <span className="amount text-ink">{money(a.cents, a.currency)}</span><span className="block text-[12px] text-ink-3">{a.groupName} · to confirm</span></span>
                    <button type="button" onClick={() => navigate(`/g/${a.groupId}`)} className="press h-8 rounded-[7px] bg-ink-fill px-2.5 text-[12.5px] font-medium text-on-ink">Review</button>
                  </li>
                ))}
                {d.lines.slice(0, 5).map((l) => (
                  <li key={l.key} className="flex items-center gap-3 py-3">
                    <Avatar id={l.member} name={l.name} size={28} />
                    <span className="min-w-0 flex-1 text-[13px] text-ink-2">{l.dir === "owe" ? <>You owe <span className="font-medium text-ink">{l.name}</span></> : <><span className="font-medium text-ink">{l.name}</span> owes you</>}<span className="block text-[12px] text-ink-3">{l.group.name}</span></span>
                    <span className={`amount text-[13.5px] font-medium ${l.dir === "owe" ? "text-owe" : "text-owed"}`}>{money(l.cents, l.currency)}</span>
                    <button type="button" onClick={() => navigate(`/g/${l.group.id}`)} className="press h-8 rounded-[7px] border border-hairline px-2.5 text-[12.5px] font-medium">{l.dir === "owe" ? "Pay" : "Remind"}</button>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="spaces-b">
              <h2 id="spaces-b" className="text-[14px] font-semibold">Spaces</h2>
              <ul className="mt-3 space-y-5">
                {d.spaces.map((s) => {
                  const Icon = KIND_ICON[s.kind] || KIND_ICON.other;
                  return (
                    <li key={s.id}>
                      <button type="button" data-no-constraint onClick={() => navigate(`/g/${s.id}`)} className="press w-full text-left">
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 text-ink-3" strokeWidth={1.75} aria-hidden="true" />
                          <span className="flex-1 truncate text-[14px] font-medium">{s.name}</span>
                          {s.recentlyActive && <span className="inline-flex items-center gap-1 text-[12px] text-gold-ink"><span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />active</span>}
                          <span className="flex -space-x-1">{s.members.slice(0, 4).map((m) => <span key={m.id} className="rounded-full ring-2 ring-background"><Avatar id={m.id} name={m.name} size={20} /></span>)}</span>
                        </span>
                        <span className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
                          <span><span className="block text-ink-3">Spent</span><span className="amount text-ink">{money(s.spent, s.currency)}</span></span>
                          <span><span className="block text-ink-3">Outstanding</span><span className="amount text-ink">{money(s.outstanding, s.currency)}</span></span>
                          <span className="text-right"><span className="block text-ink-3">You</span><span className={`amount ${s.myNet > 0 ? "text-owed" : s.myNet < 0 ? "text-owe" : "text-ink-2"}`}>{s.myNet === null ? "—" : s.myNet === 0 ? "Settled" : money(s.myNet, s.currency, true)}</span></span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </aside>
        </div>
      </main>

      {/* Phone tab bar: solid, and the page pads for it */}
      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-hairline bg-background md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {/** @type {any[]} */ ([[HomeIcon, "Overview", "/concepts/b"], [ReceiptText, "Bills", "/dashboard"], [ScanLine, "Scan", "/new-receipt"], [Wallet, "Settle", "/people"], [PieChart, "Spending", "/spending"]]).map(([Icon, label, to], i) => (
          <button key={label} type="button" onClick={() => navigate(to)} aria-current={i === 0 ? "page" : undefined} className={`press flex h-14 flex-col items-center justify-center gap-0.5 text-[12px] font-medium ${i === 0 ? "text-ink" : "text-ink-3"}`}>
            {i === 2 ? <span className="flex h-8 w-12 items-center justify-center rounded-full bg-ink-fill text-on-ink"><Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></span> : <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}{label}
          </button>
        ))}
      </nav>
    </div>
  );
}
