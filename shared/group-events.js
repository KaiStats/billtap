/**
 * The history of an expense: what changed, who commented, and how to say it.
 *
 * Shared by the Worker (which writes events inside the handlers that change
 * entries) and the screen (which reads them back as a timeline). Pure.
 */
import { categoryLabel, formatCents } from './group-ledger.js';

export const EVENT_KINDS = /** @type {const} */ ([
  'created', 'edited', 'deleted', 'restored',
  'payment_reported', 'payment_confirmed', 'payment_rejected',
  'receipt_added', 'receipt_removed', 'comment',
  // Locked expenses (0043): who locked or unlocked it, in its history.
  'locked', 'unlocked',
]);

export const MAX_COMMENT = 500;
/** Comments on one entry, so a view link cannot fill the table. */
export const MAX_COMMENTS_PER_ENTRY = 200;

/** The fields a person would call "the expense". Status and timestamps are not edits. */
const TRACKED = ['description', 'amount_cents', 'paid', 'owed', 'category', 'occurred_on', 'note', 'orig_currency', 'orig_amount_cents', 'fx_rate'];

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What an edit changed, as { field: [before, after] }. Only changed fields;
 * `split` is compared by mode only because `owed` already carries the result.
 * @returns {Record<string, [any, any]>}
 */
export function entryDiff(before, after) {
  /** @type {Record<string, [any, any]>} */
  const out = {};
  for (const k of TRACKED) {
    if (!same(before?.[k], after?.[k])) out[k] = [before?.[k] ?? null, after?.[k] ?? null];
  }
  if ((before?.split?.mode || null) !== (after?.split?.mode || null)) out.split_mode = [before?.split?.mode || null, after?.split?.mode || null];
  return out;
}

/**
 * A comment as stored: trimmed, control characters removed (newlines kept),
 * at most MAX_COMMENT characters. Empty → null.
 * @param {unknown} text
 */
export function cleanComment(text) {
  // eslint-disable-next-line no-control-regex
  const s = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s ? s.slice(0, MAX_COMMENT) : null;
}

/** The member id a phone says it is, kept only if it is in the group. */
export function cleanActor(actor, memberIds) {
  return typeof actor === 'string' && memberIds.includes(actor) ? actor : null;
}

const SPLIT_WORD = { equal: 'equally', exact: 'by amount', percent: 'by %', shares: 'by shares', itemized: 'by item' };

/**
 * One line for a timeline. Money in the group's currency.
 * @param {{ kind: string, diff?: Record<string, [any, any]>|null, body?: string|null }} ev
 * @param {{ nameOf: (id: string) => string, currency?: string, actorName?: string|null }} ctx
 */
export function describeEvent(ev, { nameOf, currency = 'USD', actorName = null }) {
  const who = actorName || 'Someone';
  const money = (c) => formatCents(Number(c) || 0, { currency });
  switch (ev.kind) {
    case 'created': return `${who} added it`;
    case 'deleted': return `${who} deleted it`;
    case 'restored': return `${who} brought it back`;
    case 'payment_reported': return `${who} said it was sent`;
    case 'payment_confirmed': return 'Marked as arrived';
    case 'payment_rejected': return 'Marked as not received';
    case 'receipt_added': return `${who} attached the receipt`;
    case 'receipt_removed': return `${who} removed the receipt`;
    case 'comment': return ev.body || '';
    case 'locked': return `${who} locked it`;
    case 'unlocked': return `${who} unlocked it`;
    case 'edited': {
      const d = ev.diff || {};
      const parts = [];
      if (d.description) parts.push(`renamed it from “${d.description[0]}”`);
      if (d.amount_cents) parts.push(`changed the amount from ${money(d.amount_cents[0])} to ${money(d.amount_cents[1])}`);
      // A new amount moves every payer's and share's cents with it. Say only
      // what a person changed: different people, or different proportions
      // with the same total.
      const keys = (m) => Object.keys(m || {}).sort().join(',');
      if (d.paid) {
        const names = (m) => Object.keys(m || {}).map(nameOf).join(' & ') || 'nobody';
        if (keys(d.paid[0]) !== keys(d.paid[1])) parts.push(`changed who paid from ${names(d.paid[0])} to ${names(d.paid[1])}`);
        else if (!d.amount_cents) parts.push('changed how much each person paid');
      }
      if (d.split_mode) parts.push(`split it ${SPLIT_WORD[d.split_mode[1]] || 'differently'}`);
      else if (d.owed) {
        if (keys(d.owed[0]) !== keys(d.owed[1])) parts.push('changed who shares it');
        else if (!d.amount_cents) parts.push('changed the shares');
      }
      if (d.category) parts.push(`moved it to ${categoryLabel(d.category[1])}`);
      if (d.occurred_on) parts.push(`changed the date to ${d.occurred_on[1]}`);
      if (d.note) parts.push(d.note[1] ? 'changed the note' : 'removed the note');
      if (d.fx_rate || d.orig_currency || d.orig_amount_cents) parts.push('changed the currency details');
      return parts.length ? `${who} ${parts.join(', ')}` : `${who} edited it`;
    }
    default: return '';
  }
}
