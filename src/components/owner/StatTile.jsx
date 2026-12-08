import React from "react";
import { SectionLabel } from "@/components/ui/section-label";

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
  neutral: "text-ink",
  brand: "text-notice-ink",
  good: "text-owed",
  bad: "text-error-ink",
  info: "text-info-muted-foreground",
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
      // BillTap 2.0: the label first as a small uppercase line, then the
      // number in mono, then its context — the order the eye wants.
      className={`${size === "lg" ? "p-5" : "p-4"} rounded-2xl min-w-0 break-words bg-card-fill border border-card-edge shadow-surface`}
    >
      <SectionLabel as="div">{label}</SectionLabel>
      <div className={`mono mt-1.5 ${size === "lg" ? "text-4xl" : "text-2xl"} font-bold tabular-nums ${TONE[tone] || TONE.neutral}`}>
        {value}
      </div>
      {hint ? <div className="mt-1 text-sm text-ink-2">{hint}</div> : null}
    </div>
  );
}
