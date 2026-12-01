import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A dollar amount, set the way every money figure in BillTap is set: tabular
 * mono numerals (columns line up, a changing total does not jitter), two
 * decimals, and colour by meaning rather than by sign.
 *
 * `tone` says what the number IS to the person reading it — owed to them,
 * owed by them, a warning — and the theme decides what that looks like
 * (--money-owed, --money-owe, --notice-text). Colour is never the only signal:
 * the words beside a Money say which way it goes.
 *
 * It formats and nothing else. It never rounds a total in its own way, adds
 * up, or converts: the value arrives computed by shared/ (receipt-math,
 * settlement, finance), which is where the arithmetic and its tests live.
 *
 * `tick` replays a short rise when the value changes (animate-value-tick, CSS,
 * reduced-motion safe). The text is the final value from the first frame.
 *
 * @param {{
 *   value: number,
 *   tone?: "default" | "owed" | "owe" | "notice" | "muted",
 *   size?: "sm" | "md" | "lg" | "xl" | "hero",
 *   tick?: boolean,
 *   className?: string,
 *   [key: string]: any,
 * }} props
 */
export default function Money({ value, tone = "default", size = "md", tick = false, className = "", ...props }) {
  const text = formatMoney(value);
  return (
    <span
      key={tick ? text : undefined}
      className={cn(
        "mono tabular-nums font-semibold",
        {
          default: "text-ink",
          owed: "text-owed",
          owe: "text-owe",
          notice: "text-notice-ink",
          muted: "text-ink-3",
        }[tone],
        {
          sm: "text-sm",
          md: "text-base",
          lg: "text-xl",
          xl: "text-3xl",
          hero: "text-4xl sm:text-5xl tracking-tight",
        }[size],
        tick && "inline-block animate-value-tick",
        className,
      )}
      {...props}
    >
      {text}
    </span>
  );
}

/** The same text Money renders, for aria-labels and share text. */
export function formatMoney(value) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  return `${safe < 0 ? "−" : ""}$${Math.abs(safe).toFixed(2)}`;
}
