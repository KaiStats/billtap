import React from "react";

/**
 * One number on the owner side: a label, the value, and a line of context.
 *
 * Replaces the two hand-rolled tiles that grew up separately — `Stat` in
 * RestaurantDashboard.jsx and `Tile` in FinanceModule.jsx — which drew the same
 * thing with different padding and different colour rules. BillTap 2.0 spec,
 * "Shared components".
 *
 * The colour of the number says what it MEANS, never a hex: a caller asks for
 * `tone="bad"`, and what "bad" looks like lives in the theme (index.css
 * .bright), so a change of palette is one file, not forty call sites.
 *
 * `size`: "lg" is the dashboard's headline row, "md" the denser finance grid.
 */

/** @type {Record<string, string>} */
const TONE = {
  neutral: "var(--text-primary)",
  brand: "var(--notice-text)",
  good: "var(--money-owed)",
  bad: "var(--error-text)",
  info: "hsl(var(--info-muted-foreground))",
};

/**
 * @param {{ label: any, value: any, hint?: any,
 *   tone?: "neutral" | "brand" | "good" | "bad" | "info",
 *   size?: "lg" | "md" }} props
 */
export default function StatTile({ label, value, hint, tone = "neutral", size = "lg" }) {
  return (
    <div
      // min-w-0 + break-words: with text at 200% one long word ("Returning")
      // was wider than a grid column, the tile could not shrink below it, and
      // the whole page scrolled sideways (BillTap 2.0 phase 6 sweep).
      className={`${size === "lg" ? "p-5" : "p-4"} rounded-2xl min-w-0 break-words`}
      style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}
    >
      <div className={`${size === "lg" ? "text-3xl" : "text-2xl"} font-black tabular-nums`} style={{ color: TONE[tone] || TONE.neutral }}>
        {value}
      </div>
      <div className="mt-1 text-sm font-semibold text-foreground">{label}</div>
      {hint ? <div className="mt-0.5 text-xs" style={{ color: "var(--text-tertiary)" }}>{hint}</div> : null}
    </div>
  );
}
