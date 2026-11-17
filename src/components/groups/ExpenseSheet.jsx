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
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Loader2, Minus, Plus, Repeat, Trash2 } from "lucide-react";
import {
  CATEGORIES, computeShares, formatCents, guessCategory, toCents,
} from "../../../shared/group-ledger.js";
import { compressImage } from "@/lib/compressImage";
import { turnstileHeaders } from "@/lib/turnstile";
import { Avatar, Chip, FieldLabel, Sheet, inputBase, inputClass } from "./ui";

const MODES = [
  { id: "equal", label: "Equally" },
  { id: "exact", label: "Amounts" },
  { id: "percent", label: "%" },
  { id: "shares", label: "Shares" },
  { id: "itemized", label: "By item" },
];

const REPEATS = [
  { id: "", label: "Once" },
  { id: "week", label: "Weekly" },
  { id: "2weeks", label: "Every 2 weeks" },
  { id: "month", label: "Monthly" },
  { id: "year", label: "Yearly" },
];

const today = () => new Date().toISOString().slice(0, 10);
const dollars = (cents) => (Number.isInteger(cents) ? (cents / 100).toFixed(2) : "");

/** A form state from a stored entry, or a fresh one. */
function initialState(entry, members, me) {
  const active = members.filter((m) => !m.left).map((m) => m.id);
  const base = {
    description: "",
    amount: "",
    paid_by: me && active.includes(me) ? me : active[0],
    occurred_on: today(),
    category: "",
    repeat: "",
    mode: "equal",
    equal: active,
    exact: {},
    percent: {},
    shares: Object.fromEntries(active.map((id) => [id, 1])),
    items: [],
  };
  if (!entry) return base;
  const split = entry.split || {};
  const state = {
    ...base,
    description: entry.description,
    amount: dollars(entry.amount_cents),
    paid_by: Object.keys(entry.paid || {})[0] || base.paid_by,
    occurred_on: entry.occurred_on || base.occurred_on,
    category: entry.category || "",
    mode: split.mode || "equal",
  };
  if (split.mode === "equal") state.equal = split.members || active;
  if (split.mode === "exact") state.exact = Object.fromEntries(Object.entries(split.amounts || {}).map(([k, v]) => [k, dollars(v)]));
  if (split.mode === "percent") state.percent = Object.fromEntries(Object.entries(split.percents || {}).map(([k, v]) => [k, String(v)]));
  if (split.mode === "shares") state.shares = { ...Object.fromEntries(active.map((id) => [id, 0])), ...(split.shares || {}) };
  if (split.mode === "itemized") state.items = (split.items || []).map((i, n) => ({ key: n, name: i.name, price: dollars(i.cents), members: i.members || [] }));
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
 *   open: boolean, onClose: () => void, onSave: (input: object) => Promise<void>,
 *   members: Array<{ id: string, name: string, left?: boolean }>, me: string|null,
 *   entry?: object|null, onDelete?: () => void,
 * }} props
 */
