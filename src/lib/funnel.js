/**
 * Counts a step of a guest joining a split (shared/funnel.js), once per page.
 *
 * Fire and forget: never awaited by a caller that matters, never throws, and
 * silent in tests and when offline. The server stores a daily total per step
 * and nothing about who took it.
 */
import { invoke } from '../api/functions.js';
import { isFunnelStep } from '../../shared/funnel.js';

/** Steps already counted on this page load, so a re-render cannot count twice. */
const counted = new Set();

/**
 * @param {string} step one of FUNNEL_STEPS
 * @param {{ sessionId?: string|null, participantId?: string|null }} [ctx]
 *   used only to tell steps on two different splits apart on one page, and
 *   for the rate limiter's per-diner bucket; never sent as data
 */
export function countStep(step, { sessionId = null, participantId = null } = {}) {
  if (!isFunnelStep(step)) return;
  const key = `${sessionId || ''}:${step}`;
  if (counted.has(key)) return;
  counted.add(key);
  try {
    invoke('countFunnelStep', { step, ...(participantId ? { participant_id: participantId } : {}) }).catch(() => {});
  } catch {
    // Counting must never be the thing that breaks a table.
  }
}

/** For tests. */
export function _resetCounted() {
  counted.clear();
}
