/**
 * A from–to range of calendar days, in words: "Dec 1 – 31, 2026".
 *
 * Spending showed its period as raw ISO dates ("2026-12-01 to 2026-12-31").
 * The days are local calendar dates, so they are built as local dates (never
 * parsed as UTC midnight, which would show the day before in the Americas).
 *
 * @param {string} from  YYYY-MM-DD
 * @param {string} to    YYYY-MM-DD
 * @param {string} locale  e.g. dateLocale()
 * @returns {string}
 */
export function formatDayRange(from, to, locale = "en-US") {
  const day = (s) => {
    const [y, m, d] = String(s).split("-").map(Number);
    return new Date(y, m - 1, d, 12);
  };
  const a = day(from);
  const b = day(to);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return `${from} – ${to}`;
  const fmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" });
  return typeof fmt.formatRange === "function" ? fmt.formatRange(a, b) : `${fmt.format(a)} – ${fmt.format(b)}`;
}
