import { useNavigate } from "react-router";
import { t } from "../../shared/i18n.js";

/**
 * Bills is one tab with two halves: the bills split on this phone
 * (/dashboard) and what you spent (/spending). Both routes are unchanged; this
 * is the switch between them, at the top of each.
 *
 * Switching replaces the history entry instead of adding one: going from Past
 * bills to Spending is looking at the other half of the same page, so Back
 * should leave Bills, not flip between the halves.
 *
 * @param {{ current: "bills" | "spending" }} props
 */
export default function HistorySegments({ current }) {
  const navigate = useNavigate();
  const parts = [
    { id: "bills", path: "/dashboard", label: t("Past bills") },
    { id: "spending", path: "/spending", label: t("Spending") },
  ];
  return (
    // The same segmented control as a group's tabs (BillTap 2.0): the page
    // you are on is a white card on the tinted track, not a gold fill.
    <nav aria-label={t("Bills")} className="flex gap-1 p-1 rounded-xl bg-secondary border border-card-edge">
      {parts.map((p) => {
        const on = p.id === current;
        return (
          <button
            key={p.id}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => { if (!on) navigate(p.path, { replace: true }); }}
            className={`flex-1 rounded-lg text-sm font-semibold transition-colors ${on ? "bg-card-fill text-ink shadow-surface" : "text-ink-2 hover:text-ink"}`}
          >
            {p.label}
          </button>
        );
      })}
    </nav>
  );
}
