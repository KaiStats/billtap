/**
 * Balances: who owes whom, as the fewest payments that settle everyone, plus
 * the payments people say they have sent and nobody has confirmed yet.
 *
 * "On its way" is its own section on purpose. A reported payment is not money
 * received, so it does not touch a balance; it sits here, visible to everyone,
 * until the person keeping the books confirms it arrived or says it did not.
 */
import Illustration from "@/components/Illustration";
import { Bell, CheckCircle2, Clock, Sparkles, XCircle } from "lucide-react";
import { Avatar } from "./ui";
import { t } from "../../../shared/i18n.js";
import { tx } from "@/lib/tx";

const METHOD = { venmo: "Venmo", cashapp: "Cash App", zelle: "Zelle", paypal: "PayPal", cash: "cash", other: "" };

export default function BalancesTab({ plan, bal, members, me, nameOf, canEdit, onPay, onRemind, empty, onAdd, pending, onDecide, money }) {
  if (empty) {
    return (
      <div className="text-center py-12 rounded-2xl space-y-3 bg-card-fill border border-card-edge shadow-surface">
        <Sparkles className="w-8 h-8 text-primary mx-auto" aria-hidden="true" />
        <p className="font-bold text-foreground">{t("Nothing here yet")}</p>
        <p className="text-sm text-muted-foreground max-w-xs mx-auto">{t("Add the first expense. No daily limits and no waiting between entries.")}</p>
        {canEdit && <button type="button" onClick={onAdd} className="press px-5 h-11 rounded-xl bg-primary text-primary-foreground font-semibold">{t("Add an expense")}</button>}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{t("On its way")}</h2>
          {pending.map((p) => {
            const from = Object.keys(p.paid || {})[0];
            const to = Object.keys(p.owed || {})[0];
            return (
              <div key={p.id} className="rounded-2xl p-4 space-y-3 bg-notice/8 border border-notice/35">
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 shrink-0 text-notice-ink" aria-hidden="true" />
                  <p className="flex-1 text-sm">
                    {(() => {
                      const who = (text) => <span className="font-semibold text-foreground">{text}</span>;
                      const amount = <span className="mono font-semibold text-foreground">{money(p.amount_cents)}</span>;
                      const line = from === me
                        ? tx("{you} say you sent {to} {amount}", { you: who(t("You")), to: who(nameOf(to)), amount })
                        : to === me
                          ? tx("{from} says they sent you {amount}", { from: who(nameOf(from)), amount })
                          : tx("{from} says they sent {to} {amount}", { from: who(nameOf(from)), to: who(nameOf(to)), amount });
                      return <span className="text-muted-foreground">{line}{METHOD[p.method] ? <>{" "}{t("by {method}", { method: METHOD[p.method] })}</> : null}</span>;
                    })()}
                  </p>
                </div>
                {canEdit ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => onDecide(p, "confirm")} className="press h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />{" "}{t("It arrived")}
                    </button>
                    <button type="button" onClick={() => onDecide(p, "reject")} className="press h-10 rounded-lg border border-border text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-foreground/5">
                      <XCircle className="w-4 h-4" aria-hidden="true" />{" "}{t("Not received")}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("Waiting for whoever keeps the books to confirm it arrived. Balances change once they do.")}</p>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{t("To settle everyone up")}</h2>
        {plan.length === 0 && (
          <div className="rounded-2xl p-5 text-center bg-card-fill border border-card-edge shadow-surface">
            <Illustration name="settled-high-five" className="w-36 mx-auto mb-2" />
            <p className="font-semibold text-foreground">{t("Everyone is square.")}</p>
            <p className="text-sm text-muted-foreground">{t("Nobody owes anybody in this group right now.")}</p>
          </div>
        )}
        {plan.map((s) => {
          const mine = s.from === me;
          const owedToMe = s.to === me;
          return (
            // Wraps: below ~360px the buttons drop to their own line rather than
            // squeezing "Ana owes you" into one word per line (found at 320px).
            <div key={`${s.from}-${s.to}`} className="rounded-2xl p-4 flex flex-wrap items-center gap-3 bg-card-fill border border-card-edge shadow-surface">
              <Avatar id={s.from} name={nameOf(s.from)} />
              <div className="flex-1 min-w-36 text-sm">
                <span className="text-muted-foreground">
                  {mine
                    ? tx("{you} owe {to}", { you: <span className="font-semibold text-foreground">{t("You")}</span>, to: <span className="font-semibold text-foreground">{nameOf(s.to)}</span> })
                    : owedToMe
                      ? tx("{from} owes you", { from: <span className="font-semibold text-foreground">{nameOf(s.from)}</span> })
                      : tx("{from} owes {to}", { from: <span className="font-semibold text-foreground">{nameOf(s.from)}</span>, to: <span className="font-semibold text-foreground">{nameOf(s.to)}</span> })}
                </span>
                <div className={`mono tabular-nums text-lg font-semibold ${mine ? "text-owe" : owedToMe ? "text-owed" : "text-ink"}`}>{money(s.cents)}</div>
              </div>
              {(owedToMe || mine || canEdit) && (
                <div className="flex gap-2 ml-auto">
                  {owedToMe ? (
                    <button type="button" onClick={() => onRemind(s)} className="press h-9 px-3 rounded-lg border border-card-edge bg-card text-ink text-sm font-semibold flex items-center gap-1.5 hover:bg-secondary"><Bell className="w-4 h-4" aria-hidden="true" />{" "}{t("Remind")}</button>
                  ) : null}
                  {(mine || canEdit) && (
                    <button type="button" onClick={() => onPay(s)} className="press h-9 px-3 rounded-lg bg-primary/15 text-primary text-sm font-semibold">{mine ? t("Pay") : t("Record")}</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {plan.length > 1 && <p className="text-xs text-muted-foreground">{t("Debts are simplified to the fewest payments. Free, always.")}</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{t("Everyone")}</h2>
        <div className="rounded-2xl divide-y divide-foreground/5 bg-card-fill border border-card-edge shadow-surface">
          {members.filter((m) => !m.left || bal[m.id]).map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar id={m.id} name={m.name} />
              <span className="flex-1 min-w-0 truncate text-foreground">{m.name}{m.id === me && <span className="text-muted-foreground">{" "}{t("(you)")}</span>}{m.left && <span className="text-muted-foreground">{" "}{t("· left")}</span>}</span>
              <span className={`mono tabular-nums text-sm ${bal[m.id] > 0 ? "text-owed" : bal[m.id] < 0 ? "text-owe" : "text-ink-2"}`}>
                {bal[m.id] > 0 ? t("gets back {amount}", { amount: money(bal[m.id]) }) : bal[m.id] < 0 ? t("owes {amount}", { amount: money(-bal[m.id]) }) : t("settled")}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
