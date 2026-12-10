import { Check } from "lucide-react";
import { t } from "../../../shared/i18n.js";
import { settlementSummary } from "../../../shared/settlement.js";

/**
 * The table at a glance: a gold ring that fills as dishes are claimed, with
 * what is still on nobody's tab in the middle, tax and tip included, the
 * same figure the host's screen shows. CSS only (diner path).
 */
export default function TableRing({ session }) {
  const list = Array.isArray(session?.items) ? session.items : [];
  const lineTotal = (it) => (Number(it.price) || 0) * (it.quantity || 1);
  const subtotal = list.reduce((s, it) => s + lineTotal(it), 0);
  const open = list.filter((it) => !(it.claimed_by || []).length);
  const openSub = open.reduce((s, it) => s + lineTotal(it), 0);
  const pct = subtotal > 0 ? Math.round(((subtotal - openSub) / subtotal) * 100) : 0;
  const left = settlementSummary(session).unclaimed;
  const done = list.length > 0 && open.length === 0;

  return (
    <div className="flex items-center gap-4 rounded-3xl border border-card-edge bg-card-fill p-4 shadow-surface" data-testid="table-ring">
      <div
        aria-hidden="true"
        className="table-ring grid h-20 w-20 shrink-0 place-items-center rounded-full"
        style={/** @type {import("react").CSSProperties} */ ({ "--ring-p": pct })}
      >
        <span className="grid h-[64px] w-[64px] place-items-center rounded-full bg-card-fill">
          {done
            ? <span className="animate-pop grid h-9 w-9 place-items-center rounded-full bg-success text-white"><Check className="h-5 w-5" strokeWidth={3} /></span>
            : <span className="mono text-sm font-bold tabular-nums text-ink">{pct}%</span>}
        </span>
      </div>
      <div className="min-w-0" role="status" aria-live="polite">
        {done ? (
          <>
            <p className="font-display text-lg font-bold leading-tight text-ink">{t("All claimed")}</p>
            <p className="text-sm text-ink-2">{t("Every dish has someone on it")}</p>
          </>
        ) : (
          <>
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("Left on the table")}</p>
            <p key={left.toFixed(2)} className="mono animate-value-tick text-2xl font-bold tabular-nums text-ink">${left.toFixed(2)}</p>
            <p className="text-sm text-ink-2">
              {open.length === 1 ? t("1 dish nobody has tapped") : t("{n} dishes nobody has tapped", { n: open.length })}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
