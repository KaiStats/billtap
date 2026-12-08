/**
 * Magic UI BorderBeam (magicui.design/docs/components/border-beam), adapted.
 *
 * A short gradient that travels around its parent's border. The parent needs
 * `relative`; the beam is clipped to the border by a mask, so no
 * `overflow-hidden` (which would clip focus rings) is needed.
 *
 * Changes from upstream:
 *  - framer-motion (already a dependency) instead of motion/react.
 *  - Nothing renders when the visitor asks for reduced motion, or where the
 *    browser cannot move along `offset-path: rect()` (it would otherwise sit
 *    still as a coloured corner).
 *  - aria-hidden: it is decoration and says nothing a reader needs.
 *
 * BillTap 2.0 rule: Magic UI is for marketing and owner screens only, never
 * the guest or money path.
 */
import { motion, useReducedMotion } from "framer-motion";

const canTravel = typeof CSS !== "undefined" && typeof CSS.supports === "function"
  && CSS.supports("offset-path", "rect(0 auto auto 0 round 8px)");

export function BorderBeam({
  className = "",
  size = 80,
  delay = 0,
  duration = 8,
  colorFrom = "#F0B429",
  colorTo = "#E8A317",
  reverse = false,
  initialOffset = 0,
  borderWidth = 1.5,
}) {
  const reduced = useReducedMotion();
  if (reduced || !canTravel) return null;
  return (
    <div
      aria-hidden="true"
      data-border-beam
      className="pointer-events-none absolute inset-0 rounded-[inherit] border-(length:--border-beam-width) border-transparent mask-[linear-gradient(transparent,transparent),linear-gradient(#000,#000)] mask-intersect [mask-clip:padding-box,border-box]"
      style={/** @type {any} */ ({ "--border-beam-width": `${borderWidth}px` })}
    >
      <motion.div
        className={`absolute aspect-square bg-linear-to-l from-(--color-from) via-(--color-to) to-transparent ${className}`}
        style={/** @type {any} */ ({
          width: size,
          offsetPath: `rect(0 auto auto 0 round ${size}px)`,
          "--color-from": colorFrom,
          "--color-to": colorTo,
        })}
        initial={{ offsetDistance: `${initialOffset}%` }}
        animate={{
          offsetDistance: reverse
            ? [`${100 - initialOffset}%`, `${-initialOffset}%`]
            : [`${initialOffset}%`, `${100 + initialOffset}%`],
        }}
        transition={{ repeat: Infinity, ease: "linear", duration, delay: -delay }}
      />
    </div>
  );
}
