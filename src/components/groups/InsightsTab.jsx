/**
 * Where the money went.
 *
 * Free: this month and last month by category, and each person's share; for a
 * trip, the whole trip's cost and cost per person; and a spreadsheet (CSV)
 * export of every entry, because your own records are yours. Pro ($3.99/mo or
 * $29.99/yr) adds every month side by side and all-time totals. When the group's creator is on Pro, everybody in the group gets it:
 * the bookkeeper pays once and nobody else has to subscribe.
 *
 * Balances, every split mode, repeating expenses and settling up are free
 * regardless. Charging for the core of the product is the thing people leave
 * the incumbent over.
 */
import { useState } from "react";
import { Download, Lock, Plane, Sparkles } from "lucide-react";
import { spendingSummary } from "../../../shared/group-ledger.js";
import { monthLabel } from "./ActivityTab";
import { Avatar, CARD_STYLE } from "./ui";
import { t } from "../../../shared/i18n.js";

export default function InsightsTab({ group, entries, members, pro, groupPro, onExport, onUpgrade, money }) {
  const unlocked = pro || groupPro;
  const ids = members.map((m) => m.id);
  const now = new Date();
  const ym = (d) => d.toISOString().slice(0, 7);
  const thisMonth = ym(now);
  const lastMonth = ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  const trip = group.kind === "trip";
  const [range, setRange] = useState(trip ? "all" : "this");
  const period = range === "this" ? { from: `${thisMonth}-01` } : range === "last" ? { from: `${lastMonth}-01`, to: `${lastMonth}-31` } : {};
  const s = spendingSummary(ids, entries, period);
  const all = spendingSummary(ids, entries);
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.cents));
  const maxMonth = Math.max(1, ...all.byMonth.map((m) => m.cents));
  const people = members.filter((m) => !m.left).length || 1;
  // A trip's whole cost is the point of a trip group, so it is free.
  const allLocked = range === "all" && !unlocked && !trip;
  const days = (() => {
    const dates = entries.filter((e) => e.type === "expense").map((e) => e.occurred_on).sort();
    if (!dates.length) return 0;
    return Math.round((Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000) + 1;
  })();

  return (
    <div className="space-y-5">
      <div className="flex gap-2 flex-wrap">
        {[["this", t("This month")], ["last", t("Last month")], ["all", trip ? t("Whole trip") : t("All time")]].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)} className={`press px-3 h-9 rounded-full text-sm font-semibold border ${range === k ? "bg-primary text-primary-foreground border-transparent" : "text-muted-foreground border-border"}`}>
            {label}{k === "all" && !unlocked && !trip && <Lock className="inline w-3 h-3 ml-1 -mt-0.5" aria-label="Pro" />}
          </button>
        ))}
      </div>

      {allLocked ? (
        <ProCard onUpgrade={onUpgrade} />
      ) : (
        <>
          <div className="rounded-2xl p-5" style={CARD_STYLE}>
            <p className="text-sm text-muted-foreground">{trip && range === "all" ? t("The trip cost") : (range === "this" ? t("Spent this month") : range === "last" ? t("Spent last month") : t("Spent"))}</p>
            <p className="mono text-3xl font-semibold tabular-nums text-foreground">{money(s.spent)}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.count === 1 ? t("1 expense · repayments not counted") : t("{n} expenses · repayments not counted", { n: s.count })}</p>
            {trip && range === "all" && s.spent > 0 && (
              <div className="grid grid-cols-2 gap-3 mt-4">
                <div className="rounded-xl p-3" style={{ background: "hsl(var(--primary) / 0.08)" }}>
                  <p className="text-xs text-muted-foreground flex items-center gap-1"><Plane className="w-3 h-3" aria-hidden="true" />{" "}{t("Per person")}</p>
                  <p className="mono text-lg font-semibold">{money(Math.round(s.spent / people))}</p>
                </div>
                <div className="rounded-xl p-3" style={{ background: "hsl(var(--primary) / 0.08)" }}>
                  <p className="text-xs text-muted-foreground">{days === 1 ? t("Per day (1 day)") : t("Per day ({n} days)", { n: days })}</p>
                  <p className="mono text-lg font-semibold">{money(Math.round(s.spent / Math.max(1, days)))}</p>
                </div>
              </div>
            )}
          </div>

          {s.byCategory.length > 0 && (
            <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE}>
              <h2 className="text-sm font-semibold text-foreground">{t("By category")}</h2>
              {s.byCategory.map((c) => (
                <div key={c.id}>
                  <div className="flex justify-between text-sm mb-1"><span className="text-muted-foreground">{c.label}</span><span className="mono tabular-nums">{money(c.cents)}</span></div>
                  <div className="h-2 rounded-full bg-foreground/5"><div className="h-2 rounded-full bg-primary" style={{ width: `${(c.cents / maxCat) * 100}%` }} /></div>
                </div>
              ))}
            </section>
          )}

          <section className="rounded-2xl p-5 space-y-2" style={CARD_STYLE}>
            <h2 className="text-sm font-semibold text-foreground">{t("Each person")}</h2>
            {members.filter((m) => s.byMember[m.id]?.share || s.byMember[m.id]?.paid).map((m) => (
              <div key={m.id} className="flex items-center gap-3 text-sm">
                <Avatar id={m.id} name={m.name} size={26} />
                <span className="flex-1 min-w-0 truncate">{m.name}</span>
                <span className="text-muted-foreground">{t("share")}{" "}<span className="mono text-foreground">{money(s.byMember[m.id].share)}</span></span>
                <span className="text-muted-foreground hidden sm:inline">{t("paid")}{" "}<span className="mono text-foreground">{money(s.byMember[m.id].paid)}</span></span>
              </div>
            ))}
            {!s.count && <p className="text-sm text-muted-foreground">{t("Nothing spent in this period.")}</p>}
          </section>
        </>
      )}

      <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">{t("Month by month")}</h2>
          {!unlocked && <span className="text-[11px] font-bold text-primary flex items-center gap-1"><Lock className="w-3 h-3" aria-hidden="true" />{" "}{t("PRO")}</span>}
          {groupPro && !pro && <span className="text-[11px] font-bold text-primary">{t("Pro, via this group")}</span>}
        </div>
        {unlocked ? (
          <div className="flex items-end gap-1.5 h-32" aria-label={t("Spending by month")}>
            {all.byMonth.slice(-12).map((m) => (
              <div key={m.month} className="flex-1 h-full flex flex-col justify-end items-center gap-1" title={`${monthLabel(m.month)}: ${money(m.cents)}`}>
                <div className="w-full rounded-t-md bg-primary" style={{ height: `${Math.max(4, (m.cents / maxMonth) * 100)}%` }} />
                <span className="text-[10px] text-muted-foreground">{m.month.slice(5)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("See every month side by side and spot the one that ran over. Part of BillTap Pro, and when the person who made the group has Pro, everyone in it gets this.")}</p>
        )}
        {!unlocked && (
          <button type="button" onClick={onUpgrade} className="press w-full h-11 rounded-xl border border-border text-sm font-semibold flex items-center justify-center gap-2 hover:bg-foreground/5">
            <Lock className="w-4 h-4" aria-hidden="true" />{" "}{t("Unlock month-by-month with Pro")}
          </button>
        )}
      </section>
      <button
        type="button"
        onClick={onExport}
        disabled={!entries.length}
        className="press w-full h-11 rounded-xl border border-border text-sm font-semibold flex items-center justify-center gap-2 hover:bg-foreground/5 disabled:opacity-50"
      >
        <Download className="w-4 h-4" aria-hidden="true" />{" "}{t("Export to spreadsheet (CSV)")}
      </button>
      <p className="text-xs text-muted-foreground text-center">{t("Balances, splits, settling up and your export are free forever")}</p>
    </div>
  );
}

function ProCard({ onUpgrade }) {
  return (
    <div className="rounded-2xl p-5 space-y-3" style={{ background: "linear-gradient(135deg, hsl(var(--primary) / 0.14), hsl(var(--primary) / 0.02))", border: "1px solid hsl(var(--primary) / 0.3)" }}>
      <p className="font-bold text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />{" "}{t("All-time insights are part of Pro")}</p>
      <p className="text-sm text-muted-foreground">{t("Every month's trend and all-time totals by category and person. $3.99/month or $29.99/year, and one subscription covers everyone in the groups you make.")}</p>
      <button type="button" onClick={onUpgrade} className="press w-full h-11 rounded-xl bg-primary text-primary-foreground font-semibold">{t("See Pro")}</button>
    </div>
  );
}
