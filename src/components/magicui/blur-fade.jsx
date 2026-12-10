/**
 * Magic UI BlurFade (magicui.design/docs/components/blur-fade), adapted.
 *
 * A section fades up out of a light blur the first time it scrolls into view.
 *
 * Changes from upstream, so it never hides content a visitor should see:
 *  - Only what starts below the fold animates. Anything on screen when the
 *    page mounts stays exactly as painted: no flash over the prerendered
 *    snapshot, no delay to the first paint, nothing for the LCP to wait on.
 *  - Reduced motion: a plain <div>, no animation at all. The prerender runs
 *    with reduced motion too, so the shipped HTML is always fully visible
 *    (no inline opacity: 0 for crawlers or no-JS visitors).
 *  - It hides an off-screen section instantly (no visible fade-out), then
 *    reveals it once, with a short delay the caller can stagger.
 *
 * BillTap 2.0 rule: Magic UI is for marketing and owner screens only.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";

const SHOWN = { opacity: 1, y: 0, filter: "blur(0px)" };
const HIDDEN = { opacity: 0, y: 16, filter: "blur(6px)" };

export function BlurFade({ children, className = "", delay = 0, ...props }) {
  const reduced = useReducedMotion();
  const ref = useRef(null);
  // "static": painted on screen at mount, never animated.
  // "waiting": started below the fold, hidden until it scrolls in.
  const [phase, setPhase] = useState("static");
  const inView = useInView(ref, { once: true, margin: "0px 0px -80px 0px" });

  useLayoutEffect(() => {
    if (reduced || !ref.current) return;
    if (ref.current.getBoundingClientRect().top > window.innerHeight) setPhase("waiting");
  }, [reduced]);

  if (reduced) return <div className={className} {...props}>{children}</div>;

  const show = phase === "static" || inView;
  return (
    <motion.div
      ref={ref}
      data-blur-fade={phase}
      className={className}
      initial={false}
      animate={show ? SHOWN : HIDDEN}
      transition={phase === "waiting" && show
        ? { duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] }
        : { duration: 0 }}
      {...props}
    >
      {children}
    </motion.div>
  );
}
