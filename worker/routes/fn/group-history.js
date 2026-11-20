/**
 * The history of each expense, comments on it, and its receipt photo.
 *
 * ── Who may do what ─────────────────────────────────────────────────────────
 *
 *   read history, see the photo   anyone who can read the group (its id)
 *   comment                       anyone who can read the group, like
 *                                 reporting a payment: the people asking
 *                                 "what was this $84?" are usually the ones
 *                                 with the view link
 *   delete a comment              whoever keeps the books (edit key or the
 *                                 signed-in creator)
 *   attach / remove the photo     whoever keeps the books
 *
 * Events are written by recordEvent, called from the handlers in groups.js
 * that change an entry. A failed event write never undoes the change it
 * describes: the money is the record, the history is a view of it. Failures
 * are logged loudly so they are seen.
 *
 * Photos live in the private `group-receipts` bucket at
 * "<group_id>/<entry_id>.<ext>" and are read through five-minute signed URLs.
 */
import { cleanActor, cleanComment, MAX_COMMENTS_PER_ENTRY } from '../../../shared/group-events.js';
import { deleteObject, listObjects, signObjectUrl, uploadObject } from '../../lib/db.js';
import { serviceRole } from '../../lib/data.js';
import { json } from '../../lib/email.js';
import { AppError } from '../../lib/errors.js';
import { b64url } from './shared.js';
import { ENTRY_ID_RE, loadGroup, requireEditor, requireGroupId, requireSupabase, touch } from './groups.js';
import { later, messageFor, notifyMembers } from './group-push.js';

export const RECEIPT_BUCKET = 'group-receipts';
/** Decoded bytes. The app compresses a receipt photo to well under this. */
export const MAX_RECEIPT_BYTES = 1_500_000;
const mintEventId = () => `ev_${b64url(crypto.getRandomValues(new Uint8Array(12)))}`;
const memberIds = (group) => (Array.isArray(group?.members) ? group.members.map((m) => m.id) : []);

/**
 * Writes one event. Never throws: see the header.
 * @param {any} svc
 * @param {{ group: any, entryId: string, kind: string, actor?: unknown, body?: string|null, diff?: object|null }} ev
 */
export async function recordEvent(svc, { group, entryId, kind, actor = null, body = null, diff = null }) {
  try {
    await svc.entity('GroupEntryEvent').create({
      id: mintEventId(),
      group_id: group.id,
      entry_id: entryId,
      kind,
      actor_member_id: cleanActor(actor, memberIds(group)),
      body,
      diff: diff && Object.keys(diff).length ? diff : null,
    });
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', job: 'group-history', step: 'record', kind, group_id: group?.id, message: error?.message }));
  }
}

/**
 * Deletes every receipt photo a group has. Called before the group row is
 * deleted (by the bookkeeper, or by the idle-group sweep). Best effort per
 * object; the nightly sweep (worker/routes/retention.js sweepGroupReceipts)
 * removes anything left behind. Returns how many were deleted.
 */
export async function deleteGroupReceipts(env, groupId) {
  if (!/^g_[A-Za-z0-9_-]+$/.test(String(groupId || ''))) return 0;
  let deleted = 0;
  for (let page = 0; page < 20; page += 1) {
    const objects = await listObjects(env, RECEIPT_BUCKET, { prefix: `${groupId}/`, limit: 100, offset: 0 }).catch(() => []);
    const files = objects.filter((o) => o?.name && o.id !== null);
    if (!files.length) break;
    let progressed = false;
    for (const f of files) {
      try { await deleteObject(env, RECEIPT_BUCKET, `${groupId}/${f.name}`); deleted += 1; progressed = true; } catch { /* the sweep retries */ }
    }
    if (!progressed) break;
  }
  return deleted;
}

