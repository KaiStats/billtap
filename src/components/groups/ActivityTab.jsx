/**
 * Every expense and payment, newest first, by month, with what each one means
 * for you. Repeating expenses are listed first so they can be stopped.
 */
import { useMemo, useState } from "react";
import {
  Car, Home as HomeIcon, Plane, Receipt, Repeat, Search, ShoppingCart, Ticket, Tv, Utensils, Wallet, Zap,
} from "lucide-react";
import { formatCents, localDate, nextDate } from "../../../shared/group-ledger.js";
import { matchesQuery } from "../../../shared/search.js";
import { inputBase } from "./ui";
import { dateLocale, t } from "../../../shared/i18n.js";

const CATEGORY_ICON = {
  rent: HomeIcon, utilities: Zap, groceries: ShoppingCart, dining: Utensils, travel: Plane,
  transport: Car, entertainment: Ticket, subscriptions: Tv, household: HomeIcon, other: Receipt,
};
const METHOD_LABEL = { venmo: "Venmo", cashapp: "Cash App", zelle: "Zelle", paypal: "PayPal", cash: "Cash", other: "Payment" };

export const monthLabel = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(dateLocale(), { month: "long", year: "numeric", timeZone: "UTC" });
};
export const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(dateLocale(), { month: "short", day: "numeric", timeZone: "UTC" });

export default function ActivityTab({ entries, group, me, nameOf, canEdit, onOpen, onDelete, onStopRule, money }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => (query.trim() ? entries.filter((e) => matchesQuery(e, group, query)) : entries), [entries, group, query]);
  const byMonth = useMemo(() => {
    const out = new Map();
    for (const e of shown) {
      const k = String(e.occurred_on).slice(0, 7);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(e);
    }
    return [...out.entries()];
  }, [shown]);
  const today = localDate();
  const rules = group.recurring || [];

  return (
    <div className="space-y-5">
      {rules.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{t("Repeating")}</h2>
          {rules.map((r) => (
            <div key={r.id} className="rounded-2xl p-4 flex items-center gap-3 bg-card-fill border border-card-edge shadow-surface">
              <Repeat className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground truncate">{r.template?.description}</p>
                <p className="text-xs text-muted-foreground">{t("{amount} · next {value}", { amount: money(r.template?.amount_cents), value: nextDate(r, today) ? dayLabel(nextDate(r, today)) : "—" })}</p>
              </div>
              {canEdit && <button type="button" onClick={() => onStopRule(r.id)} className="press h-9 px-3 rounded-lg border border-border text-sm font-semibold hover:bg-foreground/5">{t("Stop")}</button>}
            </div>
          ))}
        </section>
      )}
      {entries.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input type="search" aria-label={t("Search this group")} placeholder={t("Search: tacos, Ana, $45, October…")} className={`${inputBase} w-full pl-9`} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      {!entries.length && <p className="text-sm text-muted-foreground text-center py-10">{t("No expenses yet.")}</p>}
      {entries.length > 0 && !shown.length && <p className="text-sm text-muted-foreground text-center py-6">{t("Nothing matches “{query}”.", { query: query })}</p>}
      {byMonth.map(([month, list]) => (
        <section key={month} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{monthLabel(month)}</h2>
          <div className="rounded-2xl divide-y divide-foreground/5 bg-card-fill border border-card-edge shadow-surface">
            {list.map((e) => {
              const Icon = e.type === "payment" ? Wallet : (CATEGORY_ICON[e.category] || Receipt);
              const payers = Object.keys(e.paid || {});
              const myShare = me ? (e.owed?.[me] || 0) : 0;
              const myPaid = me ? (e.paid?.[me] || 0) : 0;
              const net = myPaid - myShare;
              const status = e.type === "payment" && e.status && e.status !== "confirmed" ? e.status : null;
              return (
                <div key={e.id} className={`flex items-center gap-3 px-4 py-3 ${status === "rejected" ? "opacity-50" : ""}`}>
                  <button type="button" onClick={() => onOpen(e)} className="flex items-center gap-3 flex-1 min-w-0 text-left" aria-label={`${e.description}, ${money(e.amount_cents)}`}>
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-primary" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-foreground truncate flex items-center gap-1.5">
                        <span className="truncate">{e.description}</span>
                        {e.recurring_id && <Repeat className="w-3 h-3 text-muted-foreground shrink-0" aria-label={t("repeating")} />}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {dayLabel(e.occurred_on)} · {e.type === "payment"
                          ? `${METHOD_LABEL[e.method] || t("Payment")}${status === "reported" ? t(" · waiting to be confirmed") : status === "rejected" ? t(" · not received") : ""}`
                          : t("{name} paid {amount}", { name: payers.map(nameOf).join(" + "), amount: money(e.amount_cents) })}
                        {e.orig_currency && ` · ${t("{amount} at {rate}", { amount: formatCents(e.orig_amount_cents, { currency: e.orig_currency }), rate: Number(e.fx_rate) })}`}
                      </p>
                    </div>
                  </button>
                  <div className="text-right shrink-0">
                    {e.type === "expense" && me ? (
                      net === 0 && !myShare ? <span className="text-xs text-muted-foreground">{t("not involved")}</span> : (
                        <>
                          <p className="text-[11px] text-muted-foreground">{net >= 0 ? t("you lent") : t("you owe")}</p>
                          <p className={`mono tabular-nums text-sm font-semibold ${net >= 0 ? "text-owed" : "text-owe"}`}>{money(Math.abs(net))}</p>
                        </>
                      )
                    ) : (
                      <p className="mono tabular-nums text-sm font-semibold text-foreground">{money(e.amount_cents)}</p>
                    )}
                    {canEdit && e.type === "payment" && (
                      <button type="button" onClick={() => onDelete(e)} className="text-[11px] text-muted-foreground underline">{t("remove")}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
