/**
 * English / Español. Saves the choice on this phone and reloads, so every
 * screen (and every label set when a module loads) comes up in the new
 * language at once. Each option is labelled in its own language, so someone
 * who cannot read the current one can still find theirs.
 *
 * BillTap 2.0: the same segmented control as the rest of the app (a tint
 * track, the chosen option a white card in ink). It was the last gold
 * selected state; gold is kept for the one action on a screen. Both forms
 * now meet the 44px touch target.
 */
import { activeLang, LANG_KEY, t } from "../../shared/i18n.js";

export default function LanguageSwitch({ className = "", compact = false }) {
  const current = activeLang();
  const choose = (lang) => {
    if (lang === current) return;
    try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode: still switch for this load */ }
    window.location.reload();
  };
  // A guest at a table: one small link to the other language, out of the way.
  if (compact) {
    const other = current === "es" ? "en" : "es";
    return (
      <button type="button" lang={other} onClick={() => choose(other)} className={`press shrink-0 min-h-11 px-2 text-sm font-semibold text-link underline underline-offset-4 ${className}`}>
        {other === "es" ? "Español" : "English"}
      </button>
    );
  }
  const option = (lang, label) => (
    <button
      type="button"
      lang={lang}
      onClick={() => choose(lang)}
      aria-pressed={current === lang}
      className={`press px-4 min-h-11 rounded-lg text-sm font-semibold ${current === lang ? "bg-card-fill text-ink shadow-surface" : "text-ink-2 hover:text-ink"}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t("Language")} className={`inline-flex items-center gap-1 rounded-xl p-1 bg-secondary border border-card-edge ${className}`}>
      {option("en", "English")}
      {option("es", "Español")}
    </div>
  );
}
