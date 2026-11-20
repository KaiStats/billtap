/**
 * The consumer app's spot illustrations (public/img/illustrations/).
 *
 * Original art made for BillTap with Nano Banana 2.1 in the bright palette,
 * cut out to a transparent background so they sit on paper or on a white card.
 * Always decorative: the heading next to each one says what it means, so the
 * image carries alt="" and is skipped by screen readers.
 */
const ART = {
  "friends-table": { w: 560, h: 442 },
  "settled-high-five": { w: 560, h: 546 },
  "home-expenses": { w: 560, h: 404 },
};

/** @param {{ name: keyof typeof ART, className?: string }} props */
export default function Illustration({ name, className = "" }) {
  const art = ART[name];
  return (
    <img
      src={`/img/illustrations/${name}.webp`}
      alt=""
      aria-hidden="true"
      width={art.w}
      height={art.h}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`select-none pointer-events-none h-auto ${className}`}
    />
  );
}
