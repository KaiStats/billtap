/**
 * English / Español. Saves the choice on this phone and reloads, so every
 * screen (and every label set when a module loads) comes up in the new
 * language at once. Each option is labelled in its own language, so someone
 * who cannot read the current one can still find theirs.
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
      <button type="button" lang={other} onClick={() => choose(other)} className={`press shrink-0 h-9 px-2 text-xs font-semibold text-primary underline underline-offset-4 ${className}`}>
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
      className={`press px-3 h-8 rounded-full text-xs font-semibold ${current === lang ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-foreground/5"}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t("Language")} className={`inline-flex items-center gap-1 rounded-full p-1 border border-border ${className}`}>
      {option("en", "English")}
      {option("es", "Español")}
    </div>
  );
}
