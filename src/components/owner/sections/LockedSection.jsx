import { Lock } from "lucide-react";

/** A section the restaurant's plan does not include, kept visible with a lock. */
export default function LockedSection({ title, children }) {
  return (
    <section className="mt-10 p-6 rounded-2xl" data-locked
      style={{ background: "var(--card-fill)", border: "1px dashed var(--card-edge)" }}>
      <h2 className="text-lg font-bold flex items-center gap-2">
        <Lock className="w-4 h-4" aria-hidden="true" /> {title}
      </h2>
      <div className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>{children}</div>
    </section>
  );
}
