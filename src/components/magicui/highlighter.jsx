/**
 * Magic UI Highlighter (magicui.design/docs/components/highlighter), adapted.
 *
 * A gold marker stroke swept once under a few words of a headline. Upstream
 * draws with the rough-notation library; this is a CSS background on the
 * words themselves, sized by framer-motion (already a dependency), so nothing
 * new ships and the headline lays out and wraps exactly as before.
 *
 *  - The words stay ordinary text: the heading reads, wraps and copies as
 *    before. The stroke is a background, so a screen reader never meets it.
 *  - It sweeps once, shortly after the page appears. Reduced motion: the
 *    stroke is simply there. The prerender runs with reduced motion, so the
 *    shipped HTML already carries the finished stroke.
 *  - Gold as a fill under ink words, never gold text (BillTap 2.0 rule).
 *
 * Marketing screens only.
 */
import { motion, useReducedMotion } from "framer-motion";

const STROKE = "0.3em";

export function Highlighter({ children, delay = 0.35 }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      data-highlighter
      className="box-decoration-clone bg-no-repeat"
      style={{
        backgroundImage: "linear-gradient(#F0B429, #F0B429)",
        backgroundPosition: "0 88%",
        borderRadius: "0.12em",
      }}
      initial={reduced ? false : { backgroundSize: `0% ${STROKE}` }}
      animate={{ backgroundSize: `100% ${STROKE}` }}
      transition={{ duration: 0.8, delay, ease: [0.65, 0, 0.35, 1] }}
    >
      {children}
    </motion.span>
  );
}
