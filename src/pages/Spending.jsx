/**
 * Your spending over time: your own share of everything you split, across
 * every group and the meals saved to your account (shared/spending.js).
 *
 * Free: this month and last month, by category and by group. Pro ($3.99/mo or
 * $29.99/yr): the last 12 months and all time, month by month, monthly budgets
 * per category, and a download of everything as a backup. The free months are
 * the useful ones; Pro is for people who want the long view.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Download, Lock, Sparkles } from "lucide-react";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import { useMyGroups } from "@/lib/useMyGroups";
import { useGroupsOverview } from "@/lib/useGroupsOverview";
import Seo from "@/components/Seo";
import { CARD_STYLE, Chip, inputBase } from "@/components/groups/ui";
import { monthLabel } from "@/components/groups/ActivityTab";
import { formatCents, localDate, toCents } from "../../shared/group-ledger.js";
import { monthRange, overBudget, yourSpending } from "../../shared/spending.js";

const BUDGETS = "billtap-budgets";
/** The bright theme's category colours (src/index.css), one per category. */
const CAT_COLOR = {
  rent: "violet", utilities: "gold", groceries: "lime", dining: "tangerine", travel: "sky",
  transport: "sky", entertainment: "pink", subscriptions: "violet", household: "lime",
};
const readBudgets = () => { try { return JSON.parse(localStorage.getItem(BUDGETS) || "{}") || {}; } catch { return {}; } };

