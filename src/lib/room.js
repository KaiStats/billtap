/**
 * Which of a multi-room owner's restaurants the dashboard is showing.
 *
 * Kept in this browser only. The Worker reads it from a header and only ever
 * picks among rooms the signed-in owner already owns, so a stale or tampered
 * value falls back to the main restaurant rather than reaching anyone else's.
 */
const KEY = "billtap.room";

export function getRoom() {
  try { return localStorage.getItem(KEY) || ""; } catch { return ""; }
}

export function setRoom(id) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch { /* private mode: the switcher just won't remember */ }
}
