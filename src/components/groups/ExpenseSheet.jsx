/**
 * Add or edit an expense: amount, who paid, how to split it, and optionally
 * repeat it.
 *
 * Every split mode the incumbent has, all free, and the preview underneath is
 * computed by shared/group-ledger.js — the same function the Worker validates
 * with — so what the form shows is exactly what gets stored, to the cent.
 *
 * ── Receipts from a photo you already have ─────────────────────────────────
 *
 * The file input has no `capture` attribute, deliberately. With `capture` a
 * phone opens the camera and nothing else, which is how the incumbent ends up
 * making people photograph a screenshot of a receipt on a second device. This
 * opens the phone's own chooser: camera, photo library, or files.
 *
 * The scan asks for the detailed read (`?detail=1`): discounts and fees come
 * back separately from the items, and lines the model could not read clearly
 * are flagged, along with duplicates and $0.00 prices (shared/receipt-detail.js).
 * A flagged line is shown for a person to check. Nothing is corrected silently.
 *
 * ── Another currency ────────────────────────────────────────────────────────
 *
 * Pick the currency the receipt is in and enter what it says. The rate is
 * fetched as a suggestion and can be overwritten with whatever the card
 * actually charged; the Worker converts once and keeps both amounts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, Loader2, Minus, Plus, Repeat, Scissors, Trash2 } from "lucide-react";
import {
  CATEGORIES, CURRENCIES, allocate, localDate, sharesIn, convertCents, formatCents, guessCategory, payerInput, toCents,
} from "../../../shared/group-ledger.js";
import { flagText, itemsFromScan, splitLine } from "../../../shared/receipt-detail.js";
import { invoke } from "@/api/functions";
import { compressImage } from "@/lib/compressImage";
import { turnstileHeaders } from "@/lib/turnstile";
import { Avatar, Chip, FieldLabel, Sheet, inputBase, inputClass } from "./ui";
import { t } from "../../../shared/i18n.js";

const MODES = [
  { id: "equal", label: t("Equally") },
  { id: "exact", label: t("Amounts") },
  { id: "percent", label: "%" },
  { id: "shares", label: t("Shares") },
  { id: "itemized", label: t("By item") },
];

const REPEATS = [
  { id: "", label: t("Once") },
  { id: "week", label: t("Weekly") },
  { id: "2weeks", label: t("Every 2 weeks") },
  { id: "month", label: t("Monthly") },
  { id: "year", label: t("Yearly") },
];

const today = () => localDate();
/** The "Paid by" choice that opens one amount per person. */
const SEVERAL = "__several";
const dollars = (cents) => (Number.isInteger(cents) ? (cents / 100).toFixed(2) : "");

/**
 * Several payers on a stored entry, as the amounts the form shows. A foreign
 * entry stores payers in the group's currency, so they are shown back in the
 * expense's own currency, divided in the same proportions (largest remainder,
 * so they still add up to the original amount exactly).
 */
function severalFrom(entry, foreign) {
  const ids = Object.keys(entry.paid || {});
  if (ids.length < 2) return {};
  const cents = foreign
    ? allocate(entry.orig_amount_cents, ids, ids.map((id) => entry.paid[id]))
    : entry.paid;
  return { several: true, paidAmounts: Object.fromEntries(ids.map((id) => [id, dollars(cents[id])])) };
}

