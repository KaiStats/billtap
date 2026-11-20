/**
 * Settle up: open the payment app with the amount filled in, then say so.
 *
 * Uses the same hand-off as a restaurant split (shared/payment-apps.js): a
 * Venmo username saved on a member opens Venmo on the right person with the
 * amount and a note, Cash App opens on the $cashtag with the amount, and Zelle
 * — which has no public link — shows the handle and the amount to copy.
 *
 * ── Opening an app is not paying ────────────────────────────────────────────
 *
 * Nothing here moves money or proves it moved. So:
 *
 *   - Tapping "Open Venmo" records nothing. It remembers the hand-off on this
 *     phone, and when the person comes back the group screen asks "Did your
 *     Venmo payment go through?" (src/lib/groupStore.js, rememberHandoff).
 *   - Someone with the view link who says "I paid" creates a *reported*
 *     payment: everyone sees it as on its way, and no balance moves until the
 *     person keeping the books confirms it arrived.
 *   - Whoever keeps the books records a payment as received, and it counts.
 *
 * Any amount can be paid, so a partial payment is just a smaller number, and
 * the sheet says what will still be owed after it.
 */
import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { formatCents, toCents } from "../../../shared/group-ledger.js";
import { methodName, paymentLinks } from "../../../shared/payment-apps.js";
import { rememberHandoff } from "@/lib/groupStore";
import { FieldLabel, Sheet, inputClass } from "./ui";
import { t } from "../../../shared/i18n.js";

const METHODS = [
  { id: "venmo", label: "Venmo" },
  { id: "cashapp", label: "Cash App" },
  { id: "zelle", label: "Zelle" },
  { id: "paypal", label: "PayPal" },
  { id: "cash", label: t("Cash") },
  { id: "other", label: t("Other") },
];

/**
 * @param {{
 *   open: boolean, onClose: () => void, onSave: (input: object) => Promise<void>,
 *   members: Array<{ id: string, name: string, left?: boolean, payment?: { method: string, handle: string } }>,
 *   suggestion: { from: string, to: string, cents: number } | null,
 *   groupId: string, groupName: string, canEdit: boolean, currency?: string,
 * }} props
 */
