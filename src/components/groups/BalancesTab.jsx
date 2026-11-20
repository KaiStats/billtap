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
import { Avatar, CARD_STYLE } from "./ui";

const METHOD = { venmo: "Venmo", cashapp: "Cash App", zelle: "Zelle", paypal: "PayPal", cash: "cash", other: "" };

export default function BalancesTab({ plan, bal, members, me, nameOf, canEdit, onPay, onRemind, empty, onAdd, pending, onDecide, money }) {
  if (empty) {
    return (
      <div className="text-center py-12 rounded-2xl space-y-3" style={CARD_STYLE}>
        <Sparkles className="w-8 h-8 text-primary mx-auto" aria-hidden="true" />
        <p className="font-bold text-foreground">Nothing here yet</p>
        <p className="text-sm text-muted-foreground max-w-xs mx-auto">Add the first expense. No daily limits and no waiting between entries.</p>
        {canEdit && <button type="button" onClick={onAdd} className="press px-5 h-11 rounded-xl bg-primary text-primary-foreground font-semibold">Add an expense</button>}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">On its way</h2>
          {pending.map((p) => {
            const from = Object.keys(p.paid || {})[0];
            const to = Object.keys(p.owed || {})[0];
            return (
              <div key={p.id} className="rounded-2xl p-4 space-y-3" style={{ background: "hsl(var(--notice) / 0.08)", border: "1px solid hsl(var(--notice) / 0.35)" }}>
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
                  <p className="flex-1 text-sm">
                    <span className="font-semibold text-foreground">{from === me ? "You" : nameOf(from)}</span>
                    <span className="text-muted-foreground"> {from === me ? "say you" : "says they"} sent </span>
                    <span className="font-semibold text-foreground">{to === me ? "you" : nameOf(to)}</span>
                    <span className="mono font-semibold text-foreground"> {money(p.amount_cents)}</span>
                    {METHOD[p.method] ? <span className="text-muted-foreground"> by {METHOD[p.method]}</span> : null}
                  </p>
                </div>
                {canEdit ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => onDecide(p, "confirm")} className="press h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> It arrived
                    </button>
                    <button type="button" onClick={() => onDecide(p, "reject")} className="press h-10 rounded-lg border border-border text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-foreground/5">
                      <XCircle className="w-4 h-4" aria-hidden="true" /> Not received
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Waiting for whoever keeps the books to confirm it arrived. Balances change once they do.</p>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">To settle everyone up</h2>
        {plan.length === 0 && (
          <div className="rounded-2xl p-5 text-center" style={CARD_STYLE}>
            <Illustration name="settled-high-five" className="w-36 mx-auto mb-2" />
            <p className="font-semibold text-foreground">Everyone is square.</p>
            <p className="text-sm text-muted-foreground">Nobody owes anybody in this group right now.</p>
          </div>
        )}
        {plan.map((s) => {
          const mine = s.from === me;
          const owedToMe = s.to === me;
          return (
            <div key={`${s.from}-${s.to}`} className="rounded-2xl p-4 flex items-center gap-3" style={CARD_STYLE}>
              <Avatar id={s.from} name={nameOf(s.from)} />
              <div className="flex-1 min-w-0 text-sm">
                <span className="font-semibold text-foreground">{mine ? "You" : nameOf(s.from)}</span>
                <span className="text-muted-foreground"> {mine ? "owe" : "owes"} </span>
                <span className="font-semibold text-foreground">{owedToMe ? "you" : nameOf(s.to)}</span>
                <div className="mono tabular-nums text-lg font-semibold" style={{ color: mine ? "var(--money-owe)" : owedToMe ? "var(--money-owed)" : undefined }}>{money(s.cents)}</div>
              </div>
              {owedToMe ? (
                <button type="button" onClick={() => onRemind(s)} className="press h-9 px-3 rounded-lg border border-border text-sm font-semibold flex items-center gap-1.5 hover:bg-foreground/5"><Bell className="w-4 h-4" aria-hidden="true" /> Remind</button>
              ) : null}
              {(mine || canEdit) && (
                <button type="button" onClick={() => onPay(s)} className="press h-9 px-3 rounded-lg bg-primary/15 text-primary text-sm font-semibold">{mine ? "Pay" : "Record"}</button>
              )}
            </div>
          );
        })}
        {plan.length > 1 && <p className="text-xs text-muted-foreground">Debts are simplified to the fewest payments. Free, always.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Everyone</h2>
        <div className="rounded-2xl divide-y divide-foreground/5" style={CARD_STYLE}>
          {members.filter((m) => !m.left || bal[m.id]).map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar id={m.id} name={m.name} />
              <span className="flex-1 min-w-0 truncate text-foreground">{m.name}{m.id === me && <span className="text-muted-foreground"> (you)</span>}{m.left && <span className="text-muted-foreground"> · left</span>}</span>
              <span className="mono tabular-nums text-sm" style={{ color: bal[m.id] > 0 ? "var(--money-owed)" : bal[m.id] < 0 ? "var(--money-owe)" : undefined }}>
                {bal[m.id] > 0 ? `gets back ${money(bal[m.id])}` : bal[m.id] < 0 ? `owes ${money(-bal[m.id])}` : "settled"}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