/** A form state from a stored entry, a preset, or a fresh one. */
function initialState({ entry, members, me, currency, defaultSplit, preset }) {
  const active = members.filter((m) => !m.left).map((m) => m.id);
  const base = {
    description: "",
    amount: "",
    currency,
    rate: "",
    rateNote: "",
    paid_by: me && active.includes(me) ? me : active[0],
    several: false,
    paidAmounts: {},
    occurred_on: today(),
    category: "",
    repeat: "",
    mode: "equal",
    equal: active,
    exact: {},
    percent: {},
    shares: Object.fromEntries(active.map((id) => [id, 1])),
    items: [],
    extras: null,
    mismatch: 0,
  };
  // The group's usual split (a 60/40 household), unless this expense says otherwise.
  if (defaultSplit?.mode === "percent") {
    base.mode = "percent";
    base.percent = Object.fromEntries(Object.entries(defaultSplit.percents || {}).map(([k, v]) => [k, String(v)]));
  } else if (defaultSplit?.mode === "shares") {
    base.mode = "shares";
    base.shares = { ...Object.fromEntries(active.map((id) => [id, 0])), ...defaultSplit.shares };
  }
  if (preset && !entry) Object.assign(base, preset);
  if (!entry) return base;

  const split = entry.split || {};
  const foreign = entry.orig_currency && entry.orig_currency !== currency;
  const state = {
    ...base,
    description: entry.description,
    amount: dollars(foreign ? entry.orig_amount_cents : entry.amount_cents),
    currency: foreign ? entry.orig_currency : currency,
    rate: foreign ? String(entry.fx_rate) : "",
    paid_by: Object.keys(entry.paid || {})[0] || base.paid_by,
    ...severalFrom(entry, foreign),
    occurred_on: entry.occurred_on || base.occurred_on,
    category: entry.category || "",
    mode: split.mode || "equal",
  };
  if (split.mode === "equal") state.equal = split.members || active;
  if (split.mode === "exact") state.exact = Object.fromEntries(Object.entries(split.amounts || {}).map(([k, v]) => [k, dollars(v)]));
  if (split.mode === "percent") state.percent = Object.fromEntries(Object.entries(split.percents || {}).map(([k, v]) => [k, String(v)]));
  if (split.mode === "shares") state.shares = { ...Object.fromEntries(active.map((id) => [id, 0])), ...(split.shares || {}) };
  if (split.mode === "itemized") state.items = (split.items || []).map((i, n) => ({ key: `e${n}`, name: i.name, price: dollars(i.cents), members: i.members || [], flags: [], qty: 1 }));
  return state;
}

/** The split spec the ledger expects, from the form state. */
function specFrom(state) {
  switch (state.mode) {
    case "equal": return { mode: "equal", members: state.equal };
    case "exact": return { mode: "exact", amounts: Object.fromEntries(Object.entries(state.exact).map(([k, v]) => [k, toCents(v)]).filter(([, v]) => Number.isInteger(v) && v !== 0)) };
    case "percent": return { mode: "percent", percents: Object.fromEntries(Object.entries(state.percent).map(([k, v]) => [k, Number(v)]).filter(([, v]) => Number.isFinite(v) && v !== 0)) };
    case "shares": return { mode: "shares", shares: state.shares };
    default: return { mode: "itemized", items: state.items.map((i) => ({ name: i.name || "Item", cents: toCents(i.price), members: i.members })) };
  }
}

/**
 * @param {{
 *   open: boolean, onClose: () => void, onSave: (input: object, extra?: { receipt?: Blob|null }) => Promise<any>,
 *   members: Array<{ id: string, name: string, left?: boolean }>, me: string|null,
 *   entry?: object|null, onDelete?: () => void, currency?: string,
 *   defaultSplit?: object|null, preset?: object|null,
 * }} props
 */
