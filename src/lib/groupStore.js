/**
 * Which groups this device belongs to, and what it knows about each.
 *
 * Same idea as splitHistory.js: a pointer list on the device, not a copy of
 * the truth. The group itself lives on the server and is re-read on open. What
 * is kept here is what the server cannot know:
 *
 *   edit_key  the secret that lets this device change the group. Minted once by
 *             createGroup, or read off an edit link's #k= fragment. The server
 *             keeps only its hash, so losing it means asking for the link again.
 *   me        which member is "you" on this device, so the screen can say
 *             "you owe Ana $12" instead of listing everybody's position.
 *
 * Unlike a split, nothing here expires: a household group is used for years.
 */

const KEY = 'billtap-groups';
const MAX_ENTRIES = 100;

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((g) => g && typeof g.id === 'string') : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  } catch {
    /* Private mode or a full quota. The group still works from its link. */
  }
}

/** Most recently opened first. */
export function listGroups() {
  return read().sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0));
}

export function getGroupEntry(id) {
  return read().find((g) => g.id === id) || null;
}

/**
 * Records a group, or refreshes what is known about it. An edit key is only
 * ever added, never cleared by a later call that did not carry one.
 *
 * @param {{ id: string, name?: string, kind?: string, edit_key?: string, me?: string|null, members?: number }} entry
 */
export function rememberGroup({ id, name, kind, edit_key, me, members }) {
  if (!id) return;
  const list = read();
  const existing = list.find((g) => g.id === id);
  const patch = {
    id,
    opened_at: Date.now(),
    ...(name !== undefined ? { name } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(edit_key ? { edit_key } : {}),
    ...(me !== undefined ? { me } : {}),
    ...(members !== undefined ? { members } : {}),
  };
  if (existing) {
    Object.assign(existing, patch);
    write(list);
  } else {
    write([patch, ...list]);
  }
}

export function forgetGroup(id) {
  write(read().filter((g) => g.id !== id));
}

export const getEditKey = (id) => getGroupEntry(id)?.edit_key || null;
export const getMe = (id) => getGroupEntry(id)?.me || null;
export const setMe = (id, me) => rememberGroup({ id, me });

/** The read-only link: anyone with it sees balances and pay links, and can change nothing. */
export function viewLink(id, origin = globalThis.location?.origin || 'https://billtap.app') {
  return `${origin}/g/${id}`;
}

/**
 * The edit link. The key travels in the fragment, which browsers never send to
 * a server, so it does not land in access logs or a Referer header.
 */
export function editLink(id, key, origin = globalThis.location?.origin || 'https://billtap.app') {
  return `${viewLink(id, origin)}#k=${encodeURIComponent(key)}`;
}

/** The edit key carried in a URL fragment, or null. */
export function keyFromHash(hash) {
  const m = /(?:^#|&)k=([A-Za-z0-9_-]{20,64})(?:&|$)/.exec(String(hash || ''));
  return m ? m[1] : null;
}
