/**
 * Settle up: open the payment app with the amount filled in, then record it.
 *
 * Uses the same hand-off as a restaurant split (shared/payment-apps.js), so a
 * Venmo username saved on a member opens Venmo on the right person with the
 * amount and a note, Cash App opens on the $cashtag with the amount, and Zelle
 * — which has no public link — shows the handle and the amount to copy.
 *
 * Nothing here moves money or proves it moved. Recording the payment is a
 * separate tap, said plainly, so the ledger only changes when somebody says
 * the money went.
 */
import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { formatCents, toCents } from "../../../shared/group-ledger.js";
import { methodName, paymentLinks } from "../../../shared/payment-apps.js";
import { FieldLabel, Sheet, inputClass } from "./ui";

const METHODS = [
  { id: "venmo", label: "Venmo" },
  { id: "cashapp", label: "Cash App" },
  { id: "zelle", label: "Zelle" },
  { id: "cash", label: "Cash" },
  { id: "other", label: "Other" },
];

/**
 * @param {{
 *   open: boolean, onClose: () => void, onSave: (input: object) => Promise<void>,
 *   members: Array<{ id: string, name: string, left?: boolean, payment?: { method: string, handle: string } }>,
 *   suggestion: { from: string, to: string, cents: number } | null,
 *   groupName: string, canEdit: boolean,
 * }} props
 */
export default function SettleSheet({ open, onClose, onSave, members, suggestion, groupName, canEdit }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("venmo");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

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
  const links = handle && Number.isInteger(cents) && cents > 0 ? paymentLinks({ method, handle }, cents / 100, note) : null;

  const record = async () => {
    setError("");
    if (!Number.isInteger(cents) || cents <= 0) return setError("Enter an amount.");
    if (from === to) return setError("Choose two different people.");
    setSaving(true);
    try {
      await onSave({ type: "payment", from, to, amount_cents: cents, method, description: `${payer?.name} paid ${receiver?.name}` });
      onClose();
    } catch (err) {
      setError(err?.message || "Could not record that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const copyHandle = async () => {
    try {
      await navigator.clipboard.writeText(`${handle} ${formatCents(cents)} — ${note}`);
      setCopied(true);
    } catch { /* the handle is on screen to type */ }
  };

  const people = members.filter((m) => !m.left || m.id === from || m.id === to);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Settle up"
      footer={canEdit ? (
        <button type="button" onClick={record} disabled={saving} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {saving ? "Recording…" : `Record ${Number.isInteger(cents) && cents > 0 ? formatCents(cents) : "payment"}`}
        </button>
      ) : (
        <p className="text-xs text-center text-muted-foreground">You have the view-only link, so ask whoever keeps the group to record it once it is paid.</p>
      )}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="settle-from">Who paid</FieldLabel>
            <select id="settle-from" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)}>
              {people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="settle-to">Paid to</FieldLabel>
            <select id="settle-to" className={inputClass} value={to} onChange={(e) => { setTo(e.target.value); const r = members.find((m) => m.id === e.target.value); if (r?.payment) setMethod(r.payment.method); }}>
              {people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="settle-amount">Amount</FieldLabel>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
            <input id="settle-amount" className={`${inputClass} pl-7 mono tabular-nums text-lg`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        </div>
        <div>
          <FieldLabel>How</FieldLabel>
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

        {["venmo", "cashapp", "zelle"].includes(method) && (
          <div className="rounded-xl p-4 space-y-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
            {handle ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {receiver?.name}&apos;s {methodName(method)}: <span className="text-foreground font-semibold">{handle}</span>
                </p>
                {links ? (
                  <a
                    href={links.app}
                    onClick={() => setTimeout(() => { if (document.visibilityState === "visible") window.location.href = links.web; }, 1200)}
                    className="press flex items-center justify-center gap-2 h-11 rounded-xl font-semibold text-sm border border-primary/40 text-primary hover:bg-primary/10"
                  >
                    Open {methodName(method)} with {formatCents(cents)} filled in <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                ) : (
                  <button type="button" onClick={copyHandle} className="press w-full flex items-center justify-center gap-2 h-11 rounded-xl font-semibold text-sm border border-primary/40 text-primary hover:bg-primary/10">
                    <Copy className="w-4 h-4" aria-hidden="true" /> {copied ? "Copied" : `Copy ${methodName(method)} details`}
                  </button>
                )}
                <p className="text-xs text-muted-foreground">Then come back and record it, so everyone&apos;s balance updates.</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {receiver?.name || "They"} {receiver ? "hasn't" : "haven't"} added a {methodName(method)} handle yet. Add one under People and the next pay button opens the app with the amount filled in.
              </p>
            )}
          </div>
        )}
        {error && <p className="text-sm font-medium" style={{ color: "#e5484d" }} role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}