export default function ExpenseSheet({ open, onClose, onSave, members, me, entry = null, onDelete, currency = "USD", defaultSplit = null, preset = null }) {
  const [state, setState] = useState(() => initialState({ entry, members, me, currency, defaultSplit, preset }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState({ busy: false, note: "" });
  // The scanned photo, kept with the expense when it is saved (unless unticked).
  const [photo, setPhoto] = useState(null);
  const [keepPhoto, setKeepPhoto] = useState(true);
  const fileRef = useRef(null);

  // A fresh form each time the sheet opens, for whichever entry it opened on.
  // Everything else is read through a ref: the group screen refreshes in the
  // background, and a new members array must not wipe a half-typed expense.
  const latest = useRef({ members, me, currency, defaultSplit, preset });
  latest.current = { members, me, currency, defaultSplit, preset };
  useEffect(() => {
    if (!open) return;
    setState(initialState({ entry, ...latest.current }));
    setError("");
    setScan({ busy: false, note: "" });
    setPhoto(null);
    setKeepPhoto(true);
  }, [open, entry]);

  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const active = members.filter((m) => !m.left);
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  const amountCents = toCents(state.amount);
  const foreign = state.currency !== currency;
  const rate = Number(state.rate);
  const converted = foreign && Number.isInteger(amountCents) && rate > 0 ? convertCents(amountCents, rate) : null;
  const money = (c) => formatCents(c, { currency: state.currency });

  // A suggested rate whenever the currency changes. Overwritable.
  useEffect(() => {
    if (!open || !foreign || entry) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, rate: "", rateNote: t("Looking up today's rate…") }));
    invoke("getFxRate", { from: state.currency, to: currency })
      .then((r) => {
        if (cancelled) return;
        if (r?.data?.rate) setState((s) => ({ ...s, rate: String(r.data.rate), rateNote: (r.data.date ? t("ECB reference rate for {date}. Change it to what your card charged.", { date: r.data.date }) : t("ECB reference rate. Change it to what your card charged.")) }));
        else setState((s) => ({ ...s, rateNote: r?.data?.error || t("Enter the rate from your card or bank.") }));
      })
      .catch(() => { if (!cancelled) setState((s) => ({ ...s, rateNote: t("Enter the rate from your card or bank.") })); });
    return () => { cancelled = true; };
  }, [open, foreign, state.currency, currency, entry]);

  const preview = useMemo(() => {
    if (!Number.isInteger(amountCents) || amountCents <= 0) return null;
    // In the expense's own currency, as the Worker will store it (whole yen, ...).
    return sharesIn(state.currency, amountCents, specFrom(state), ids);
  }, [amountCents, state, ids]);

  const payers = payerInput({ several: state.several, paidBy: state.paid_by, amounts: state.paidAmounts, totalCents: amountCents, currency: state.currency });
  const itemsTotal = state.items.reduce((s, i) => s + (Number.isInteger(toCents(i.price)) ? toCents(i.price) : 0), 0);

  const submit = async (e) => {
    e?.preventDefault?.();
    setError("");
    if (!state.description.trim()) return setError(t("Add a description."));
    if (!Number.isInteger(amountCents) || amountCents <= 0) return setError(t("Enter an amount."));
    if (foreign && !(rate > 0)) return setError(t("Enter the exchange rate."));
    if (preview && "error" in preview) return setError(preview.error);
    if (payers.error) return setError(payers.error);
    setSaving(true);
    try {
      await onSave({
        type: "expense",
        description: state.description,
        ...(foreign
          ? { orig_currency: state.currency, orig_amount_cents: amountCents, fx_rate: rate }
          : { amount_cents: amountCents }),
        ...payers.input,
        occurred_on: state.occurred_on,
        category: state.category || guessCategory(state.description),
        split: specFrom(state),
        ...(state.repeat && !entry ? { repeat: state.repeat } : {}),
      }, { receipt: photo && keepPhoto ? photo : null });
      onClose();
    } catch (err) {
      setError(err?.message || "Could not save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  /** Reads a receipt into items. Any photo: camera, library or a screenshot. */
  const onReceipt = async (file) => {
    if (!file) return;
    setScan({ busy: true, note: "" });
    try {
      const upload = await compressImage(file);
      setPhoto(upload);
      const res = await fetch("/api/scan-receipt?detail=1", {
        method: "POST",
        headers: { "Content-Type": upload.type || "image/jpeg", ...(await turnstileHeaders()) },
        body: upload,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("Couldn't read that receipt."));
      const read = itemsFromScan(data, active.map((m) => m.id));
      const items = read.items.map((i) => ({ ...i, name: i.qty > 1 ? `${i.name} ×${i.qty}` : i.name, price: dollars(i.cents) }));
      setState((s) => ({
        ...s,
        mode: "itemized",
        items,
        extras: read.extras,
        mismatch: read.mismatchCents,
        amount: read.totalCents ? dollars(read.totalCents) : s.amount,
        description: s.description || read.title || s.description,
      }));
      const flagged = items.filter((i) => i.flags.length).length;
      setScan({
        busy: false,
        note: [
          items.length === 1 ? t("Read 1 item.") : t("Read {n} items.", { n: items.length }),
          flagged ? (flagged === 1 ? t("1 needs a look (highlighted).") : t("{n} need a look (highlighted).", { n: flagged })) : "",
          t("Tap names to choose who had each."),
        ].filter(Boolean).join(" "),
      });
    } catch (err) {
      setScan({ busy: false, note: err?.message || t("Couldn't read that receipt. Add the items by hand instead.") });
    }
  };

  const updateItem = (idx, patch) => set({ items: state.items.map((x, i) => (i === idx ? { ...x, ...patch } : x)) });
  const nameOf = (id) => members.find((m) => m.id === id)?.name || "?";

  const footer = (
    <div className="flex gap-2">
      {entry && onDelete && (
        <button type="button" onClick={onDelete} aria-label={t("Delete expense")} className="press h-12 w-12 shrink-0 rounded-xl border border-border flex items-center justify-center text-red-400 hover:bg-red-500/10">
          <Trash2 className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      <button type="submit" form="expense-form" disabled={saving} className="press flex-1 h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
        {saving ? t("Saving…") : entry ? t("Save changes") : t("Add expense")}
      </button>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title={entry ? t("Edit expense") : t("Add an expense")} footer={footer}>
      <form id="expense-form" onSubmit={submit} className="space-y-5">
        {/* Any expense can start from a receipt: scanning switches to "By item". */}
        <div className="space-y-2">
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label={t("Choose a receipt photo")} onChange={(e) => { onReceipt(e.target.files?.[0]); e.target.value = ""; }} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={scan.busy}
            className="press w-full h-12 rounded-xl border border-dashed border-primary/50 text-primary font-semibold flex items-center justify-center gap-2 hover:bg-primary/5 disabled:opacity-60"
          >
            {scan.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />}
            {scan.busy ? t("Reading receipt…") : t("Scan a receipt — new photo or one you already have")}
          </button>
          {scan.note && <p className="text-xs text-muted-foreground" role="status">{scan.note}</p>}
          {photo && (
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} className="w-4 h-4 accent-[hsl(var(--primary))]" />
              {t("Keep this photo with the expense")}
            </label>
          )}
        </div>

        <div>
          <FieldLabel htmlFor="exp-desc">{t("What for")}</FieldLabel>
          <input id="exp-desc" className={inputClass} value={state.description} maxLength={120} placeholder={t("Groceries, rent, Airbnb…")} onChange={(e) => set({ description: e.target.value })} autoComplete="off" />
        </div>

        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div>
            <FieldLabel htmlFor="exp-amount">{t("Amount")}</FieldLabel>
            <input id="exp-amount" className={`${inputClass} mono tabular-nums`} inputMode="decimal" value={state.amount} placeholder="0.00" onChange={(e) => set({ amount: e.target.value })} />
          </div>
          <div>
            <FieldLabel htmlFor="exp-currency">{t("Currency")}</FieldLabel>
            <select id="exp-currency" className={inputClass} value={state.currency} onChange={(e) => set({ currency: e.target.value })} disabled={Boolean(entry)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        {foreign && (
          <div className="rounded-xl p-3 space-y-2" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground shrink-0">1 {state.currency} =</span>
              <input aria-label={t("Exchange rate")} className={`${inputBase} h-9 w-28 mono tabular-nums`} inputMode="decimal" value={state.rate} onChange={(e) => set({ rate: e.target.value, rateNote: t("Your rate.") })} />
              <span className="text-muted-foreground">{currency}</span>
            </div>
            {converted !== null && <p className="text-sm text-foreground">= <span className="mono">{formatCents(converted, { currency })}</span>{" "}{t("in the group's currency ({currency})", { currency })}</p>}
            {state.rateNote && <p className="text-xs text-muted-foreground">{state.rateNote}</p>}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="exp-payer">{t("Paid by")}</FieldLabel>
            <select
              id="exp-payer"
              className={inputClass}
              value={state.several ? SEVERAL : state.paid_by}
              onChange={(e) => (e.target.value === SEVERAL ? set({ several: true }) : set({ several: false, paid_by: e.target.value }))}
            >
              {active.map((m) => <option key={m.id} value={m.id}>{m.id === me ? t("{name} (you)", { name: m.name }) : m.name}</option>)}
              {active.length > 1 && <option value={SEVERAL}>{t("Several people")}</option>}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="exp-date">{t("Date")}</FieldLabel>
            <input id="exp-date" type="date" className={inputClass} value={state.occurred_on} max="2100-01-01" onChange={(e) => set({ occurred_on: e.target.value })} />
          </div>
        </div>

        {state.several && (
          <div className="rounded-xl p-3 space-y-2" style={{ background: "var(--panel-fill)", border: "1px solid var(--panel-edge)" }} role="group" aria-label={t("What each person paid")}>
            {active.map((m) => (
              <div key={m.id} className="flex items-center gap-3">
                <label htmlFor={`exp-paid-${m.id}`} className="flex-1 text-sm text-foreground truncate">{m.id === me ? t("{name} (you) paid", { name: m.name }) : t("{name} paid", { name: m.name })}</label>
                <input
                  id={`exp-paid-${m.id}`}
                  inputMode="decimal"
                  className={`${inputBase} w-28 text-right mono`}
                  placeholder="0.00"
                  value={state.paidAmounts[m.id] ?? ""}
                  onChange={(e) => set({ paidAmounts: { ...state.paidAmounts, [m.id]: e.target.value } })}
                />
              </div>
            ))}
            <p className="text-xs font-semibold" aria-live="polite" style={{ color: payers.left === 0 && !payers.error ? "var(--money-owed)" : "var(--notice-text)" }}>
              {payers.left === 0 && !payers.error
                ? t("Adds up.")
                : payers.left > 0
                  ? t("{amount} left to assign", { amount: formatCents(payers.left, { currency: state.currency }) })
                  : payers.left < 0 ? t("{amount} too much", { amount: formatCents(-payers.left, { currency: state.currency }) }) : t("Enter what each person paid")}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="exp-cat">{t("Category")}</FieldLabel>
            <select id="exp-cat" className={inputClass} value={state.category || guessCategory(state.description)} onChange={(e) => set({ category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          {!entry && (
            <div>
              <FieldLabel htmlFor="exp-repeat">{t("Repeats")}</FieldLabel>
              <select id="exp-repeat" className={inputClass} value={state.repeat} onChange={(e) => set({ repeat: e.target.value })}>
                {REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
          )}
        </div>
        {state.repeat && (
          <p className="text-xs text-muted-foreground flex items-start gap-2 -mt-2">
            <Repeat className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            {({ week: t("Added automatically on the same day each week, split the same way. Stop it any time."), "2weeks": t("Added automatically every two weeks, split the same way. Stop it any time."), month: t("Added automatically on the same day each month, split the same way. Stop it any time."), year: t("Added automatically on the same day each year, split the same way. Stop it any time.") })[state.repeat]}
          </p>
        )}

        <div>
          <FieldLabel>{t("Split")}</FieldLabel>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("How to split")}>
            {MODES.map((m) => <Chip key={m.id} active={state.mode === m.id} onClick={() => set({ mode: m.id })}>{m.label}</Chip>)}
          </div>
        </div>

        {state.mode === "equal" && (
          <div className="space-y-1.5">
            <div className="flex justify-end gap-3 text-xs">
              <button type="button" className="text-primary font-semibold" onClick={() => set({ equal: active.map((m) => m.id) })}>{t("Everyone")}</button>
              <button type="button" className="text-muted-foreground font-semibold" onClick={() => set({ equal: [] })}>{t("Nobody")}</button>
            </div>
            {active.map((m) => {
              const on = state.equal.includes(m.id);
              return (
                <label key={m.id} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-foreground/5 cursor-pointer">
                  <input type="checkbox" className="w-5 h-5 accent-primary" checked={on} onChange={() => set({ equal: on ? state.equal.filter((x) => x !== m.id) : [...state.equal, m.id] })} />
                  <Avatar id={m.id} name={m.name} size={28} />
                  <span className="flex-1 min-w-0 truncate text-foreground">{m.name}</span>
                  <Share preview={preview} id={m.id} money={money} />
                </label>
              );
            })}
          </div>
        )}

        {(state.mode === "exact" || state.mode === "percent") && (
          <div className="space-y-1.5">
            {active.map((m) => {
              const map = state.mode === "exact" ? state.exact : state.percent;
              return (
                <div key={m.id} className="flex items-center gap-3 p-1.5">
                  <Avatar id={m.id} name={m.name} size={28} />
                  <span className="flex-1 min-w-0 text-foreground truncate">{m.name}</span>
                  <div className="relative w-28 shrink-0">
                    <input
                      aria-label={`${m.name} ${state.mode === "exact" ? "amount" : "percent"}`}
                      className={`${inputClass} h-10 mono tabular-nums ${state.mode === "percent" ? "pr-7" : ""}`}
                      inputMode="decimal"
                      value={map[m.id] ?? ""}
                      placeholder="0"
                      onChange={(e) => set({ [state.mode]: { ...map, [m.id]: e.target.value } })}
                    />
                    {state.mode === "percent" && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">%</span>}
                  </div>
                </div>
              );
            })}
            <Remaining state={state} amountCents={amountCents} money={money} />
          </div>
        )}

        {state.mode === "shares" && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">{t("Give a kid half a share and a baby none. Shares can be any number.")}</p>
            {active.map((m) => {
              const v = Number(state.shares[m.id] ?? 0);
              const step = (d) => set({ shares: { ...state.shares, [m.id]: Math.max(0, Math.round((v + d) * 2) / 2) } });
              return (
                <div key={m.id} className="flex items-center gap-3 p-1.5">
                  <Avatar id={m.id} name={m.name} size={28} />
                  <span className="flex-1 min-w-0 text-foreground truncate">{m.name}</span>
                  <Share preview={preview} id={m.id} money={money} />
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" aria-label={t("Fewer shares for {name}", { name: m.name })} onClick={() => step(-0.5)} className="press w-9 h-9 rounded-lg border border-border flex items-center justify-center"><Minus className="w-4 h-4" aria-hidden="true" /></button>
                    <input
                      aria-label={t("{name} shares", { name: m.name })}
                      className={`${inputBase} h-9 w-14 text-center mono tabular-nums px-1`}
                      inputMode="decimal"
                      value={state.shares[m.id] ?? 0}
                      onChange={(e) => set({ shares: { ...state.shares, [m.id]: e.target.value === "" ? 0 : e.target.value } })}
                    />
                    <button type="button" aria-label={t("More shares for {name}", { name: m.name })} onClick={() => step(0.5)} className="press w-9 h-9 rounded-lg border border-border flex items-center justify-center"><Plus className="w-4 h-4" aria-hidden="true" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {state.mode === "itemized" && (
          <div className="space-y-3">
            {state.mismatch !== 0 && (
              <p className="text-xs text-amber-400 flex gap-2" role="alert">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                {state.mismatch > 0
                  ? t("The lines add up to {amount} more than the printed total. Check the highlighted lines.", { amount: formatCents(Math.abs(state.mismatch), { currency: state.currency }) })
                  : t("The lines add up to {amount} less than the printed total. Check the highlighted lines.", { amount: formatCents(Math.abs(state.mismatch), { currency: state.currency }) })}
              </p>
            )}

            {state.items.map((item, idx) => {
              const flagged = item.flags?.length > 0;
              return (
                <div
                  key={item.key}
                  className="rounded-xl p-3 space-y-2"
                  style={{ background: flagged ? "hsl(var(--notice) / 0.06)" : "hsl(var(--foreground) / 0.03)", border: `1px solid ${flagged ? "hsl(var(--notice) / 0.35)" : "hsl(var(--foreground) / 0.07)"}` }}
                >
                  <div className="flex gap-2">
                    <input aria-label={t("Item name")} className={`${inputBase} h-10 flex-1 min-w-0`} value={item.name} placeholder={t("Item")} onChange={(e) => updateItem(idx, { name: e.target.value, flags: [] })} />
                    <input aria-label={t("Item price")} className={`${inputBase} h-10 w-24 shrink-0 mono tabular-nums`} inputMode="decimal" value={item.price} placeholder="0.00" onChange={(e) => updateItem(idx, { price: e.target.value, flags: [] })} />
                    <button type="button" aria-label={t("Remove item")} onClick={() => set({ items: state.items.filter((_, i) => i !== idx) })} className="press w-10 h-10 shrink-0 rounded-lg text-muted-foreground hover:text-red-400 flex items-center justify-center"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
                  </div>
                  {flagged && <p className="text-xs text-amber-400">{item.flags.map(flagText).join(" · ")}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {active.map((m) => {
                      const on = item.members.includes(m.id);
                      return (
                        <Chip key={m.id} active={on} onClick={() => updateItem(idx, { members: on ? item.members.filter((y) => y !== m.id) : [...item.members, m.id] })}>
                          {m.name}
                        </Chip>
                      );
                    })}
                    {item.qty > 1 && (
                      <button
                        type="button"
                        onClick={() => set({ items: state.items.flatMap((x, i) => (i === idx ? splitLine(x).map((p) => ({ ...p, price: dollars(p.cents) })) : [x])) })}
                        className="press px-3 h-9 rounded-full text-sm font-semibold text-primary border border-primary/40 flex items-center gap-1.5"
                      >
                        <Scissors className="w-3.5 h-3.5" aria-hidden="true" />{" "}{t("Split into {qty}", { qty: item.qty })}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => set({ items: [...state.items, { key: `n${Date.now()}`, name: "", price: "", members: active.map((m) => m.id), flags: [], qty: 1 }] })}
              className="press w-full h-10 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-foreground/5 flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />{" "}{t("Add an item")}
            </button>
            <p className="text-xs text-muted-foreground">{t("Shared a plate? Tap everyone who had it and it's split between them.")}</p>
            {state.items.length > 0 && Number.isInteger(amountCents) && (
              <p className="text-xs text-muted-foreground">
                {t("Items {amount}", { amount: money(itemsTotal) })}
                {state.extras && (state.extras.tax || state.extras.tip || state.extras.fees || state.extras.discount) ? (
                  <>{" "}{t("· tax {tax} · tip {tip}", { tax: money(state.extras.tax), tip: money(state.extras.tip) })}{state.extras.fees ? t(" · fees {fees}", { fees: money(state.extras.fees) }) : ""}{state.extras.discount ? t(" · discounts -{discount}", { discount: money(state.extras.discount) }) : ""}</>
                ) : null}
                {amountCents !== itemsTotal && (amountCents > itemsTotal
                  ? t(". The {amount} of tax, tip and fees is shared in proportion to what each person had.", { amount: money(Math.abs(amountCents - itemsTotal)) })
                  : t(". The {amount} of discounts is shared in proportion to what each person had.", { amount: money(Math.abs(amountCents - itemsTotal)) }))}
              </p>
            )}
          </div>
        )}

        {preview && "owed" in preview && state.mode !== "equal" && (
          <div className="rounded-xl p-3 text-sm space-y-1" style={{ background: "hsl(var(--primary) / 0.06)", border: "1px solid hsl(var(--primary) / 0.2)" }}>
            {Object.entries(preview.owed).map(([id, c]) => (
              <div key={id} className="flex justify-between"><span className="text-muted-foreground">{nameOf(id)}</span><span className="mono tabular-nums text-foreground">{money(c)}</span></div>
            ))}
          </div>
        )}
        {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}
      </form>
    </Sheet>
  );
}

/** One person's share in the live preview, or nothing. */
function Share({ preview, id, money }) {
  if (!preview || !("owed" in preview) || !preview.owed[id]) return null;
  return <span className="mono tabular-nums text-sm text-muted-foreground">{money(preview.owed[id])}</span>;
}

/** "$4.00 left" / "10% left" under an exact or percent split. */
function Remaining({ state, amountCents, money }) {
  if (state.mode === "exact") {
    if (!Number.isInteger(amountCents)) return null;
    const sum = Object.values(state.exact).reduce((s, v) => s + (Number.isInteger(toCents(v)) ? toCents(v) : 0), 0);
    const left = amountCents - sum;
    return <p className={`text-xs text-right ${left === 0 ? "text-primary" : "text-amber-400"}`}>{left === 0 ? t("Adds up") : `${money(Math.abs(left))} ${left > 0 ? "left" : "over"}`}</p>;
  }
  const sum = Object.values(state.percent).reduce((s, v) => s + (Number(v) || 0), 0);
  const left = Math.round((100 - sum) * 100) / 100;
  return <p className={`text-xs text-right ${left === 0 ? "text-primary" : "text-amber-400"}`}>{left === 0 ? t("Adds up to 100%") : `${Math.abs(left)}% ${left > 0 ? "left" : "over"}`}</p>;
}
