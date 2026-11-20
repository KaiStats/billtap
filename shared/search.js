/**
 * Search over expenses and payments, for one group or for all of them at once.
 *
 * Plain and exact on purpose: every word typed must match something about the
 * entry (description, note, category, who paid, who owes, the group, the
 * date) and an amount matches by value, so "45", "$45" and "45.00" all find a
 * $45.00 expense. Nothing is fuzzy, so nothing is surprising, and it runs on
 * the phone over entries already loaded: no history leaves the device to be
 * searched.
 */
import { CATEGORIES } from './group-ledger.js';

const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** A money-looking word as cents, or null. "$45", "45", "45.5", "45.50" → 4500 / 4550. */
export function amountQuery(word) {
  const m = /^\$?(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(word).replace(/,/g, ''));
  if (!m) return null;
  return Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, '0')) : 0);
}

/**
 * The text an entry can be found by.
 * @param {object} e entry
 * @param {{ name?: string, members?: { id: string, name: string }[] }} group
 */
function haystack(e, group) {
  const nameOf = (id) => group.members?.find((m) => m.id === id)?.name || '';
  return norm([
    e.description, e.note, e.category, LABEL[e.category], e.occurred_on, e.method, group.name,
    e.type === 'payment' ? 'payment paid' : 'expense',
    ...Object.keys(e.paid || {}).map(nameOf),
    ...Object.keys(e.owed || {}).map(nameOf),
  ].filter(Boolean).join(' \u0001 '));
}

/** Whether one entry matches every word of the query. An empty query matches everything. */
export function matchesQuery(e, group, query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = haystack(e, group);
  return words.every((w) => {
    const cents = amountQuery(w);
    if (cents !== null && (e.amount_cents === cents || e.orig_amount_cents === cents)) return true;
    return text.includes(w);
  });
}

/**
 * Every matching entry across loaded groups, newest first.
 * @param {{ group: any, entries: any[] }[]} loaded
 * @param {string} query
 * @param {number} [limit]
 */
export function searchGroups(loaded, query, limit = 50) {
  if (!norm(query).trim()) return [];
  const out = [];
  for (const { group, entries } of loaded) {
    for (const e of entries || []) {
      if (!e || e.deleted_at) continue;
      if (matchesQuery(e, group, query)) out.push({ group, entry: e });
    }
  }
  const when = (x) => String(x.entry.occurred_on || x.entry.created_date || '');
  return out.sort((a, b) => when(b).localeCompare(when(a))).slice(0, limit);
}