/** The image type, from the bytes themselves rather than from what the caller says. */
export function sniffImage(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { ext: 'png', type: 'image/png' };
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

function decodeBase64(text) {
  if (typeof text !== 'string' || !text) return null;
  const clean = text.replace(/^data:[^,]*,/, '');
  // Bounded before decoding: base64 is 4/3 of the bytes.
  if (clean.length > Math.ceil((MAX_RECEIPT_BYTES * 4) / 3) + 8) return 'too_large';
  try {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function loadEntry(svc, group, entryId) {
  if (!ENTRY_ID_RE.test(String(entryId || ''))) throw new AppError('invalid_entry', 'Invalid entry_id', 400);
  const rows = await svc.entity('GroupEntry').filter({ id: entryId, group_id: group.id });
  if (!rows[0]) throw new AppError('entry_not_found', 'That entry was not found.', 404);
  return rows[0];
}

export const GROUP_HISTORY_HANDLERS = {
  /** Everything that happened to one entry, oldest first. Anyone who can read the group. */
  async getGroupEntryHistory({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const entry = await loadEntry(svc, group, body?.entry_id);
    const events = await svc.entity('GroupEntryEvent').filter({ entry_id: entry.id, group_id: group.id }, { limit: 500 });
    events.sort((a, b) => String(a.created_date).localeCompare(String(b.created_date)) || String(a.id).localeCompare(String(b.id)));
    return json({
      events: events.map(({ id, kind, actor_member_id, body: text, diff, created_date }) => ({ id, kind, actor_member_id, body: text, diff, created_date })),
      has_receipt: Boolean(entry.receipt_path),
    });
  },

  /** A comment, from any link to the group. */
  async commentOnGroupEntry({ env, body, waitUntil }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const text = cleanComment(body?.body);
    if (!text) return json({ error: 'Write something first.' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const entry = await loadEntry(svc, group, body?.entry_id);
    const actor = cleanActor(body?.actor, memberIds(group));
    if (!actor) return json({ error: 'Choose which one you are first.' }, 400);
    const existing = await svc.entity('GroupEntryEvent').filter({ entry_id: entry.id, kind: 'comment' }, { select: 'id', limit: MAX_COMMENTS_PER_ENTRY });
    if (existing.length >= MAX_COMMENTS_PER_ENTRY) return json({ error: 'This expense has as many comments as it can hold.' }, 409);
    const row = await svc.entity('GroupEntryEvent').create({
      id: mintEventId(), group_id: group.id, entry_id: entry.id, kind: 'comment', actor_member_id: actor, body: text, diff: null,
    });
    await touch(svc, group.id);
    const people = [...Object.keys(entry.paid || {}), ...Object.keys(entry.owed || {})];
    await later(waitUntil, notifyMembers(env, svc, { group, to: people, except: actor, ...messageFor('comment', { group, entry, actor, comment: text }) }));
    return json({ event: { id: row.id, kind: row.kind, actor_member_id: row.actor_member_id, body: row.body, diff: null, created_date: row.created_date } });
  },

  /** Removes a comment. Whoever keeps the books. */
  async deleteGroupComment({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!/^ev_[A-Za-z0-9_-]{8,32}$/.test(String(body?.event_id || ''))) return json({ error: 'Invalid event_id' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const rows = await svc.entity('GroupEntryEvent').filter({ id: body.event_id, group_id: group.id, kind: 'comment' });
    if (!rows[0]) return json({ error: 'That comment was not found.' }, 404);
    await svc.entity('GroupEntryEvent').remove(body.event_id);
    return json({ ok: true });
  },

  /** Stores the receipt photo for an entry, replacing any earlier one. Whoever keeps the books. */
  async attachGroupReceipt({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const entry = await loadEntry(svc, group, body?.entry_id);
    const bytes = decodeBase64(body?.image);
    if (bytes === 'too_large' || (bytes && bytes.length > MAX_RECEIPT_BYTES)) return json({ error: 'That photo is too large.' }, 413);
    if (!bytes || !bytes.length) return json({ error: 'The photo could not be read.' }, 400);
    const kind = sniffImage(bytes);
    if (!kind) return json({ error: 'Use a JPEG, PNG or WebP photo.' }, 400);
    const key = `${group.id}/${entry.id}.${kind.ext}`;
    await uploadObject(env, RECEIPT_BUCKET, key, bytes, kind.type, { upsert: true });
    if (entry.receipt_path && entry.receipt_path !== key) await deleteObject(env, RECEIPT_BUCKET, entry.receipt_path).catch(() => {});
    await svc.entity('GroupEntry').update(entry.id, { receipt_path: key, updated_date: new Date().toISOString() });
    await recordEvent(svc, { group, entryId: entry.id, kind: 'receipt_added', actor: body?.actor });
    await touch(svc, group.id);
    return json({ ok: true, has_receipt: true });
  },

  /** Deletes the receipt photo. Whoever keeps the books. */
  async removeGroupReceipt({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    await requireEditor(env, request, group, body?.edit_key);
    const entry = await loadEntry(svc, group, body?.entry_id);
    if (!entry.receipt_path) return json({ ok: true, has_receipt: false });
    await deleteObject(env, RECEIPT_BUCKET, entry.receipt_path);
    await svc.entity('GroupEntry').update(entry.id, { receipt_path: null, updated_date: new Date().toISOString() });
    await recordEvent(svc, { group, entryId: entry.id, kind: 'receipt_removed', actor: body?.actor });
    await touch(svc, group.id);
    return json({ ok: true, has_receipt: false });
  },

  /** A five-minute link to the photo. Anyone who can read the group. */
  async getGroupReceiptUrl({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const entry = await loadEntry(svc, group, body?.entry_id);
    if (!entry.receipt_path) return json({ error: 'This expense has no receipt photo.' }, 404);
    // Only ever a key this group owns, whatever is in the row.
    if (!entry.receipt_path.startsWith(`${group.id}/${entry.id}.`)) throw new AppError('receipt_mismatch', 'This expense has no receipt photo.', 404);
    const url = await signObjectUrl(env, RECEIPT_BUCKET, entry.receipt_path, 300);
    return json({ url, expires_in: 300 });
  },
};
