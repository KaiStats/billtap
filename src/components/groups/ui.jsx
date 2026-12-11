/**
 * Small pieces shared by the Groups screens: a sheet that slides up from the
 * bottom, the card surface, chips and an avatar.
 *
 * A sheet of its own rather than components/BottomSheet.jsx: that one is a
 * picker with a fixed header and no scrolling body, and the expense form is a
 * long form that has to scroll above the phone's keyboard.
 */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { t } from "../../../shared/i18n.js";
import { SectionLabel } from "@/components/ui/section-label";

/**
 * A card's surface, as classes: theme-owned tokens (src/index.css, docs/THEME.md).
 * Replaces the CARD_STYLE inline object (BillTap 2.0 Phase 2D), which every
 * group screen spread onto its cards.
 */
export const CARD = "bg-card-fill border border-card-edge shadow-surface";

/** @param {{ open: boolean, onClose: () => void, title: string, children?: any, footer?: any }} props */
export function Sheet({ open, onClose, title, children, footer }) {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = "hidden";
    const t = setTimeout(() => closeRef.current?.focus(), 30);
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  // Portalled to <body>: the page sits inside a transition wrapper that makes
  // its own stacking context, and from in there no z-index can rise above the
  // fixed bottom navigation, which then covers the sheet's save button.
  return createPortal(
    <div className="fixed inset-0 z-60 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-ink/55 gt-fade" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="gt-rise relative w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-background border border-card-edge shadow-2xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* BillTap 2.0 (Figma "13 · Add expense"): paper sheet, the title in
            the display face, a round white close button. */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-card-edge">
          <h2 className="font-display font-bold text-ink text-lg">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="press w-11 h-11 flex items-center justify-center rounded-full text-ink bg-card-fill border border-card-edge hover:bg-secondary"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-card-edge bg-background">{footer}</div>}
      </div>
      <style>{`
        .gt-fade{animation:gtFade .18s ease-out}
        .gt-rise{animation:gtRise .26s cubic-bezier(.23,1,.32,1)}
        @keyframes gtFade{from{opacity:0}to{opacity:1}}
        @keyframes gtRise{from{transform:translateY(24px);opacity:.6}to{transform:none;opacity:1}}
        @media (prefers-reduced-motion: reduce){.gt-fade,.gt-rise{animation:none}}
      `}</style>
    </div>,
    document.body,
  );
}

/** @param {{ active?: boolean, onClick?: () => void, children?: any, label?: string }} props */
export function Chip({ active, onClick, children, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={`press px-4 h-10 rounded-full text-sm font-semibold transition border ${
        active
          ? "bg-ink-fill text-on-ink border-ink-fill"
          : "bg-card-fill text-ink-2 border-card-edge hover:text-ink hover:border-ink/30"
      }`}
    >
      {children}
    </button>
  );
}

// Theme-owned (index.css --avatar-1..8): the dark set is the one this used to
// hard-code; the bright set is the category palette.
const AVATAR_COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--avatar-${n})`);

function colorFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** @param {{ id: string, name: string, size?: number }} props */
export function Avatar({ id, name, size = 32 }) {
  const initials = String(name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-full font-bold shrink-0"
      // Dark: a 15% tint with the colour as the letters (as it always was).
      // Bright: a solid fill with ink letters, like the rest of the colourful
      // UI. The theme picks via --avatar-fill/-ink/-edge (src/index.css).
      style={{
        width: size, height: size, fontSize: size * 0.38,
        background: `color-mix(in srgb, ${colorFor(id)} var(--avatar-fill, 15%), transparent)`,
        color: `color-mix(in srgb, #1e2430 var(--avatar-ink, 0%), ${colorFor(id)})`,
        border: `1px solid color-mix(in srgb, ${colorFor(id)} var(--avatar-edge, 33%), transparent)`,
      }}
    >
      {initials}
    </span>
  );
}

/** An input's look without a width, for fields that sit beside others in a row. */
export const inputBase =
  "h-12 px-3.5 rounded-xl bg-card-fill border border-input text-base text-ink placeholder:text-ink-3 focus:outline-hidden focus:ring-2 focus:ring-ring";
export const inputClass = `w-full ${inputBase}`;

/** @param {{ children?: any, htmlFor?: string }} props */
export function FieldLabel({ children, htmlFor }) {
  return <SectionLabel as="label" htmlFor={htmlFor} className="block mb-1.5">{children}</SectionLabel>;
}

/**
 * Share a text through the phone's share sheet, or copy it. Resolves to what happened.
 * @param {{ title: string, text: string, url?: string }} what
 */
export async function shareOrCopy({ title, text, url }) {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return "shared";
    }
  } catch (error) {
    if (error?.name === "AbortError") return "cancelled";
  }
  try {
    await navigator.clipboard.writeText([text, url].filter(Boolean).join(" "));
    return "copied";
  } catch {
    return "failed";
  }
}
