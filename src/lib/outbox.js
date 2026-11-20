/**
 * Changes made with no signal, kept on the phone until they can be sent.
 *
 * A new expense or payment gets a client id (`c_…`) before it is sent. If the
 * send fails because there is no network, the request is kept here, in order,
 * and sent again when the phone is back online. The Worker stores an entry
 * once per client id (worker/routes/fn/groups.js createOnce), so a request
 * that did arrive but whose answer was lost is not doubled by the resend.
 *
 * Only additions are queued. Edits, deletions and confirmations need the
 * entry as the server has it, so they wait for a connection instead.
 */
const KEY = 'billtap-outbox';
/** Kept to a size a phone's storage will always hold. */
const MAX_ITEMS = 200;
export const QUEUEABLE = new Set(['addGroupEntry', 'reportGroupPayment']);

const rand = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const mintClientId = () => `c_${rand()}`;

/** No answer at all (a thrown fetch), as opposed to an answer that said no. */
export function isNetworkError(error) {
  if (error && Number.isInteger(error.status)) return false;
  if (error instanceof TypeError || error?.name === 'TypeError') return true;
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function write(items) {
  try { localStorage.setItem(KEY, JSON.stringify(items.slice(-MAX_ITEMS))); } catch { /* full: the newest is lost, and the caller was told it is queued */ }
}

/** Keeps one request to send later. */
export function enqueue({ name, body }) {
  if (!QUEUEABLE.has(name) || !body?.client_id) throw new Error(`${name} cannot be queued`);
  const items = read();
  if (!items.some((i) => i.body?.client_id === body.client_id)) items.push({ name, body, queued_at: Date.now() });
  write(items);
}

/** What is waiting, optionally for one group. */
export function pending(groupId = null) {
  return read().filter((i) => !groupId || i.body?.group_id === groupId);
}

let running = null;

/**
 * Sends everything waiting, oldest first. Stops at the first network failure
 * (still offline) and keeps the rest. A request the server refuses (a 4xx:
 * the group was deleted, the amount no longer adds up) is dropped and
 * reported, so one bad item never blocks the others forever.
 *
 * @param {(name: string, body: object) => Promise<any>} send
 * @returns {Promise<{ sent: number, failed: { name: string, body: any, message: string }[], left: number }>}
 */
export function flush(send) {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    const failed = [];
    for (const item of read()) {
      try {
        await send(item.name, item.body);
        sent += 1;
      } catch (error) {
        if (isNetworkError(error) || error?.status >= 500 || error?.status === 429 || error?.status === 408) break;
        failed.push({ name: item.name, body: item.body, message: error?.message || 'Refused' });
      }
      write(read().filter((i) => i.body?.client_id !== item.body?.client_id));
    }
    return { sent, failed, left: read().length };
  })().finally(() => { running = null; });
  return running;
}
