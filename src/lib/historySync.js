/**
 * Keeping bill history in an account: optional, off until the person turns it
 * on, and only ever for the splits on this phone.
 *
 * The phone's own list (splitHistory.js) stays the default and needs nothing.
 * Turning this on sends, for each split on the phone, the proof this phone
 * holds of its part in it (the host key, or the diner's id and key) to
 * saveMySplits, which checks that proof and stores the person's own view of
 * the bill. See worker/routes/fn/history.js.
 */
import { invoke } from '../api/functions.js';
import { getHostKey } from './hostKey.js';
import { getParticipantKey } from './participantKey.js';
import { listSplits } from './splitHistory.js';

export const SYNC_KEY = 'billtap-history-sync';

export function isSyncOn() {
  try { return localStorage.getItem(SYNC_KEY) === '1'; } catch { return false; }
}

export function setSyncOn(on) {
  try {
    if (on) localStorage.setItem(SYNC_KEY, '1');
    else localStorage.removeItem(SYNC_KEY);
  } catch { /* the setting just won't stick on this browser */ }
}

/** What this phone can prove about each split it remembers. */
export function claimsFromDevice(entries = listSplits(), participantId = null) {
  let pid = participantId;
  if (pid === null) {
    try { pid = localStorage.getItem('billtap_participant_id'); } catch { pid = null; }
  }
  return entries.map((e) => {
    const hostKey = getHostKey(e.id);
    if (hostKey) return { session_id: e.id, host_key: hostKey };
    const key = pid ? getParticipantKey(e.id, pid) : null;
    return key ? { session_id: e.id, participant_id: pid, participant_key: key } : null;
  }).filter(Boolean);
}

/** Saves this phone's splits into the signed-in account. Resolves to { saved, skipped }. */
export async function syncHistory() {
  const claims = claimsFromDevice();
  let saved = 0;
  let skipped = 0;
  for (let i = 0; i < claims.length; i += 50) {
    const res = await invoke('saveMySplits', { splits: claims.slice(i, i + 50) });
    saved += res?.data?.saved || 0;
    skipped += res?.data?.skipped || 0;
  }
  return { saved, skipped };
}
