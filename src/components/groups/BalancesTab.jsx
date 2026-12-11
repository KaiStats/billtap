/**
 * Balances: who owes whom, as the fewest payments that settle everyone, plus
 * the payments people say they have sent and nobody has confirmed yet.
 * Who everyone is and what each paid moved to the Members tab (Dec 2026).
 *
 * "On its way" is its own section on purpose. A reported payment is not money
 * received, so it does not touch a balance; it sits here, visible to everyone,
 * until the person keeping the books confirms it arrived or says it did not.
 */
import { Bell, CheckCircle2, XCircle } from "lucide-react";
import { Avatar } from "./ui";
import { t } from "../../../shared/i18n.js";
import { tx } from "@/lib/tx";
import { Button } from "@/components/ui/button";

const METHOD = { venmo: "Venmo", cashapp: "Cash App", zelle: "Zelle", paypal: "PayPal", cash: "cash", other: "" };

export default function BalancesTab({ plan, me, nameOf, canEdit, onPay, onRemind, empty, onAdd, pending, onDecide, money }) {
  if (empty) {
    return (
      <div className="border-y border-hairline py-10 text-center">
        <p className="font-display text-lg font-semibold tracking-tight text-ink">{t("Nothing here yet")}</p>
        <p className="mx-auto mt-1 max-w-xs text-[14px] text-ink-2">{t("Add the first expense. No daily limits and no waiting between entries.")}</p>
        {canEdit && <Button type="button" variant="ink" size="action" onClick={onAdd} className="mt-5">{t("Add an expense")}</Button>}
      </div>
    );
  }
  return (
    <div className="space-y-10">
      {pending.length > 0 && (
        <section>
          <h2 className="pb-2 font-display text-[17px] font-semibold tracking-tight text-ink">{t("On its way")}</h2>
          <ul className="divide-y divide-hairline border-y border-hairline">
            {pending.map((p) => {
              const from = Object.keys(p.paid || {})[0];
              const to = Object.keys(p.owed || {})[0];
              const who = (text) => <span className="font-medium text-ink">{text}</span>;
              const amount = <span className="amount font-medium text-ink">{money(p.amount_cents)}</span>;
              const line = from === me
                ? tx("{you} say you sent {to} {amount}", { you: who(t("You")), to: who(nameOf(to)), amount })
                : to === me
                  ? tx("{from} says they sent you {amount}", { from: who(nameOf(from)), amount })
                  : tx("{from} says they sent {to} {amount}", { from: who(nameOf(from)), to: who(nameOf(to)), amount });
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-gold" aria-hidden="true" />
                  <p className="min-w-48 flex-1 text-[14px] text-ink-2">
                    {line}{METHOD[p.method] ? <>{" "}{t("by {method}", { method: METHOD[p.method] })}</> : null}
                  </p>
                  {canEdit ? (
                    <div className="flex gap-2">
                      <Button type="button" variant="ink" size="action" onClick={() => onDecide(p, "confirm")} className="h-10 gap-1.5">
                        <CheckCircle2 aria-hidden="true" />{t("It arrived")}
                      </Button>
                      <Button type="button" variant="quiet" size="action" onClick={() => onDecide(p, "reject")} className="h-10 gap-1.5">
                        <XCircle aria-hidden="true" />{t("Not received")}
                      </Button>
                    </div>
                  ) : (
                    <p className="w-full pl-6 text-[13px] text-ink-3">{t("Waiting for whoever keeps the books to confirm it arrived. Balances change once they do.")}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <h2 className="pb-2 font-display text-[17px] font-semibold tracking-tight text-ink">{t("To settle everyone up")}</h2>
        {plan.length === 0 ? (
          <div className="border-y border-hairline py-6">
            <p className="font-medium text-ink">{t("Everyone is square.")}</p>
            <p className="text-[14px] text-ink-2">{t("Nobody owes anybody in this group right now.")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-hairline border-y border-hairline">
            {plan.map((s) => {
              const mine = s.from === me;
              const owedToMe = s.to === me;
              return (
                // Wraps: below ~360px the buttons drop to their own line rather
                // than squeezing "Ana owes you" into one word per line.
                <li key={`${s.from}-${s.to}`} className="flex items-center gap-x-3 gap-y-2 py-3.5 sm:gap-x-3.5">
                  <Avatar id={s.from} name={nameOf(s.from)} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] text-ink-2">
                      {mine
                        ? tx("{you} owe {to}", { you: <span className="font-medium text-ink">{t("You")}</span>, to: <span className="font-medium text-ink">{nameOf(s.to)}</span> })
                        : owedToMe
                          ? tx("{from} owes you", { from: <span className="font-medium text-ink">{nameOf(s.from)}</span> })
                          : tx("{from} owes {to}", { from: <span className="font-medium text-ink">{nameOf(s.from)}</span>, to: <span className="font-medium text-ink">{nameOf(s.to)}</span> })}
                    </p>
                    {/* Phones: the amount under the names, so the buttons keep their line. */}
                    <p className={`amount mt-0.5 text-[15px] font-medium sm:hidden ${mine ? "text-owe" : owedToMe ? "text-owed" : "text-ink"}`}>{money(s.cents)}</p>
                  </div>
                  <span className={`amount hidden text-[15px] font-medium sm:inline ${mine ? "text-owe" : owedToMe ? "text-owed" : "text-ink"}`}>{money(s.cents)}</span>
                  {(owedToMe || mine || canEdit) && (
                    <div className="flex shrink-0 gap-2 sm:ml-2">
                      {owedToMe && (
                        <Button type="button" variant="quiet" size="action" onClick={() => onRemind(s)} aria-label={t("Remind")} className="h-10 w-10 gap-1.5 px-0 sm:w-auto sm:px-4"><Bell aria-hidden="true" /><span className="hidden sm:inline">{t("Remind")}</span></Button>
                      )}
                      {(mine || canEdit) && (
                        <Button type="button" variant={mine ? "ink" : "quiet"} size="action" onClick={() => onPay(s)} className="h-10">{mine ? t("Pay") : t("Record")}</Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {plan.length > 1 && <p className="pt-3 text-[13px] text-ink-3">{t("Debts are simplified to the fewest payments. Free, always.")}</p>}
      </section>
    </div>
  );
}
