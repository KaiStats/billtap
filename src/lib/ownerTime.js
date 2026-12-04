/**
 * A time an owner reads at a glance: "Today, 7:01 PM", "Yesterday, 9:15 AM",
 * "Mon, Dec 1, 7:01 PM", and the year only when it is not this year.
 *
 * In the reader's own time zone, because "yesterday" is theirs. Replaces
 * toLocaleString()'s "12/3/2026, 12:01:46 PM" on the owner screens: seconds
 * and a numeric date are noise to someone deciding whether to walk over.
 *
 * @param {number|string|null|undefined} at  epoch ms (or anything Date takes)
 * @param {{ now?: number, locale?: string, timeZone?: string }} [options]
 * @returns {string}  "" when there is no usable time
 */
export function formatWhen(at, { now = Date.now(), locale, timeZone } = {}) {
  const ms = typeof at === "number" ? at : at ? new Date(at).getTime() : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const zone = timeZone ? { timeZone } : {};
  const dayKey = (t) => new Intl.DateTimeFormat("en-CA", { ...zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  const time = new Intl.DateTimeFormat(locale, { ...zone, hour: "numeric", minute: "2-digit" }).format(ms);
  const day = dayKey(ms);
  if (day === dayKey(now)) return `Today, ${time}`;
  if (day === dayKey(now - 86400000)) return `Yesterday, ${time}`;
  const sameYear = day.slice(0, 4) === dayKey(now).slice(0, 4);
  const date = new Intl.DateTimeFormat(locale, {
    ...zone, weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }),
  }).format(ms);
  return `${date}, ${time}`;
}