export default function SettleSheet({ open, onClose, onSave, members, suggestion, groupId, groupName, canEdit, currency = "USD" }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("venmo");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const money = (c) => formatCents(c, { currency });

  useEffect(() => {
    if (!open) return;
    const people = members.filter((m) => !m.left);
    setFrom(suggestion?.from || people[0]?.id || "");
    setTo(suggestion?.to || people[1]?.id || "");
    setAmount(suggestion ? (suggestion.cents / 100).toFixed(2) : "");
    const receiver = members.find((m) => m.id === suggestion?.to);
    setMethod(receiver?.payment?.method || "venmo");
    setError("");
    setCopied(false);
    // Only when it opens: a background refresh must not undo what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suggestion]);

  const receiver = members.find((m) => m.id === to);
  const payer = members.find((m) => m.id === from);
  const cents = toCents(amount);
  const note = `${groupName} · BillTap`;
  const handle = receiver?.payment?.method === method ? receiver.payment.handle : null;
  // Venmo and Cash App links carry dollars; PayPal carries the group's currency
  // when PayPal.Me supports it. Otherwise the handle is shown to copy.
  const links = handle && (currency === "USD" || method === "paypal") && Number.isInteger(cents) && cents > 0 ? paymentLinks({ method, handle }, cents / 100, note, currency) : null;
  const owedNow = suggestion && suggestion.from === from && suggestion.to === to ? suggestion.cents : null;
  const partialLeft = owedNow && Number.isInteger(cents) && cents > 0 && cents < owedNow ? owedNow - cents : 0;

  const record = async () => {
    setError("");
    if (!Number.isInteger(cents) || cents <= 0) return setError(t("Enter an amount."));
    if (from === to) return setError(t("Choose two different people."));
    setSaving(true);
    try {
      await onSave({ type: "payment", from, to, amount_cents: cents, method, description: t("{name} paid {name2}", { name: payer?.name, name2: receiver?.name }) });
      onClose();
    } catch (err) {
      setError(err?.message || "Could not record that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handOff = () => {
    rememberHandoff(groupId, { from, to, cents, method, at: Date.now() });
    setTimeout(() => { if (document.visibilityState === "visible" && links) window.location.href = links.web; }, 1200);
  };

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(`${handle} ${money(cents)} — ${note}`);
      setCopied(true);
      rememberHandoff(groupId, { from, to, cents, method, at: Date.now() });
    } catch { /* the handle is on screen to type */ }
  };

  const people = members.filter((m) => !m.left || m.id === from || m.id === to);
  const amountText = Number.isInteger(cents) && cents > 0 ? money(cents) : "payment";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Settle up")}
      footer={
        <div className="space-y-2">
          <button type="button" onClick={record} disabled={saving} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
            {saving ? t("Saving…") : canEdit ? t("Record {amountText} as received", { amountText }) : t("I've sent {amountText}", { amountText })}
          </button>
          <p className="text-[11px] text-center text-muted-foreground">
            {canEdit
              ? t("Counts straight away. Use it once the money has actually arrived.")
              : t("Shows as on its way until whoever keeps the books confirms it arrived.")}
          </p>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="settle-from">{t("Who paid")}</FieldLabel>
            <select id="settle-from" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)}>
              {people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="settle-to">{t("Paid to")}</FieldLabel>
            <select id="settle-to" className={inputClass} value={to} onChange={(e) => { setTo(e.target.value); const r = members.find((m) => m.id === e.target.value); if (r?.payment) setMethod(r.payment.method); }}>
              {people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="settle-amount">{t("Amount ({currency})", { currency: currency })}</FieldLabel>
          <input id="settle-amount" className={`${inputClass} mono tabular-nums text-lg`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          {partialLeft > 0 && (
            <p className="text-xs text-amber-400 mt-1.5">{t("Partial payment: {amount} still owed after this. That's fine, pay the rest later.", { amount: money(partialLeft) })}</p>
          )}
        </div>
        <div>
          <FieldLabel>{t("How")}</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {METHODS.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={method === m.id}
                onClick={() => setMethod(m.id)}
                className={`press px-3 h-9 rounded-full text-sm font-semibold border ${method === m.id ? "bg-primary text-primary-foreground border-transparent" : "text-muted-foreground border-border"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {["venmo", "cashapp", "zelle", "paypal"].includes(method) && (
          <div className="rounded-xl p-4 space-y-3" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            {handle ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {receiver?.name}&apos;s {methodName(method)}: <span className="text-foreground font-semibold">{handle}</span>
                </p>
                {links ? (
                  <a href={links.app} onClick={handOff} className="press flex items-center justify-center gap-2 h-11 rounded-xl font-semibold text-sm border border-primary/40 text-primary hover:bg-primary/10">
                    {t("Open {name} with {amount} filled in", { name: methodName(method), amount: money(cents) })}{" "}<ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                ) : (
                  <button type="button" onClick={copyHandle} className="press w-full flex items-center justify-center gap-2 h-11 rounded-xl font-semibold text-sm border border-primary/40 text-primary hover:bg-primary/10">
                    <Copy className="w-4 h-4" aria-hidden="true" /> {copied ? t("Copied") : t("Copy {name} details", { name: methodName(method) })}
                  </button>
                )}
                <p className="text-xs text-muted-foreground">{t("Opening the app doesn't record anything. When you come back, BillTap asks whether it went through.")}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {receiver
                  ? t("{person} hasn't added a {app} handle yet. Add one under People and the next pay button opens the app with the amount filled in.", { person: receiver.name, app: methodName(method) })
                  : t("They haven't added a {app} handle yet. Add one under People and the next pay button opens the app with the amount filled in.", { app: methodName(method) })}
              </p>
            )}
          </div>
        )}
        {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}
      </div>
    </Sheet>
  );
}