export default function Spending() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { groups } = useMyGroups();
  const overview = useGroupsOverview(groups);
  const [period, setPeriod] = useState("this");
  const [currency, setCurrency] = useState(null);
  const [budgets, setBudgets] = useState(readBudgets);
  const today = localDate();

  const { data: plan } = useQuery({ queryKey: ["my-plan"], queryFn: async () => (await invoke("getMyPlan", {}))?.data ?? { pro: false }, staleTime: 60_000 });
  const pro = Boolean(plan?.pro);
  const { data: splits = [] } = useQuery({
    queryKey: ["my-splits", isAuthenticated],
    queryFn: async () => (isAuthenticated ? (await invoke("listMySplits", {}))?.data?.splits || [] : []),
    staleTime: 60_000,
  });

  const ranges = {
    this: { ...monthRange(today, 0), label: "This month", pro: false },
    last: { ...monthRange(today, -1), label: "Last month", pro: false },
    year: { from: monthRange(today, -11).from, to: monthRange(today, 0).to, label: "12 months", pro: true },
    all: { from: undefined, to: undefined, label: "All time", pro: true },
  };
  const range = ranges[period];
  const locked = range.pro && !pro;
  const result = useMemo(
    () => yourSpending({ loaded: overview.loaded, splits, from: range.from, to: range.to }),
    [overview.loaded, splits, range.from, range.to],
  );
  const thisMonth = useMemo(() => yourSpending({ loaded: overview.loaded, splits, ...monthRange(today, 0) }), [overview.loaded, splits, today]);
  const curs = Object.keys(result.currencies);
  const cur = currency && result.currencies[currency] ? currency : curs[0] || "USD";
  const data = result.currencies[cur];
  const money = (c) => formatCents(c, { currency: cur });
  const maxCat = Math.max(1, ...(data?.byCategory || []).map((c) => c.cents));
  const maxMonth = Math.max(1, ...(data?.byMonth || []).map((m) => m.cents));
  const curBudgets = budgets[cur] || {};
  const over = pro ? overBudget(thisMonth.currencies[cur], curBudgets) : [];

  const setBudget = (cat, text) => {
    const cents = toCents(text);
    const next = { ...budgets, [cur]: { ...curBudgets } };
    if (Number.isInteger(cents) && cents > 0) next[cur][cat] = cents; else delete next[cur][cat];
    setBudgets(next);
    try { localStorage.setItem(BUDGETS, JSON.stringify(next)); } catch { /* this visit only */ }
  };

  const downloadAll = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      groups: overview.loaded.map(({ group, entries, me }) => ({ group: { id: group.id, name: group.name, currency: group.currency, members: group.members }, me, entries })),
      meal_splits: splits,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `billtap-backup-${today}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="max-w-2xl mx-auto px-5 pt-8 pb-32 space-y-5">
      <Seo title="Spending · BillTap" description="Your share of everything you split, by month and category." path="/spending" noindex />
      <header>
        <h1 className="font-display text-3xl font-bold text-foreground tracking-tight">Spending</h1>
        <p className="text-muted-foreground text-sm mt-1">Your share of everything you split. Not what you fronted for others.</p>
      </header>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
        {Object.entries(ranges).map(([k, r]) => (
          <Chip key={k} active={period === k} onClick={() => setPeriod(k)}>
            {r.label}{r.pro && !pro && <Lock className="inline w-3 h-3 ml-1 -mt-0.5" aria-label="Pro" />}
          </Chip>
        ))}
      </div>
      {curs.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Currency">
          {curs.map((c) => <Chip key={c} active={cur === c} onClick={() => setCurrency(c)}>{c}</Chip>)}
        </div>
      )}

      {overview.loading ? (
        <div className="h-32 rounded-2xl bg-foreground/5 animate-pulse" aria-busy="true" />
      ) : locked ? (
        <section className="rounded-2xl p-5 space-y-3" style={{ background: "linear-gradient(135deg, hsl(var(--primary) / 0.14), hsl(var(--primary) / 0.02))", border: "1px solid hsl(var(--primary) / 0.3)" }}>
          <p className="font-bold text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" aria-hidden="true" /> The long view is part of Pro</p>
          <p className="text-sm text-muted-foreground">Twelve months and all time, month by month, monthly budgets per category, and a download of everything. $3.99/month or $29.99/year. This month and last month stay free.</p>
          <button type="button" onClick={() => navigate("/split-bills#pricing")} className="press w-full h-11 rounded-xl bg-primary text-primary-foreground font-semibold">See Pro</button>
        </section>
      ) : !data ? (
        <section className="rounded-2xl p-6" style={CARD_STYLE}>
          <p className="font-semibold text-foreground">Nothing in {range.label.toLowerCase()}</p>
          <p className="text-sm text-muted-foreground mt-1">Expenses you share in a group show up here as your share of each.</p>
        </section>
      ) : (
        <>
          <section className="rounded-2xl p-5" style={CARD_STYLE} aria-label="Total">
            <p className="text-xs text-muted-foreground">{range.label}{range.from ? ` · ${range.from} to ${range.to}` : ""}</p>
            <p className="mono text-3xl font-semibold tabular-nums text-foreground mt-1">{money(data.total)}</p>
            <p className="text-sm text-muted-foreground">{data.count} expense{data.count === 1 ? "" : "s"}</p>
          </section>

          {over.length > 0 && (
            <section className="rounded-2xl p-4 space-y-1" style={{ background: "hsl(var(--notice) / 0.1)", border: "1px solid hsl(var(--notice) / 0.35)" }} aria-label="Over budget">
              {over.map((c) => (
                <p key={c.id} className="text-sm" style={{ color: "var(--notice-text)" }}>{c.label}: {money(c.cents)} this month, {money(c.over)} over your {money(c.budget)} budget</p>
              ))}
            </section>
          )}

          <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE} aria-label="By category">
            <h2 className="text-sm font-semibold text-foreground">By category</h2>
            {data.byCategory.map((c) => (
              <div key={c.id}>
                <div className="flex justify-between text-sm"><span className="text-foreground">{c.label}</span><span className="mono tabular-nums text-foreground">{money(c.cents)}</span></div>
                <div className="h-2 rounded-full bg-foreground/5 mt-1"><div className="h-2 rounded-full" style={{ width: `${Math.max(3, (c.cents / maxCat) * 100)}%`, background: CAT_COLOR[c.id] ? `hsl(var(--cat-${CAT_COLOR[c.id]}))` : "hsl(var(--primary))" }} /></div>
              </div>
            ))}
          </section>

          <section className="rounded-2xl divide-y divide-foreground/5" style={CARD_STYLE} aria-label="By group">
            <h2 className="text-sm font-semibold text-foreground px-5 pt-4 pb-2">By group</h2>
            {data.byGroup.map((g) => (
              <button key={g.id} type="button" disabled={g.id === "splits"} onClick={() => navigate(g.id === "splits" ? "/dashboard" : `/g/${g.id}`)} className="press w-full text-left flex items-center justify-between px-5 py-3 hover:bg-foreground/5">
                <span className="text-sm text-foreground truncate">{g.name}</span>
                <span className="mono tabular-nums text-sm font-semibold text-foreground">{money(g.cents)}</span>
              </button>
            ))}
          </section>

          {range.pro && data.byMonth.length > 0 && (
            <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE} aria-label="Month by month">
              <h2 className="text-sm font-semibold text-foreground">Month by month</h2>
              <div className="flex items-end gap-1.5 h-32">
                {data.byMonth.slice(-12).map((m) => (
                  <div key={m.month} className="flex-1 h-full flex flex-col justify-end items-center gap-1" title={`${monthLabel(m.month)}: ${money(m.cents)}`}>
                    <div className="w-full rounded-t-md bg-primary" style={{ height: `${Math.max(4, (m.cents / maxMonth) * 100)}%` }} />
                    <span className="text-[10px] text-muted-foreground">{m.month.slice(5)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {pro && data && (
        <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE} aria-label="Monthly budgets">
          <h2 className="text-sm font-semibold text-foreground">Monthly budgets ({cur})</h2>
          <p className="text-xs text-muted-foreground">Set a limit for your share in a category. You&apos;ll see a note here when this month goes over. Kept on this phone.</p>
          {data.byCategory.map((c) => (
            <label key={c.id} className="flex items-center gap-3">
              <span className="flex-1 text-sm text-foreground">{c.label}</span>
              <input inputMode="decimal" aria-label={`Monthly budget for ${c.label}`} placeholder="No limit" className={`${inputBase} w-28 text-right mono`}
                defaultValue={curBudgets[c.id] ? (curBudgets[c.id] / 100).toFixed(2) : ""}
                onBlur={(e) => setBudget(c.id, e.target.value)} />
            </label>
          ))}
        </section>
      )}

      <button type="button" onClick={pro ? downloadAll : () => navigate("/split-bills#pricing")} disabled={pro && !overview.loaded.length}
        className="press w-full h-11 rounded-xl border border-border text-sm font-semibold flex items-center justify-center gap-2 hover:bg-foreground/5 disabled:opacity-50">
        {pro ? <><Download className="w-4 h-4" aria-hidden="true" /> Download everything (backup)</> : <><Lock className="w-4 h-4" aria-hidden="true" /> Download everything with Pro</>}
      </button>

      {(result.unknownSplits > 0 || result.skippedGroups > 0) && (
        <p className="text-xs text-muted-foreground">
          {result.skippedGroups > 0 && <>{result.skippedGroups} group{result.skippedGroups === 1 ? " isn't" : "s aren't"} counted: open {result.skippedGroups === 1 ? "it" : "each"} and tap your name. </>}
          {result.unknownSplits > 0 && <>{result.unknownSplits} bill{result.unknownSplits === 1 ? "" : "s"} you hosted {result.unknownSplits === 1 ? "isn't" : "aren't"} counted, because your own share of {result.unknownSplits === 1 ? "it" : "them"} wasn&apos;t recorded.</>}
        </p>
      )}
    </div>
  );
}