export default function ExpenseSheet({ open, onClose, onSave, members, me, entry = null, onDelete }) {
  const [state, setState] = useState(() => initialState(entry, members, me));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState({ busy: false, note: "" });
  const fileRef = useRef(null);

  // A fresh form each time the sheet opens, for whichever entry it opened on.
  // Members and "me" are read through a ref: the group screen refreshes in the
  // background, and a new members array must not wipe a half-typed expense.
  const latest = useRef({ members, me });
  latest.current = { members, me };
  useEffect(() => {
    if (!open) return;
    setState(initialState(entry, latest.current.members, latest.current.me));
    setError("");
    setScan({ busy: false, note: "" });
  }, [open, entry]);

  const set = (patch) => setState((s) => ({ ...s, ...patch }));
  const active = members.filter((m) => !m.left);
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  const amountCents = toCents(state.amount);

  const preview = useMemo(() => {
    if (!Number.isInteger(amountCents) || amountCents <= 0) return null;
    return computeShares(amountCents, specFrom(state), ids);
  }, [amountCents, state, ids]);

  const itemsTotal = state.items.reduce((s, i) => s + (Number.isInteger(toCents(i.price)) ? toCents(i.price) : 0), 0);

  const submit = async (e) => {
    e?.preventDefault?.();
    setError("");
    if (!state.description.trim()) return setError("Add a description.");
    if (!Number.isInteger(amountCents) || amountCents <= 0) return setError("Enter an amount.");
    if (preview && "error" in preview) return setError(preview.error);
    setSaving(true);
    try {
      await onSave({
        type: "expense",
        description: state.description,
        amount_cents: amountCents,
        paid_by: state.paid_by,
        occurred_on: state.occurred_on,
        category: state.category || guessCategory(state.description),
        split: specFrom(state),
        ...(state.repeat && !entry ? { repeat: state.repeat } : {}),
      });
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
      const res = await fetch("/api/scan-receipt", {
        method: "POST",
        headers: { "Content-Type": upload.type || "image/jpeg", ...(await turnstileHeaders()) },
        body: upload,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't read that receipt.");
      const items = (data.items || []).map((it, n) => {
        const qty = Number(it.quantity) > 1 ? Number(it.quantity) : 1;
        return {
          key: Date.now() + n,
          name: qty > 1 ? `${it.name} ×${qty}` : String(it.name || "Item"),
          price: (Math.round(Number(it.price || 0) * qty * 100) / 100).toFixed(2),
          members: active.map((m) => m.id),
        };
      });
      const total = Number(data.total) > 0 ? Number(data.total).toFixed(2) : "";
      setState((s) => ({
        ...s,
        mode: "itemized",
        items,
        amount: total || s.amount,
        description: s.description || (data.title && data.title !== "Receipt" ? data.title : s.description),
      }));
      setScan({ busy: false, note: `Read ${items.length} item${items.length === 1 ? "" : "s"}. Tap names to choose who had each.` });
    } catch (err) {
      setScan({ busy: false, note: err?.message || "Couldn't read that receipt. Add the items by hand instead." });
    }
  };

  const nameOf = (id) => members.find((m) => m.id === id)?.name || "?";

  const footer = (
    <div className="flex gap-2">
      {entry && onDelete && (
        <button type="button" onClick={onDelete} aria-label="Delete expense" className="press h-12 w-12 shrink-0 rounded-xl border border-border flex items-center justify-center text-red-400 hover:bg-red-500/10">
          <Trash2 className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
      <button
        type="submit"
        form="expense-form"
        disabled={saving}
        className="press flex-1 h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60"
      >
        {saving ? "Saving…" : entry ? "Save changes" : "Add expense"}
      </button>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title={entry ? "Edit expense" : "Add an expense"} footer={footer}>
      <form id="expense-form" onSubmit={submit} className="space-y-5">
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <FieldLabel htmlFor="exp-desc">What for</FieldLabel>
            <input
              id="exp-desc"
              className={inputClass}
              value={state.description}
              maxLength={120}
              placeholder="Groceries, rent, Airbnb…"
              onChange={(e) => set({ description: e.target.value })}
              autoComplete="off"
            />
          </div>
          <div className="w-32">
            <FieldLabel htmlFor="exp-amount">Amount</FieldLabel>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
              <input
                id="exp-amount"
                className={`${inputClass} pl-7 mono tabular-nums`}
                inputMode="decimal"
                value={state.amount}
                placeholder="0.00"
                onChange={(e) => set({ amount: e.target.value })}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="exp-payer">Paid by</FieldLabel>
            <select id="exp-payer" className={inputClass} value={state.paid_by} onChange={(e) => set({ paid_by: e.target.value })}>
              {active.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (you)` : m.name}</option>)}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="exp-date">Date</FieldLabel>
            <input id="exp-date" type="date" className={inputClass} value={state.occurred_on} max="2100-01-01" onChange={(e) => set({ occurred_on: e.target.value })} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <FieldLabel htmlFor="exp-cat">Category</FieldLabel>
            <select id="exp-cat" className={inputClass} value={state.category || guessCategory(state.description)} onChange={(e) => set({ category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          {!entry && (
            <div>
              <FieldLabel htmlFor="exp-repeat">Repeats</FieldLabel>
              <select id="exp-repeat" className={inputClass} value={state.repeat} onChange={(e) => set({ repeat: e.target.value })}>
                {REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
          )}
        </div>
        {state.repeat && (
          <p className="text-xs text-muted-foreground flex items-start gap-2 -mt-2">
            <Repeat className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            Added automatically on the same day each {state.repeat === "2weeks" ? "fortnight" : state.repeat}, split the same way. Stop it any time.
          </p>
        )}

        <div>
          <FieldLabel>Split</FieldLabel>
          <div className="flex flex-wrap gap-2" role="group" aria-label="How to split">
            {MODES.map((m) => <Chip key={m.id} active={state.mode === m.id} onClick={() => set({ mode: m.id })}>{m.label}</Chip>)}
          </div>
        </div>

        {state.mode === "equal" && (
          <div className="space-y-1.5">
            <div className="flex justify-end gap-3 text-xs">
              <button type="button" className="text-primary font-semibold" onClick={() => set({ equal: active.map((m) => m.id) })}>Everyone</button>
              <button type="button" className="text-muted-foreground font-semibold" onClick={() => set({ equal: [] })}>Nobody</button>
            </div>
            {active.map((m) => {
              const on = state.equal.includes(m.id);
              return (
                <label key={m.id} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-[#00c896]"
                    checked={on}
                    onChange={() => set({ equal: on ? state.equal.filter((x) => x !== m.id) : [...state.equal, m.id] })}
                  />
                  <Avatar id={m.id} name={m.name} size={28} />
                  <span className="flex-1 text-foreground">{m.name}</span>
                  <Share preview={preview} id={m.id} />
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
                  <span className="flex-1 text-foreground truncate">{m.name}</span>
                  <div className="relative w-28">
                    {state.mode === "exact" && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>}
                    <input
                      aria-label={`${m.name} ${state.mode === "exact" ? "amount" : "percent"}`}
                      className={`${inputClass} h-10 mono tabular-nums ${state.mode === "exact" ? "pl-7" : "pr-7"}`}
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
            <Remaining state={state} amountCents={amountCents} />
          </div>
        )}

        {state.mode === "shares" && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Give a kid half a share and a baby none. Shares can be any number.</p>
            {active.map((m) => {
              const v = Number(state.shares[m.id] ?? 0);
              const step = (d) => set({ shares: { ...state.shares, [m.id]: Math.max(0, Math.round((v + d) * 2) / 2) } });
              return (
                <div key={m.id} className="flex items-center gap-3 p-1.5">
                  <Avatar id={m.id} name={m.name} size={28} />
                  <span className="flex-1 min-w-0 text-foreground truncate">{m.name}</span>
                  <Share preview={preview} id={m.id} />
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" aria-label={`Fewer shares for ${m.name}`} onClick={() => step(-0.5)} className="press w-9 h-9 rounded-lg border border-border flex items-center justify-center"><Minus className="w-4 h-4" aria-hidden="true" /></button>
                    <input
                      aria-label={`${m.name} shares`}
                      className="h-9 w-14 rounded-lg bg-background/60 border border-border text-foreground text-center mono tabular-nums px-1 focus:outline-hidden focus:ring-2 focus:ring-primary/60"
                      inputMode="decimal"
                      value={state.shares[m.id] ?? 0}
                      onChange={(e) => set({ shares: { ...state.shares, [m.id]: e.target.value === "" ? 0 : e.target.value } })}
                    />
                    <button type="button" aria-label={`More shares for ${m.name}`} onClick={() => step(0.5)} className="press w-9 h-9 rounded-lg border border-border flex items-center justify-center"><Plus className="w-4 h-4" aria-hidden="true" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {state.mode === "itemized" && (
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Choose a receipt photo"
              onChange={(e) => { onReceipt(e.target.files?.[0]); e.target.value = ""; }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={scan.busy}
              className="press w-full h-12 rounded-xl border border-dashed border-primary/50 text-primary font-semibold flex items-center justify-center gap-2 hover:bg-primary/5 disabled:opacity-60"
            >
              {scan.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />}
              {scan.busy ? "Reading receipt…" : "Scan a receipt — new photo or one you already have"}
            </button>
            {scan.note && <p className="text-xs text-muted-foreground" role="status">{scan.note}</p>}

            {state.items.map((item, idx) => (
              <div key={item.key} className="rounded-xl p-3 space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
                <div className="flex gap-2">
                  <input
                    aria-label="Item name"
                    className={`${inputBase} h-10 flex-1 min-w-0`}
                    value={item.name}
                    placeholder="Item"
                    onChange={(e) => set({ items: state.items.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)) })}
                  />
                  <input
                    aria-label="Item price"
                    className="h-10 w-24 shrink-0 px-3 rounded-xl bg-background/60 border border-border text-foreground mono tabular-nums focus:outline-hidden focus:ring-2 focus:ring-primary/60"
                    inputMode="decimal"
                    value={item.price}
                    placeholder="0.00"
                    onChange={(e) => set({ items: state.items.map((x, i) => (i === idx ? { ...x, price: e.target.value } : x)) })}
                  />
                  <button type="button" aria-label="Remove item" onClick={() => set({ items: state.items.filter((_, i) => i !== idx) })} className="press w-10 h-10 shrink-0 rounded-lg text-muted-foreground hover:text-red-400 flex items-center justify-center"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {active.map((m) => {
                    const on = item.members.includes(m.id);
                    return (
                      <Chip
                        key={m.id}
                        active={on}
                        onClick={() => set({ items: state.items.map((x, i) => (i === idx ? { ...x, members: on ? x.members.filter((y) => y !== m.id) : [...x.members, m.id] } : x)) })}
                      >
                        {m.name}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => set({ items: [...state.items, { key: Date.now(), name: "", price: "", members: active.map((m) => m.id) }] })}
              className="press w-full h-10 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-white/5 flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Add an item
            </button>
            {state.items.length > 0 && Number.isInteger(amountCents) && (
              <p className="text-xs text-muted-foreground">
                Items {formatCents(itemsTotal)}
                {amountCents !== itemsTotal && ` · ${formatCents(amountCents - itemsTotal)} of tax, tip and fees shared in proportion`}
              </p>
            )}
          </div>
        )}

        {preview && "owed" in preview && state.mode !== "equal" && (
          <div className="rounded-xl p-3 text-sm space-y-1" style={{ background: "rgba(0,200,150,0.06)", border: "1px solid rgba(0,200,150,0.2)" }}>
            {Object.entries(preview.owed).map(([id, c]) => (
              <div key={id} className="flex justify-between"><span className="text-muted-foreground">{nameOf(id)}</span><span className="mono tabular-nums text-foreground">{formatCents(c)}</span></div>
            ))}
          </div>
        )}
        {error && <p className="text-sm font-medium" style={{ color: "#e5484d" }} role="alert">{error}</p>}
      </form>
    </Sheet>
  );
}

/** One person's share in the live preview, or nothing. */
function Share({ preview, id }) {
  if (!preview || !("owed" in preview) || !preview.owed[id]) return null;
  return <span className="mono tabular-nums text-sm text-muted-foreground">{formatCents(preview.owed[id])}</span>;
}

/** "$4.00 left" / "10% left" under an exact or percent split. */
function Remaining({ state, amountCents }) {
  if (state.mode === "exact") {
    if (!Number.isInteger(amountCents)) return null;
    const sum = Object.values(state.exact).reduce((s, v) => s + (Number.isInteger(toCents(v)) ? toCents(v) : 0), 0);
    const left = amountCents - sum;
    return <p className={`text-xs text-right ${left === 0 ? "text-primary" : "text-amber-400"}`}>{left === 0 ? "Adds up" : `${formatCents(Math.abs(left))} ${left > 0 ? "left" : "over"}`}</p>;
  }
  const sum = Object.values(state.percent).reduce((s, v) => s + (Number(v) || 0), 0);
  const left = Math.round((100 - sum) * 100) / 100;
  return <p className={`text-xs text-right ${left === 0 ? "text-primary" : "text-amber-400"}`}>{left === 0 ? "Adds up to 100%" : `${Math.abs(left)}% ${left > 0 ? "left" : "over"}`}</p>;
}
