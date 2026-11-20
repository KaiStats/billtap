/**
 * People: everyone you share money with, across every group, and where you
 * stand with each of them.
 *
 * A group member is a name, not an account, so the same friend in two groups
 * is recognised by name (case, spacing and accents ignored). Names can collide
 * ("Sam" from work, "Sam" your cousin), so the person can separate any one
 * group's member from the rest, or merge two spellings ("Sam" and "Sammy");
 * those choices are `overrides`, kept by the caller. Nothing is guessed beyond
 * an exact name match.
 *
 * Balances come from shared/standing.js lines (what each group's settle-up
 * plan says you pay or are paid), per currency, never converted.
 */
import { standingLines } from './standing.js';

/** "  Sámmy " → "sammy". */
export const personKey = (name) => String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** "g_x:m_y", how one group's member is referred to. */
export const memberRef = (groupId, memberId) => `${groupId}:${memberId}`;

/**
 * The person a group member belongs to.
 * @param {{ separate?: string[], merge?: Record<string, string> }} overrides
 */
export function keyFor(groupId, member, overrides = {}) {
  const ref = memberRef(groupId, member.id);
  if (overrides.merge?.[ref]) return overrides.merge[ref];
  if (overrides.separate?.includes(ref)) return `only:${ref}`;
  return personKey(member.name);
}

/**
 * Everyone you share a group with, and the net per currency
 * (positive: they owe you; negative: you owe them).
 *
 * @param {{ group: { id: string, name?: string, currency?: string, members: { id: string, name: string, left?: boolean }[] }, me: string|null }[]} loaded
 * @param {object[]} standings from shared/standing.js groupStanding, same groups
 * @param {{ separate?: string[], merge?: Record<string, string> }} [overrides]
 */
export function peopleFrom(loaded, standings, overrides = {}) {
  /** @type {Map<string, { key: string, name: string, members: { groupId: string, groupName: string, memberId: string, currency: string }[], net: Record<string, number>, lines: any[] }>} */
  const people = new Map();
  const ensure = (key, name) => {
    if (!people.has(key)) people.set(key, { key, name, members: [], net: {}, lines: [] });
    const p = people.get(key);
    // "Sam" over "sam": show the spelling someone took care to capitalise.
    if (p.name === p.name.toLowerCase() && name !== name.toLowerCase()) p.name = name;
    return p;
  };
  for (const { group, me } of loaded) {
    if (!me) continue; // without knowing which one you are, nobody here is "someone else"
    for (const m of group.members || []) {
      if (m.id === me || m.left) continue;
      const p = ensure(keyFor(group.id, m, overrides), m.name);
      p.members.push({ groupId: group.id, groupName: group.name || 'Group', memberId: m.id, currency: group.currency || 'USD' });
    }
  }
  for (const line of standingLines(standings)) {
    const g = loaded.find((l) => l.group.id === line.group.id)?.group;
    const m = g?.members.find((x) => x.id === line.member);
    if (!g || !m) continue;
    const p = ensure(keyFor(g.id, m, overrides), m.name);
    const signed = line.dir === 'owed' ? line.cents : -line.cents;
    p.net[line.currency] = (p.net[line.currency] || 0) + signed;
    p.lines.push(line);
  }
  const weight = (p) => Object.values(p.net).reduce((n, c) => n + Math.abs(c), 0);
  return [...people.values()]
    .map((p) => ({ ...p, net: Object.fromEntries(Object.entries(p.net).filter(([, c]) => c !== 0)) }))
    .sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name));
}

/**
 * The group to put a one-to-one expense in: an existing group with exactly
 * you and this person in it, if there is one.
 * @returns {string|null} group id
 */
export function pairGroupFor(person, loaded) {
  for (const { group, me } of loaded) {
    const active = (group.members || []).filter((m) => !m.left);
    if (!me || active.length !== 2 || !active.some((m) => m.id === me)) continue;
    if (person.members.some((x) => x.groupId === group.id)) return group.id;
  }
  return null;
}
