import React from "react";
import { outcomeLabel } from "../../../shared/guest-recovery.js";

/**
 * Where an unhappy guest stands, as a chip: open, being handled, or how it
 * ended.
 *
 * It used to be a line of small coloured text — green for any status, grey for
 * none — so "Not recovered" and "Recovered" were the same green. Each state now
 * has its own tint, and the words are always there: colour is never the only
 * signal (WCAG 1.4.1). The tints are the theme's *-muted pairs, each built to
 * pass 4.5:1.
 *
 * The words come from outcomeLabel in shared/guest-recovery.js, the same
 * labels the outcome buttons and the server use.
 */

/** @type {Record<string, string>} */
const LOOK = {
  open: "bg-danger-muted text-danger-muted-foreground",
  handling: "bg-warning-muted text-warning-muted-foreground",
  recovered: "bg-success-muted text-success-muted-foreground",
  partial: "bg-success-muted text-success-muted-foreground",
  follow_up: "bg-info-muted text-info-muted-foreground",
  not_recovered: "bg-secondary text-foreground",
  guest_left: "bg-secondary text-foreground",
};

/** @param {{ status?: string | null, claimedAt?: string | null }} props */
export default function StatusChip({ status = null, claimedAt = null }) {
  const key = status || "open";
  const time = claimedAt
    ? new Date(claimedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : null;
  return (
    <span
      data-status={key}
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${LOOK[key] || LOOK.open}`}
    >
      {outcomeLabel(status)}
      {time ? ` · picked up ${time}` : ""}
    </span>
  );
}
