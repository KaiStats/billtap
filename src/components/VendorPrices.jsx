import { useState } from "react";
import { Loader2, Receipt, TrendingUp, AlertTriangle, Check } from "lucide-react";
import { invoke } from "@/api/functions";
import { lineMismatch, vendorKey } from "../../shared/invoices.js";

/**
 * Vendor price alerts, inside Financial Intelligence.
 *
 *   PriceAlerts    the rises shared/invoices.js found among confirmed invoice
 *                  lines, biggest monthly cost first.
 *   InvoicesPanel  upload an invoice → check its lines and say which product
 *                  each one is → confirm. Plus the owner's alert threshold.
 *
 * Every number shown comes from the server's priceAlerts() over lines the
 * owner confirmed. Claude's read of the invoice is only the starting point of
 * the review form, same as a P&L.
 */

const card = { background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)" };
const muted = { color: "rgba(255,255,255,.5)" };
const fieldStyle = { background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", color: "#fff" };
const amber = "#f0b429";
const red = "#e5484d";

const usd = (v, digits = 2) => (v == null ? "—" : `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`);
const pctUp = (v) => `+${(v * 100).toFixed(1)}%`;
const shortDate = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const errorText = (err) => err?.data?.error || err?.message || "Something went wrong";
const ACCEPT = ".pdf,.csv,.txt,.xlsx,.jpg,.jpeg,.png,.webp,application/pdf,text/csv,image/jpeg,image/png,image/webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function PriceAlerts({ data, compact = false }) {
  const { alerts = [], total_monthly_impact: total = 0 } = data?.price_alerts || {};
  const threshold = data?.price_alert_pct ?? 0.05;
  if (compact && alerts.length === 0) return null;
  const shown = compact ? alerts.slice(0, 5) : alerts;
  return (
    <section className="mt-8 p-5 rounded-2xl" style={{ ...card, borderColor: alerts.length ? "rgba(240,180,41,.35)" : card.border }}>
      <h3 className="font-bold flex items-center gap-2"><TrendingUp className="w-4 h-4" aria-hidden="true" /> Vendor price increases</h3>
      {alerts.length === 0 ? (
        <p className="mt-2 text-sm" style={muted}>
          No product has gone up by {(threshold * 100).toFixed(1)}% or more since its last confirmed invoice.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm">
            <span className="text-2xl font-black" style={{ color: amber }}>{usd(total, 0)}</span>
            <span style={muted}> a month more than before, at what you bought in the last 30 days</span>
          </p>
          <ul className="mt-4 space-y-3">
            {shown.map((a) => (
              <li key={a.item_id} className="flex flex-wrap justify-between gap-2 text-sm"
                style={{ borderTop: "1px solid rgba(255,255,255,.07)", paddingTop: 10 }}>
                <div className="min-w-0">
                  <div className="font-semibold">{a.item}{a.unit ? ` (${a.unit})` : ""}</div>
                  <div className="text-xs" style={muted}>
                    {a.vendor}: {usd(a.previous_price)} on {shortDate(a.previous_date)} → {usd(a.latest_price)} on {shortDate(a.latest_date)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold" style={{ color: amber }}>{pctUp(a.change)}</div>
                  <div className="text-xs" style={muted}>
                    {a.monthly_impact > 0 ? `≈ ${usd(a.monthly_impact, 0)}/mo` : "no recent volume"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {compact && alerts.length > shown.length && (
            <p className="mt-3 text-xs" style={muted}>{alerts.length - shown.length} more on the Finances tab.</p>
          )}
          <p className="mt-4 text-xs" style={muted}>
            Compared with the last price you confirmed for the same product, vendor and unit. The monthly figure is the rise per unit
            times what you bought in the 30 days up to the latest invoice, so it is an estimate, not a bill.
          </p>
        </>
      )}
    </section>
  );
}

/** One line's product choice: an existing product, a new one, or not tracked. */
function ProductPicker({ value, onChange, items }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg px-2 py-1.5 text-xs w-full" style={fieldStyle}>
      <option value="__new">Track as a new product</option>
      <option value="">Don&apos;t track (fee, tax, one-off)</option>
      {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.unit ? ` (${i.unit})` : ""}</option>)}
    </select>
  );
}

const asText = (v) => (v == null ? "" : String(v));
const toNum = (v) => {
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return String(v).trim() === "" || !Number.isFinite(n) ? null : n;
};

function InvoiceReview({ upload, items, onSaved, onCancel }) {
  const x = upload.extracted || {};
  const [vendor, setVendor] = useState(x.vendor || "");
  const [date, setDate] = useState(x.invoice_date || "");
  const [number, setNumber] = useState(x.invoice_number || "");
  const [lines, setLines] = useState(() => (x.lines || []).map((l) => ({
    description: l.description || "",
    quantity: asText(l.quantity),
    unit: l.unit || "",
    unit_price: asText(l.unit_price),
    extended: asText(l.extended),
    choice: l.suggested_item_id || "__new",
    name: l.description || "",
  })));
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // A typed vendor can differ from the one the draft was matched against.
  const vendorItems = items.filter((i) => i.vendor_key === vendorKey(vendor));
  const setLine = (i, k) => (e) => {
    const val = typeof e === "string" ? e : e.target.value;
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError(""); setErrors({});
    try {
      await invoke("saveInvoice", {
        upload_id: upload.id,
        invoice: {
          vendor, invoice_date: date, invoice_number: number,
          lines: lines.map((l) => ({
            description: l.description, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price, extended: l.extended,
            item_id: l.choice && l.choice !== "__new" && vendorItems.some((i) => i.id === l.choice) ? l.choice : null,
            new_item: l.choice === "__new" ? { name: l.name || l.description } : null,
          })),
        },
      });
      onSaved();
    } catch (err) {
      setErrors(err?.data?.fields || {});
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full rounded-lg px-2 py-1.5 text-xs";
  return (
    <form onSubmit={save} className="mt-4 p-5 rounded-2xl" style={{ ...card, borderColor: "rgba(240,180,41,.35)" }}>
      <h3 className="font-bold">Check this invoice, then confirm</h3>
      <p className="mt-1 text-xs" style={muted}>
        Read by AI from {upload.file_name} ({x.confidence || "unknown"} confidence). Fix anything it misread, and say which product each line is
        so next time&apos;s price can be compared with this one.{x.notes ? ` Notes: ${x.notes}` : ""}
      </p>
      <div className="mt-4 grid sm:grid-cols-3 gap-3">
        <label className="text-xs" style={muted}>Vendor
          <input required value={vendor} onChange={(e) => setVendor(e.target.value)} className={`mt-1 ${input} text-sm`} style={fieldStyle} />
          {errors.vendor && <span style={{ color: red }}>{errors.vendor}</span>}
        </label>
        <label className="text-xs" style={muted}>Invoice date
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${input} text-sm`} style={fieldStyle} />
          {errors.invoice_date && <span style={{ color: red }}>{errors.invoice_date}</span>}
        </label>
        <label className="text-xs" style={muted}>Invoice number
          <input value={number} onChange={(e) => setNumber(e.target.value)} className={`mt-1 ${input} text-sm`} style={fieldStyle} />
        </label>
      </div>

      <div className="mt-4 space-y-3">
        {lines.map((l, i) => {
          const mismatch = lineMismatch({ quantity: toNum(l.quantity), unit_price: toNum(l.unit_price), extended: toNum(l.extended) });
          return (
            <div key={i} className="p-3 rounded-xl" style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)" }}>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <label className="col-span-2 text-[11px]" style={muted}>Description
                  <input value={l.description} onChange={setLine(i, "description")} className={input} style={fieldStyle} />
                </label>
                <label className="text-[11px]" style={muted}>Qty
                  <input inputMode="decimal" value={l.quantity} onChange={setLine(i, "quantity")} className={input} style={fieldStyle} />
                </label>
                <label className="text-[11px]" style={muted}>Unit
                  <input value={l.unit} onChange={setLine(i, "unit")} className={input} style={fieldStyle} />
                </label>
                <label className="text-[11px]" style={muted}>Unit price
                  <input inputMode="decimal" value={l.unit_price} onChange={setLine(i, "unit_price")} className={input} style={fieldStyle} />
                </label>
                <label className="text-[11px]" style={muted}>Line total
                  <input inputMode="decimal" value={l.extended} onChange={setLine(i, "extended")} className={input} style={fieldStyle} />
                </label>
              </div>
              <div className="mt-2 grid sm:grid-cols-2 gap-2">
                <ProductPicker value={l.choice} onChange={setLine(i, "choice")} items={vendorItems} />
                {l.choice === "__new" && (
                  <input aria-label="Product name" placeholder="Product name, e.g. Chicken breast" value={l.name}
                    onChange={setLine(i, "name")} className={input} style={fieldStyle} />
                )}
              </div>
              {mismatch && (
                <p className="mt-2 text-xs flex items-center gap-1" style={{ color: amber }}>
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                  Qty × price is {usd(mismatch.expected)}, but the line total is {usd(mismatch.billed)}. Check the invoice, or call the vendor.
                </p>
              )}
              {errors[`lines.${i}`] && <p className="mt-1 text-xs" style={{ color: red }}>{errors[`lines.${i}`]}</p>}
            </div>
          );
        })}
        {lines.length === 0 && <p className="text-sm" style={muted}>No lines were read from this invoice.</p>}
      </div>

      {errors.lines && <p className="mt-3 text-sm" style={{ color: red }}>{errors.lines}</p>}
      {error && <p className="mt-3 text-sm" style={{ color: red }}>{error}</p>}
      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={saving || lines.length === 0} className="text-sm font-semibold px-4 py-2 rounded-full inline-flex items-center gap-2"
          style={{ background: "#30a46c", color: "#fff" }}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Confirm invoice
        </button>
        <button type="button" onClick={onCancel} className="text-sm px-4 py-2" style={muted}>Cancel</button>
      </div>
    </form>
  );
}

function ThresholdForm({ value, onSaved }) {
  const [raw, setRaw] = useState(() => String(Math.round(value * 1000) / 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await invoke("savePriceAlertSettings", { price_alert_pct: raw });
      onSaved(res.data.price_alert_pct);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="mt-4 flex flex-wrap items-center gap-2 text-xs" style={muted}>
      <label htmlFor="price-alert-pct">Alert me when a price rises by</label>
      <input id="price-alert-pct" inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)}
        className="w-16 rounded-lg px-2 py-1 text-sm" style={fieldStyle} />
      <span>% or more</span>
      <button type="submit" disabled={busy} className="px-3 py-1 rounded-full" style={{ border: "1px solid rgba(255,255,255,.25)", color: "#fff" }}>
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}
      </button>
      {error && <span style={{ color: red }}>{error}</span>}
    </form>
  );
}

export function InvoicesPanel({ data, onChanged, upload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState(null);
  const items = data?.vendor_items || [];
  const pending = (data?.uploads || []).filter((u) => u.kind === "invoice" && u.status === "extracted");

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try {
      setReview(await upload(file, "invoice"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PriceAlerts data={data} />
      {review ? (
        <InvoiceReview upload={review} items={items}
          onCancel={() => setReview(null)}
          onSaved={() => { setReview(null); onChanged(); }} />
      ) : (
        <section className="p-5 rounded-2xl" style={card}>
          <h3 className="font-bold flex items-center gap-2"><Receipt className="w-4 h-4" aria-hidden="true" /> Add a supplier invoice</h3>
          <p className="mt-1 text-sm" style={muted}>
            Upload an invoice from any vendor as a PDF, a spreadsheet or a photo. We read the lines; you check them and say which product each one is.
            Once a product has two confirmed invoices, BillTap tells you when its price goes up.
          </p>
          {data?.claude_configured ? (
            <label className="mt-4 text-sm font-semibold px-4 py-2 rounded-full cursor-pointer inline-flex items-center gap-2"
              style={{ background: amber, color: "#0b0b0d" }}>
              {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Reading…</> : <><Receipt className="w-4 h-4" /> Choose invoice</>}
              <input type="file" accept={ACCEPT} className="sr-only" onChange={onFile} disabled={busy} />
            </label>
          ) : (
            <p className="mt-3 text-sm" style={muted}>Document reading isn&apos;t switched on yet.</p>
          )}
          {error && <p className="mt-3 text-sm" style={{ color: red }}>{error}</p>}
          {pending.length > 0 && (
            <div className="mt-4 text-sm">
              <span style={muted}>Waiting for you to confirm: </span>
              {pending.map((u) => (
                <button key={u.id} type="button" onClick={() => setReview(u)} className="underline mr-3">{u.file_name}</button>
              ))}
            </div>
          )}
          <ThresholdForm value={data?.price_alert_pct ?? 0.05} onSaved={() => onChanged()} />
        </section>
      )}
    </div>
  );
}
