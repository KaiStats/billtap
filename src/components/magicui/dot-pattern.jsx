/**
 * Magic UI DotPattern (magicui.design/docs/components/dot-pattern), adapted.
 *
 * A quiet grid of dots behind a hero. Upstream draws one <circle> per dot and
 * can make them glow; this is one SVG <pattern>, static, so it costs nothing
 * after paint and never moves. Colour comes from `currentColor`, so a
 * text-ink/… class sets it. aria-hidden: decoration only.
 */
import { useId } from "react";

export function DotPattern({ width = 18, height = 18, cx = 1, cy = 1, cr = 1, className = "" }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" data-dot-pattern
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}>
      <defs>
        <pattern id={`dots-${id}`} width={width} height={height} patternUnits="userSpaceOnUse">
          <circle cx={cx} cy={cy} r={cr} fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#dots-${id})`} />
    </svg>
  );
}
