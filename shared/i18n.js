/**
 * English and Spanish for the consumer app.
 *
 * ── How it works ────────────────────────────────────────────────────────────
 *
 * The English sentence is the key: `t("Add expense")`. Spanish comes from
 * shared/i18n-es.js (registered at start-up, see registerDictionary); anything missing falls back to the English, so a new
 * screen is never blank, and src/i18n.test.mjs fails the build until the
 * Spanish exists. Values are filled in by name: `t("{name} paid", { name })`.
 *
 * The language is chosen once per page load (the saved choice, else the
 * phone's language) and changing it reloads the page, so no component needs
 * to subscribe to anything. The Worker never sets a language, so everything
 * it says stays English; screens translate what they show.
 *
 * Only the consumer app is translated. The restaurant pages and the
 * marketing site are English, by decision.
 *
 * Amounts keep US formatting ($1,234.56) in both languages: Spanish speakers in
 * the US read dollars that way. Dates follow the language.
 */

export const LANGS = /** @type {const} */ (['en', 'es']);
export const LANG_KEY = 'billtap-lang';

let active = 'en';
/**
 * The Spanish, once loaded. Not imported here: it is ~23 KB gzipped, and
 * everyone else would download it on every page. The app loads it as its own
 * chunk before the first render, on Spanish phones only (src/lib/language.js);
 * tests register it directly.
 * @type {Record<string, string>}
 */
let dictionary = {};

/** @param {Record<string, string>} dict */
export function registerDictionary(dict) {
  dictionary = dict || {};
}

/** The language this page shows. */
export const activeLang = () => active;

/** For the app's start-up and for tests. Anything but 'es' is English. */
export function setActiveLang(lang) {
  active = lang === 'es' ? 'es' : 'en';
  return active;
}

/**
 * The saved choice, else the first of the phone's languages we have.
 * @param {{ saved?: string|null, languages?: readonly string[] }} [env]
 */
export function chooseLang({ saved = null, languages = [] } = {}) {
  if (saved === 'es' || saved === 'en') return saved;
  for (const l of languages) {
    if (/^es\b/i.test(l)) return 'es';
    if (/^en\b/i.test(l)) return 'en';
  }
  return 'en';
}

/**
 * In a browser the language is chosen as this module loads, before any screen
 * code runs, so a label defined at module level (the bottom bar's) is already
 * in the right language. The Worker and the tests have no window: English.
 */
/** @type {any} */
const browser = /** @type {any} */ (globalThis).window;
if (browser) {
  try {
    let saved = null;
    try { saved = browser.localStorage.getItem(LANG_KEY); } catch { /* private mode */ }
    setActiveLang(chooseLang({ saved, languages: browser.navigator?.languages || [browser.navigator?.language || 'en'] }));
    if (browser.document) browser.document.documentElement.lang = active;
  } catch {
    active = 'en';
  }
}

/** A locale for dates and plural rules. Amounts are formatted elsewhere, in en-US. */
export const dateLocale = () => (active === 'es' ? 'es-US' : 'en-US');

/**
 * @param {string} text the English, which is also the key
 * @param {Record<string, string|number>} [vars]
 */
export function t(text, vars) {
  const s = (active === 'es' && dictionary[text]) || text;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (whole, key) => (key in vars ? String(vars[key]) : whole));
}

/** "1 expense" / "3 expenses", in either language. */
export function plural(n, one, many, vars = {}) {
  return t(n === 1 ? one : many, { n, ...vars });
}

/**
 * A weekday's name in the page's language, 0 = Sunday. English keeps the
 * names the rest of the app uses; Spanish comes from the browser's own
 * calendar data ("lunes"), so nothing here can be misspelled.
 */
export function weekdayName(i, english) {
  if (active !== 'es') return english;
  try {
    return new Date(Date.UTC(2024, 0, 7 + i)).toLocaleDateString('es-US', { weekday: 'long', timeZone: 'UTC' });
  } catch {
    return english;
  }
}
