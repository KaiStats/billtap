/**
 * Loads the Spanish before the app's first render, on Spanish phones only.
 *
 * shared/i18n.js has already chosen the language as it loaded. If it is
 * Spanish, the dictionary is fetched as its own chunk; the app mounts once it
 * is in, so the first frame is already in Spanish. If the fetch fails (an old
 * cached shell, no signal), the page falls back to English rather than showing
 * a mix.
 */
import { activeLang, registerDictionary, setActiveLang } from "../../shared/i18n.js";

export function loadLanguage() {
  if (activeLang() !== "es") return Promise.resolve("en");
  return import("../../shared/i18n-es.js")
    .then((m) => { registerDictionary(m.ES); return "es"; })
    .catch(() => {
      setActiveLang("en");
      try { document.documentElement.lang = "en"; } catch { /* ignore */ }
      return "en";
    });
}
