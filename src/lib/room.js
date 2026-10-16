/**
 * Which of a multi-room owner's restaurants this dashboard tab is showing.
 *
 * Pinned per tab: the choice is read once when the tab opens (from the last
 * choice made in any tab) and kept in sessionStorage after that, so picking a
 * room in a second tab can never make the first tab's next save land on the
 * other room. The Worker reads it from a header and only ever picks among
 * rooms the signed-in owner already owns, so a stale or tampered value falls
 * back to the main restaurant rather than reaching anyone else's.
 */
const KEY = "billtap.room";

function read(store) {
  try { return store?.getItem(KEY) || ""; } catch { return ""; }
}
function write(store, id) {
  try {
    if (!store) return;
    if (id) store.setItem(KEY, id);
    else store.removeItem(KEY);
  } catch { /* private mode: the switcher just won't remember */ }
}

// Touching the storage objects themselves can throw when a browser blocks
// site data, and this module loads on every page, guests' included.
let session = null;
let local = null;
try { session = typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { /* storage disabled */ }
try { local = typeof localStorage === "undefined" ? null : localStorage; } catch { /* storage disabled */ }
let pinned = read(session) || read(local);
write(session, pinned);

export function getRoom() {
  return pinned;
}

export function setRoom(id) {
  pinned = id || "";
  write(session, pinned);
  write(local, pinned);
}
