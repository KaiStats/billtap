import { Avatar } from "@/components/groups/ui";
import { t } from "../../../shared/i18n.js";

/**
 * Who is on something, as overlapping faces: "Kim, Dev and 2 more".
 *
 * Built on the themed Avatar in groups/ui so a person keeps the same colour on
 * every screen (the colour is hashed from their participant id, never from the
 * name, so two Kims at one table still look different).
 *
 * The faces are a picture; the names are the information. The stack is one
 * role="img" with every name in its label, so a screen reader hears the list
 * once instead of a run of initials. Callers that have room should still print
 * the names beside it — a 22px face is not how most people read "Dev".
 *
 * Plain CSS, no animation library: this renders on the guest path, where
 * framer-motion was deliberately taken off (see src/App.jsx, AnimatedPage).
 *
 * @param {{
 *   people: Array<{ id: string, name: string }>,
 *   max?: number,
 *   size?: number,
 *   label?: string,
 *   className?: string,
 * }} props
 */
export default function AvatarStack({ people, max = 4, size = 24, label, className = "" }) {
  const list = Array.isArray(people) ? people.filter(Boolean) : [];
  if (list.length === 0) return null;

  // Show max faces, or max - 1 plus a "+N" chip when there are more, so the
  // stack is never wider than max slots.
  const overflow = list.length > max ? list.length - (max - 1) : 0;
  const shown = overflow ? list.slice(0, max - 1) : list;
  const names = list.map((p) => p.name).filter(Boolean);
  const aria = label || (overflow
    ? t("{names} and {n} more", { names: names.slice(0, max - 1).join(", "), n: overflow })
    : names.join(", "));

  // Each face overlaps the last by a third, and wears a ring in the card colour
  // so the overlap reads as separate people rather than one blob.
  const overlap = Math.round(size / 3);
  return (
    // isolate: the faces use z-index to overlap left over right, and as flex
    // items that z-index is live. Without a stacking context of its own the
    // stack painted over the claim screen's fixed footer.
    <span role="img" aria-label={aria} className={`inline-flex items-center isolate ${className}`}>
      {shown.map((p, i) => (
        <span
          key={p.id}
          className="inline-flex rounded-full"
          style={{ marginLeft: i === 0 ? 0 : -overlap, boxShadow: "0 0 0 2px hsl(var(--card))", zIndex: shown.length - i }}
        >
          <Avatar id={p.id} name={p.name} size={size} />
        </span>
      ))}
      {overflow > 0 && (
        <span
          aria-hidden="true"
          className="inline-flex items-center justify-center rounded-full font-bold tabular-nums bg-secondary text-secondary-foreground"
          style={{ position: "relative", zIndex: shown.length + 1, minWidth: size, height: size, padding: "0 4px", fontSize: Math.max(10, size * 0.42), marginLeft: -overlap, boxShadow: "0 0 0 2px hsl(var(--card))" }}
        >
          +{overflow}
        </span>
      )}
    </span>
  );
}
