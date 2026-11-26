import { useNavigate } from "react-router";
import { t } from "../../shared/i18n.js";

/**
 * History is one tab with two halves: the bills split on this phone
 * (/dashboard) and what you spent (/spending). Both routes are unchanged; this
 * is the switch between them, at the top of each.
 *
 * Switching replaces the history entry instead of adding one: going from Past
 * bills to Spending is looking at the other half of the same page, so Back
 * should leave History, not flip between the halves.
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
    <nav aria-label={t("History")} className="flex gap-1 p-1 rounded-2xl"
      style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
      {parts.map((p) => {
        const on = p.id === current;
        return (
          <button
            key={p.id}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => { if (!on) navigate(p.path, { replace: true }); }}
            className={`flex-1 rounded-xl text-sm font-semibold transition-colors ${on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {p.label}
          </button>
        );
      })}
    </nav>
  );
}
