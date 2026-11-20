/**
 * The steps a guest goes through to join a split, as daily counts.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * From the week of 14 September 2026, not one of 50 splits was joined by a
 * guest (docs/METRICS.md). The only per-guest signal was a Google Analytics
 * event, `guest_joined`, sent after a successful join. It says nothing about
 * the steps before the join, it is dropped for anyone with an ad blocker,
 * Global Privacy Control or the /privacy opt-out, and it lives in a different
 * system from the split counts. So nobody could see whether guests arrived and
 * failed, or never arrived at all.
 *
 * These are counted on the server instead (migration 0040, count_funnel_step):
 * one number per step per UTC day. No split id, no name, no participant id, no
 * address is stored, so the count is not personal data and needs no consent.
 *
 * ── Reading it ──────────────────────────────────────────────────────────────
 *
 *   select * from metrics.join_funnel order by day desc;
 *
 * guest_opened > 0 and join_ok = 0 means guests arrive and fail to join.
 * guest_opened = 0 while splits are being made means nobody shared them.
 */

/** Every step that may be counted. Anything else is refused. */
export const FUNNEL_STEPS = /** @type {const} */ ([
  // A guest (not the host) loaded a split.
  'guest_opened',
  // The split could not be loaded: gone, or a connection problem.
  'guest_not_found',
  'guest_load_failed',
  // The name question was shown.
  'join_asked',
  // The guest answered it and the join was sent.
  'join_sent',
  // The server answered with the guest in the split.
  'join_ok',
  // The split was full.
  'join_full',
  // Any other refusal or a dead connection.
  'join_failed',
  // The guest said they paid (markMePaid answered).
  'paid_reported',
]);

/** @param {unknown} step */
export const isFunnelStep = (step) => typeof step === 'string' && /** @type {readonly string[]} */ (FUNNEL_STEPS).includes(step);
