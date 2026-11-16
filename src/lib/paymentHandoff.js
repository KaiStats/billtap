/**
 * Remembers that a diner left for Venmo or Cash App, so the split can ask how
 * it went when they come back.
 *
 * Before this, tapping "Pay $X" opened the payment app and recorded nothing.
 * The diner returned to the same "Pay $X" button: tapping it again reopened
 * the app prefilled with the same amount (a second payment), and there was no
 * way to say "I've sent it", so the host never saw a Venmo or Cash App payer
 * as waiting to be checked.
 *
 * Kept in sessionStorage, not component state: a phone that runs short of
 * memory while Venmo is open discards the browser tab, and the diner comes
 * back to a fresh page. It is per tab and per split, and it is a convenience,
 * so every access is guarded and a failure just means the question is not asked.
 */

const key = (sessionId, participantId) => `billtap-handoff-${sessionId}-${participantId}`;

/** Handoffs older than this are stale: the diner has moved on, so do not ask. */
export const HANDOFF_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * @param {string} sessionId
 * @param {string} participantId
 * @param {{ method: string, amount: number }} handoff
 */
export function rememberHandoff(sessionId, participantId, { method, amount }) {
  if (!sessionId || !participantId) return null;
  const record = { method, amount: Math.round((Number(amount) || 0) * 100) / 100, at: Date.now() };
  try {
    sessionStorage.setItem(key(sessionId, participantId), JSON.stringify(record));
  } catch { /* private mode or storage full: the question just is not asked */ }
  return record;
}

/** The open handoff for this diner on this split, or null. */
export function readHandoff(sessionId, participantId, now = Date.now()) {
  if (!sessionId || !participantId) return null;
  try {
    const raw = sessionStorage.getItem(key(sessionId, participantId));
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!record || typeof record.at !== 'number' || now - record.at > HANDOFF_TTL_MS) {
      sessionStorage.removeItem(key(sessionId, participantId));
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export function clearHandoff(sessionId, participantId) {
  if (!sessionId || !participantId) return;
  try {
    sessionStorage.removeItem(key(sessionId, participantId));
  } catch { /* nothing to clear */ }
}

/** "Venmo", "Cash App": the name a diner recognises, for the question. */
export function methodName(method) {
  if (method === 'venmo') return 'Venmo';
  if (method === 'cashapp') return 'Cash App';
  if (method === 'zelle') return 'Zelle';
  return 'the payment app';
}
