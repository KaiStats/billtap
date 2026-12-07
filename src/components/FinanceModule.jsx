import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router";
import { Loader2, Upload, FileText, Sparkles, AlertTriangle, Check, Trash2, Plus } from "lucide-react";
import { invoke } from "@/api/functions";
import {
  UPLOAD_KINDS, MONEY_FIELDS, UPLOAD_MEDIA_TYPES, MAX_UPLOAD_BYTES,
  kpis, guestMonth, normalizeMonth, mergeDrafts,
  TARGET_FIELDS, targetStatus, trend, shiftMonth,
} from "../../shared/finance.js";
import { excelFileToCsv } from "@/lib/excelToCsv";
import StatTile from "@/components/owner/StatTile";
import EmptyState from "@/components/owner/EmptyState";

/**
 * Financial Intelligence, inside the restaurant dashboard.
 *
 * Two views share one load: "overview" (money and guests side by side, plus
 * the combined insights) and "finances" (upload → review → confirm, and the
 * month-by-month table). Every number shown is computed by shared/finance.js
 * from months the owner confirmed — Claude's draft is only ever a starting
 * point on the review form.
 */

const pct = (v) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
const usd = (v) => (v == null ? "—" : `$${Math.round(v).toLocaleString("en-US")}`);
const monthLabel = (m) =>
  m ? new Date(`${m}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : "";

const errorText = (err) =>
  err?.data?.error || err?.message || "Something went wrong";

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("The file could not be read"));
    reader.readAsDataURL(file);
  });
}

const isExcel = (file) => /\.xlsx$/i.test(file.name)
  || file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** One file → the Worker → Claude's draft. Excel is converted to CSV here first. */
async function uploadDocument(file, kind) {
  let mediaType;
  let base64;
  if (isExcel(file)) {
    const csv = await excelFileToCsv(file);
    if (!csv) throw new Error("That workbook looks empty.");
    mediaType = "text/csv";
    base64 = utf8ToBase64(csv);
  } else {
    mediaType = file.type === "application/pdf" || /\.pdf$/i.test(file.name) ? "application/pdf"
      : /\.(csv|txt)$/i.test(file.name) || file.type === "text/csv" ? "text/csv" : file.type;
    if (!UPLOAD_MEDIA_TYPES.includes(mediaType)) throw new Error("Upload a PDF, CSV or Excel (.xlsx) file.");
    if (file.size > MAX_UPLOAD_BYTES) throw new Error("Files are limited to 8 MB.");
    base64 = await readAsBase64(file);
  }
  if (base64.length * 0.75 > MAX_UPLOAD_BYTES) throw new Error("Files are limited to 8 MB.");
  const res = await invoke("uploadFinancialDocument", { file_name: file.name, media_type: mediaType, kind, base64 });
  return res.data.upload;
}

const ACCEPT = ".pdf,.csv,.txt,.xlsx,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function KindPicker({ value, onChange }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-xl h-11 px-3 text-sm bg-card-fill text-ink border border-input">
      {UPLOAD_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
    </select>
  );
}


// On paper: the AA text versions of "good" and "over target" (index.css .bright).
const ON = "var(--money-owed)";
const OFF = "var(--error-text)";
const pts = (d) => `${(Math.abs(d) * 100).toFixed(1)} pts`;

/** The owner's targets for the latest month: on track, or over/under by how much. */
function TargetStrip({ k, targets, here = false }) {
  const rows = targetStatus(k, targets);
  if (!rows.length && here) {
    return <p className="mt-4 text-sm text-ink-2">Set your own targets below to see which numbers are on track.</p>;
  }
  if (!rows.length) {
    return <p className="mt-4 text-xs text-ink-2">Set your own targets under <Link to="/restaurant-dashboard/finance" className="underline font-semibold text-link">Financial Intelligence</Link> to see which numbers are on track.</p>;
  }
  return (
    <ul className="mt-4 grid sm:grid-cols-2 gap-2">
      {rows.map((t) => (
        <li key={t.id} className="p-3 rounded-xl text-sm flex items-center justify-between gap-3 bg-card-fill border border-card-edge shadow-surface">
          <span className="font-semibold text-ink">{t.label} <span className="font-normal text-ink-2">· target {t.direction === "max" ? "≤" : "≥"} {pct(t.target)}</span></span>
          {/* The design's pill with a dot: green on track, red off it. */}
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${t.on_track ? "bg-success-muted text-success-muted-foreground" : "bg-danger-muted text-danger-muted-foreground"}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${t.on_track ? "bg-success" : "bg-destructive"}`} />
            {t.on_track ? "On track" : `${t.direction === "max" ? "Over" : "Under"} by ${pts(t.gap)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Six calendar months ending at the latest confirmed one; gaps stay gaps. */
function Trend({ snapshots, targets }) {
  const rows = trend(snapshots, 6);
  const cols = [["prime_cost_pct", "Prime cost"], ["labor_pct", "Labor"], ["cogs_pct", "Food & bev"], ["net_margin", "Net margin"]];
  const colour = (id, v) => {
    const t = targets?.[id];
    if (typeof t !== "number" || v == null) return undefined;
    const ok = id === "net_margin" ? v >= t : v <= t;
    return ok ? ON : OFF;
  };
  const latest = rows[rows.length - 1];
  const lastYear = snapshots.find((s) => String(s.month).slice(0, 10) === shiftMonth(latest.month, -12));
  const ly = lastYear ? kpis(lastYear) : null;
  const showTable = rows.filter((r) => r.confirmed).length >= 2;
  if (!showTable && !ly) return null;
  return (
    <section className="mt-6 p-5 rounded-2xl overflow-x-auto bg-card-fill border border-card-edge shadow-surface" tabIndex={0} aria-label={showTable ? "Last six months" : "Compared with last year"}>
      <h3 className="font-bold">{showTable ? "Last six months" : "Compared with last year"}</h3>
      {showTable && (<>
      <p className="text-xs mt-1 text-ink-2">Months you haven&apos;t confirmed show as —.{targets && Object.keys(targets).length ? " Green is on your target, red is off it." : ""}</p>
      <table className="mt-3 w-full text-sm min-w-[480px]">
        <thead>
          <tr className="text-ink-2">
            <th className="text-left py-2 font-normal">Month</th>
            {cols.map(([, l]) => <th key={l} className="text-right font-normal">{l}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr className="border-t border-card-edge" key={r.month}>
              <td className="py-2">{monthLabel(r.month)}</td>
              {cols.map(([id]) => <td key={id} className="text-right" style={{ color: colour(id, r[id]) }}>{pct(r[id])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      </>)}
      {ly && (
        <p className="mt-3 text-xs text-ink-2">
          Same month last year: revenue {usd(ly.revenue)}, prime cost {pct(ly.prime_cost_pct)}, labor {pct(ly.labor_pct)}.
        </p>
      )}
    </section>
  );
}

/** The owner sets their own targets, in percent. Blank means no target. */
function TargetsForm({ targets, onSaved }) {
  const [values, setValues] = useState(() => Object.fromEntries(
    TARGET_FIELDS.map((f) => [f.id, typeof targets?.[f.id] === "number" ? String(Math.round(targets[f.id] * 1000) / 10) : ""]),
  ));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setError(""); setSaved(false);
    try {
      const res = await invoke("saveFinanceTargets", { targets: values });
      onSaved(res.data.targets);
      setSaved(true);
    } catch (err) {
      const fields = err?.data?.fields;
      setError(fields ? Object.values(fields).join(". ") : errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
      <h3 className="font-bold">Your targets</h3>
      <p className="mt-1 text-xs text-ink-2">Your own goals, as a % of revenue. Leave one blank for no target. BillTap doesn&apos;t suggest numbers.</p>
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        {TARGET_FIELDS.map((f) => (
          <label key={f.id} className="text-sm">
            <span className="block mb-1">{f.label} <span className="text-ink-2">({f.direction === "max" ? "at most" : "at least"})</span></span>
            <span className="flex items-center gap-1">
              <input type="text" inputMode="decimal" value={values[f.id]} aria-label={`${f.label} target, percent`}
                onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                className="w-full rounded-lg px-3 py-2 bg-transparent border border-input" />
              <span className="text-ink-2">%</span>
            </span>
          </label>
        ))}
      </div>
      {error && <p className="mt-3 text-sm" style={{ color: OFF }}>{error}</p>}
      <div className="mt-4 flex items-center gap-3">
        <button type="submit" disabled={busy} className="h-11 px-4 rounded-xl font-semibold text-sm bg-primary text-ink shadow-surface">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save targets"}
        </button>
        {saved && <span className="text-sm flex items-center gap-1" style={{ color: ON }}><Check className="w-4 h-4" /> Saved</span>}
      </div>
    </form>
  );
}

function Insights({ data, onGenerate, busy, error, canGenerate }) {
  return (
    <section className="mt-8 p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-notice-ink" aria-hidden="true" />
          Combined insights{data?.month ? ` — ${monthLabel(data.month)}` : ""}
        </h2>
        <button type="button" onClick={onGenerate} disabled={busy || !canGenerate}
          className="text-sm font-semibold h-11 px-4 rounded-xl disabled:opacity-50 bg-primary text-ink shadow-surface">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : data ? "Refresh" : "Generate"}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-error-ink">{error}</p>}
      {!data && !error && (
        <p className="mt-3 text-sm text-ink-2">
          {canGenerate
            ? "Compares your latest confirmed month with your guest ratings for the same month."
            : "Confirm at least one month of figures to get insights."}
        </p>
      )}
      {data?.insights?.length > 0 && (
        <ul className="mt-4 space-y-4">
          {data.insights.map((i) => (
            <li key={i.title}>
              <p className="font-semibold">{i.title}</p>
              <p className="mt-1 text-sm text-ink-2">{i.body}</p>
              <p className="mt-1 text-xs text-ink-2">
                Based on: {i.fact_keys.map((k) => data.facts.find((f) => f.key === k)).filter(Boolean)
                  .map((f) => `${f.label} ${f.display}`).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
      {data && data.insights?.length === 0 && (
        <p className="mt-3 text-sm text-ink-2">Not enough data this month to say anything useful yet.</p>
      )}
      <p className="mt-4 text-xs text-ink-2">
        Written by AI from the numbers listed under each point. Things that happen in the same month are not proof one caused the other.
      </p>
    </section>
  );
}

function ReviewForm({ initialUploads, canUpload, onSaved, onCancel }) {
  const [uploads, setUploads] = useState(initialUploads);
  const merged = useMemo(() => mergeDrafts(uploads), [uploads]);
  const fromDraft = (m) => ({
    month: m.period_month ? m.period_month.slice(0, 7) : "",
    ...Object.fromEntries(MONEY_FIELDS.map((f) => [f.id, m.figures?.[f.id] ?? ""])),
    covers: m.covers ?? "",
  });
  const [values, setValues] = useState(() => ({ ...fromDraft(merged), notes: "" }));
  // Fields the owner typed in. A later document never overwrites those.
  const [touched, setTouched] = useState(() => new Set());
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("payroll");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const next = fromDraft(merged);
    setValues((v) => {
      const out = { ...v };
      for (const [k, val] of Object.entries(next)) if (!touched.has(k)) out[k] = val;
      return out;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merged]);

  const set = (k) => (e) => {
    const val = e.target.value;
    setTouched((t) => new Set(t).add(k));
    setValues((v) => ({ ...v, [k]: val }));
  };

  const addDocument = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAdding(true); setError("");
    try {
      const upload = await uploadDocument(file, kind);
      setUploads((u) => [...u, upload]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setAdding(false);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError(""); setErrors({});
    try {
      const res = await invoke("saveMonthlySnapshot", { snapshot: values, upload_ids: uploads.map((u) => u.id) });
      onSaved(res.data.snapshot);
    } catch (err) {
      setErrors(err?.data?.fields || {});
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const field = "mt-1 w-full h-11 rounded-xl px-3 text-base font-semibold bg-card-fill border border-input text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <form onSubmit={save} className="mt-4 p-5 rounded-2xl bg-card-fill border border-warning/40 shadow-surface">
      <h3 className="font-bold">Check these figures, then confirm</h3>
      {uploads.length > 0 && (
        <p className="mt-1 text-xs text-ink-2">
          Read by AI from {uploads.map((u) => u.file_name).join(", ")} ({merged.confidence} confidence).
          Blank means no document showed it. Anything you type is kept.
          {merged.notes ? ` Notes: ${merged.notes}` : ""}
        </p>
      )}
      {merged.other_months.length > 0 && (
        <p className="mt-2 text-xs text-notice-ink">
          Not used, because it covers a different month: {merged.other_months.join(", ")}.
        </p>
      )}
      <div className="mt-4 grid sm:grid-cols-3 gap-3">
        <label className="text-xs text-ink-2">Month
          <input type="month" required value={values.month} onChange={set("month")} className={field} />
          {errors.month && <span className="text-error-ink">{errors.month}</span>}
        </label>
        {MONEY_FIELDS.map((f) => (
          <label key={f.id} className="text-xs text-ink-2">{f.label} ($)
            <input inputMode="decimal" value={values[f.id]} onChange={set(f.id)} className={field}
              placeholder={f.id === "beverage_cost" ? "0 if you don't sell drinks" : ""} />
            {merged.sources[f.id] && !touched.has(f.id) && <span>from {merged.sources[f.id]}</span>}
            {errors[f.id] && <span className="text-error-ink">{errors[f.id]}</span>}
          </label>
        ))}
        <label className="text-xs text-ink-2">Covers (guests served)
          <input inputMode="numeric" value={values.covers} onChange={set("covers")} className={field} />
          {errors.covers && <span className="text-error-ink">{errors.covers}</span>}
        </label>
      </div>
      {canUpload && (
        <div className="mt-4 flex flex-wrap gap-3 items-center">
          <span className="text-xs text-ink-2">Add another document for this month:</span>
          <KindPicker value={kind} onChange={setKind} />
          <label className="text-xs font-semibold px-3 py-2 rounded-full cursor-pointer inline-flex items-center gap-1 border border-input">
            {adding ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add file
            <input type="file" accept={ACCEPT} className="sr-only" onChange={addDocument} disabled={adding} />
          </label>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-error-ink">{error}</p>}
      <div className="mt-4 flex gap-3">
        <button type="submit" disabled={saving || adding} className="text-sm font-semibold px-4 py-2 rounded-full inline-flex items-center gap-2 bg-owed text-ink">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Confirm month
        </button>
        <button type="button" onClick={onCancel} className="text-sm h-11 px-4 rounded-xl text-ink-2 hover:bg-secondary">Cancel</button>
      </div>
    </form>
  );
}

function UploadBox({ onDraft }) {
  const [kind, setKind] = useState("pnl");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try {
      onDraft(await uploadDocument(file, kind));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
      <h3 className="font-bold flex items-center gap-2"><Upload className="w-4 h-4" aria-hidden="true" /> Add a month</h3>
      <p className="mt-1 text-sm text-ink-2">
        Upload a P&amp;L, payroll report, bank statement or POS sales report (PDF, CSV or Excel). We read the figures; you check them before anything is saved. You can add more documents for the same month on the next step.
      </p>
      <div className="mt-4 flex flex-wrap gap-3 items-center">
        <KindPicker value={kind} onChange={setKind} />
        <label className="text-sm font-semibold h-11 px-4 rounded-xl cursor-pointer inline-flex items-center gap-2 bg-primary text-ink shadow-surface">
          {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Reading…</> : <><FileText className="w-4 h-4" /> Choose file</>}
          <input type="file" accept={ACCEPT} className="sr-only" onChange={onFile} disabled={busy} />
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-error-ink">{error}</p>}
    </div>
  );
}

export default function FinanceModule({ view, ratings, threshold }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [review, setReview] = useState(null); // { uploads: [...] }
  const [removing, setRemoving] = useState(null);
  const [insightBusy, setInsightBusy] = useState(false);
  const [insightError, setInsightError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await invoke("getFinanceData", {});
      setData(res.data);
      setLoadError("");
    } catch (err) {
      setLoadError(errorText(err));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const latest = data?.snapshots?.[0] || null;
  const latestKpis = useMemo(() => (latest ? kpis(latest) : null), [latest]);
  const latestGuests = useMemo(
    () => (latest ? guestMonth(ratings, normalizeMonth(latest.month), threshold, data?.time_zone) : null),
    [latest, ratings, threshold, data?.time_zone],
  );

  const removeUpload = async (u) => {
    if (!window.confirm(`Delete ${u.file_name}? Confirmed figures are kept; only the file is removed.`)) return;
    setRemoving(u.id);
    try {
      await invoke("removeFinancialUpload", { upload_id: u.id });
      await load();
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setRemoving(null);
    }
  };

  const generate = async () => {
    setInsightBusy(true); setInsightError("");
    try {
      const res = await invoke("generateCombinedInsights", {});
      setData((d) => ({ ...d, latest_insight: res.data }));
    } catch (err) {
      setInsightError(errorText(err));
    } finally {
      setInsightBusy(false);
    }
  };

  if (loadError) {
    return (
      <div className="mt-8 p-5 rounded-2xl flex gap-3 bg-card-fill border border-card-edge shadow-surface">
        <AlertTriangle className="w-5 h-5 shrink-0 text-error-ink" />
        <p className="text-sm">{loadError}</p>
      </div>
    );
  }
  if (!data) return <div className="mt-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin" /></div>;

  if (view === "overview") {
    return (
      <div className="mt-8">
        {latest ? (
          <>
            <h2 className="font-display text-lg font-bold">{monthLabel(latest.month)} at a glance</h2>
            <p className="text-xs mt-1 text-ink-2">Your latest confirmed month, and your guest ratings from the same month.</p>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatTile size="md" label="Revenue" value={usd(latestKpis.revenue)} />
              <StatTile size="md" label="Prime cost" value={pct(latestKpis.prime_cost_pct)} hint="Food, bev & labor ÷ revenue" />
              <StatTile size="md" label="Labor" value={pct(latestKpis.labor_pct)} hint="of revenue" />
              <StatTile size="md" label="Net margin" value={pct(latestKpis.net_margin)} />
              <StatTile size="md" label="Guest ratings" value={latestGuests.ratings} hint={latestGuests.avg_stars == null ? "" : `${latestGuests.avg_stars.toFixed(2)} average`} />
              <StatTile size="md" label="Low ratings" value={latestGuests.low_ratings} hint={`at or below ${threshold} stars`} />
              <StatTile size="md" label="Recovery rate" value={pct(latestGuests.recovery_rate)} hint={`${latestGuests.untouched_alerts} not handled`} />
              <StatTile size="md" label="Google taps" value={latestGuests.google_taps} />
            </div>
            <TargetStrip k={latestKpis} targets={data.targets} />
            <Trend snapshots={data.snapshots} targets={data.targets} />
          </>
        ) : (
          <EmptyState>No confirmed months yet. Open <Link to="/restaurant-dashboard/finance" className="underline font-semibold text-link">Financial Intelligence</Link> to add your first one.</EmptyState>
        )}
        <Insights data={data.latest_insight} onGenerate={generate} busy={insightBusy} error={insightError}
          canGenerate={Boolean(latest) && data.claude_configured} />
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      {/* BillTap 2.0 (Figma "22 · Financial Intelligence"): the latest
          confirmed month first, the way the design leads with it — revenue,
          then the three ratios, then your targets. Only confirmed figures;
          nothing shows until a month is confirmed. */}
      {latest && !review && (
        <section aria-labelledby="fi-glance">
          <p id="fi-glance" className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{monthLabel(latest.month)} · confirmed P&amp;L</p>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2 sm:col-span-1"><StatTile label="Revenue" value={usd(latestKpis.revenue)} hint={monthLabel(latest.month)} /></div>
            <StatTile label="Net margin" value={pct(latestKpis.net_margin)} hint="Confirmed" />
            <StatTile label="Prime cost" value={pct(latestKpis.prime_cost_pct)} hint="Food, bev & labor ÷ revenue" />
            <StatTile label="Labor" value={pct(latestKpis.labor_pct)} hint="of revenue" />
          </div>
          <TargetStrip k={latestKpis} targets={data.targets} here />
        </section>
      )}
      {!data.claude_configured && (
        <p className="text-sm p-4 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
          Document reading isn&apos;t switched on yet. You can still enter months by hand.
        </p>
      )}
      {data.claude_configured && !review && (
        <UploadBox onDraft={(upload) => setReview({ uploads: [upload] })} />
      )}
      {!review && (
        <button type="button" onClick={() => setReview({ uploads: [] })} className="min-h-11 text-sm underline text-ink-2">
          Enter a month by hand
        </button>
      )}
      {!review && (
        <TargetsForm targets={data.targets}
          // Reloaded, not patched: the server drops a briefing written
          // against the old targets, so the page must not keep showing it.
          onSaved={(targets) => { setData((d) => ({ ...d, targets })); load(); }} />
      )}
      {review && (
        <ReviewForm initialUploads={review.uploads} canUpload={data.claude_configured}
          onCancel={() => setReview(null)}
          onSaved={() => { setReview(null); load(); }} />
      )}

      <section className="p-5 rounded-2xl overflow-x-auto bg-card-fill border border-card-edge shadow-surface" tabIndex={0} aria-label="Confirmed months">
        <h3 className="font-bold">Confirmed months</h3>
        {data.snapshots.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">Nothing confirmed yet.</p>
        ) : (
          <table className="mt-3 w-full text-sm min-w-[560px]">
            <thead>
              <tr className="text-ink-2">
                <th className="text-left py-2 font-normal">Month</th>
                <th className="text-right font-normal">Revenue</th>
                <th className="text-right font-normal">Food &amp; bev</th>
                <th className="text-right font-normal">Labor</th>
                <th className="text-right font-normal">Prime cost</th>
                <th className="text-right font-normal">Net margin</th>
              </tr>
            </thead>
            <tbody>
              {data.snapshots.map((s) => {
                const k = kpis(s);
                return (
                  <tr className="border-t border-card-edge" key={s.month}>
                    <td className="py-2">{monthLabel(s.month)}</td>
                    <td className="text-right">{usd(k.revenue)}</td>
                    <td className="text-right">{pct(k.cogs_pct)}</td>
                    <td className="text-right">{pct(k.labor_pct)}</td>
                    <td className="text-right">{pct(k.prime_cost_pct)}</td>
                    <td className="text-right">{pct(k.net_margin)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {data.uploads.length > 0 && (
        <section className="p-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
          <h3 className="font-bold">Recent uploads</h3>
          <p className="mt-1 text-xs text-ink-2">Original files are deleted automatically after 90 days. The figures you confirmed are kept.</p>
          <ul className="mt-3 space-y-2 text-sm">
            {data.uploads.map((u) => (
              <li key={u.id} className="flex justify-between gap-3">
                <span className="truncate">{u.file_name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-ink-2">{{ extracted: "Not confirmed", confirmed: "Confirmed", failed: "Couldn't read", discarded: "Deleted" }[u.status]}</span>
                  {u.has_file && (
                    <button type="button" aria-label={`Delete ${u.file_name}`} disabled={removing === u.id}
                      onClick={() => removeUpload(u)} className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-ink-2 hover:bg-secondary">
                      {removing === u.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
