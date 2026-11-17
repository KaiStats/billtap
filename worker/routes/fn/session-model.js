/**
 * The split itself: host and participant keys, the compare-and-swap write
 * (patchSession), party limits, and the scoped views a host or a diner is shown.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { currentUser } from '../../lib/data.js';
import { AppError } from '../../lib/errors.js';
// The same clamp the scan applies to the model's output, applied again to the
// browser's. See ticketColumns below for why it is shared rather than copied.
import { ticketFrom } from '../scan-receipt.js';
import { b64url, safeEqual, sha256Hex } from './shared.js';

/**
 * What a Venmo, Cash App or Zelle handle may contain: a username with its
 * optional @ or $, an email address, or a phone number. Nothing that is syntax
 * inside a URL — no & ? / # = % : — because the claim screen interpolates it
 * into a payment deep link. See updateSplitSettings.
 */
export const PAYMENT_HANDLE_RE = /^[@$]?[A-Za-z0-9._+\-@ ()]{1,64}$/;

/**
 * A receipt image is only ever one this app stored: an https URL on this
 * project's own public storage. createSession is unauthenticated and used to
 * keep whatever string it was sent, which the host screen then loads as an
 * image — a tracking pixel or an arbitrary third-party fetch from the host's
 * phone. Anything else is dropped rather than refused: the split still works
 * without a picture.
 */
export function ownReceiptUrl(env, value) {
  if (typeof value !== 'string' || !value || value.length > 600) return null;
  let url;
  let base;
  try {
    url = new URL(value);
    base = new URL(String(env?.SUPABASE_URL || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.origin !== base.origin) return null;
  if (!url.pathname.startsWith('/storage/v1/object/public/receipts/')) return null;
  return url.href;
}

// ── Restaurant settings ─────────────────────────────────────────────────────

/**
 * The three printed ticket fields as session columns, or nothing at all.
 *
 * Shares ticketFrom() with worker/routes/scan-receipt.js on purpose. The scan
 * clamps what the model returned; this clamps what the browser sent, and they
 * are the same clamp because two of them would drift — and the direction they
 * would drift in is predictable, since only one of the two is written while
 * somebody is thinking about a hostile caller.
 *
 * Returns an empty object rather than three nulls when nothing was printed, so
 * a create that read no ticket writes no columns and the row keeps the database
 * defaults. See supabase/migrations/0015 for why null is the meaningful value.
 */
export function ticketColumns(raw) {
  const ticket = ticketFrom(raw);
  if (!ticket) return {};
  return {
    ...(ticket.table ? { ticket_table: ticket.table } : {}),
    ...(ticket.server ? { ticket_server: ticket.server } : {}),
    ...(ticket.number ? { ticket_number: ticket.number } : {}),
  };
}

// ── How many people may join one split ──────────────────────────────────────

/**
 * The consumer free tier's party size. The number the homepage has always
 * printed, and until now the only place it existed.
 *
 * Overridable by binding, and that is not a nicety. There is no consumer
 * checkout yet — Pro is granted by hand, see supabase/migrations/0016 — so a
 * free host with eleven friends is stopped by this and cannot pay to get past
 * it. Raising FREE_PARTY_LIMIT is a `wrangler secret put` rather than a deploy,
 * which is what makes that recoverable at the moment somebody is standing at a
 * table rather than after a build.
 */
const FREE_PARTY_LIMIT = 10;

/**
 * The ceiling for everyone else, and the hard stop on the row.
 *
 * Pro is sold as "unlimited party size" and this is not unlimited. Fifty is
 * what joinSession has always enforced, it is far past any real table, and an
 * actually unbounded participants array is a jsonb column somebody can grow
 * without limit on an endpoint that takes no credentials. The copy is the thing
 * that should move here, not the number.
 */
const MAX_PARTY = 50;

/**
 * How many people may join this split.
 *
 * ── Restaurant splits are exempt, and that is the important line ────────────
 *
 * A session attributed to a restaurant is a table in a dining room. That
 * restaurant is paying $149 a month, its party of twelve is exactly the
 * business it bought this for, and metering their guests against a consumer
 * tier would be charging the diner for the restaurant's subscription. It would
 * also break the demo this product is sold with.
 *
 * ── The host's plan, not the joiner's ──────────────────────────────────────
 *
 * joinSession takes no credentials — the joiner is a stranger with a
 * participant id, which is the premise of the product. So the plan that governs
 * is the one belonging to whoever created the split, since they are the person
 * who would be buying Pro. `created_by_id` is null for the account-less host,
 * which resolves to free, which is right: they have not bought anything.
 *
 * A missing profile row is free too. Every account predates this table.
 */
export async function resolvePartyLimit(env, svc, session) {
  const configured = Number(env?.FREE_PARTY_LIMIT);
  const freeLimit = Number.isInteger(configured) && configured > 0 ? configured : FREE_PARTY_LIMIT;

  if (session?.restaurant_id) return { limit: MAX_PARTY, tier: 'restaurant' };

  const hostId = session?.created_by_id;
  if (!hostId) return { limit: freeLimit, tier: 'free' };

  try {
    const rows = await svc.entity('Profile').filter({ id: hostId }, { select: 'id,plan,plan_expires_at' });
    const profile = rows[0];
    if (profile?.plan === 'pro') {
      /**
       * Paid up, by the clock rather than by an event arriving on time.
       *
       * Stripe moves `plan_expires_at` forward on every renewal and stops
       * moving it when somebody cancels, so a lapse needs no webhook to be
       * delivered — see migration 0017. A null expiry is a plan granted by
       * hand, which has no end and is meant not to.
       */
      const expires = Number(profile.plan_expires_at) || null;
      if (!expires || Date.now() < expires) return { limit: MAX_PARTY, tier: 'pro' };
    }
  } catch (error) {
    /**
     * A profile read that fails serves the split rather than capping it.
     *
     * The same direction shared/entitlement.js argues for at length: the cost
     * of being wrong towards service is a party of twelve on a 99-cent tier,
     * and the cost of being wrong the other way is a diner at a table being
     * told they cannot pay for their dinner because of a database hiccup.
     * Those are not the same size of mistake.
     */
    console.error('resolvePartyLimit: profile read failed, serving as pro:', error?.message);
    return { limit: MAX_PARTY, tier: 'unknown' };
  }

  return { limit: freeLimit, tier: 'free' };
}

export function qrSecret(env) {
  const secret = env.QR_SIGNING_SECRET || env.BASE44_MASTER_KEY;
  if (!secret) throw new Error('No QR signing secret configured');
  return secret;
}

/**
 * Change one participant, and notice if the write was lost.
 *
 * Base44's REST layer replaces the whole Session row on a PUT and offers no
 * compare-and-swap, so any read-modify-write here can be trampled: the host
 * confirms Alice while a diner taps "I've sent it" as Bob, both read the same
 * participants array, and whichever saves second reinstates the other's stale
 * row. At a table of six that is not hypothetical — it is two thumbs moving at
 * once, and the casualty is a payment record.
 *
 * Rather than pretend a lock exists, this checks its own work. After writing it
 * reads back; if the change it just made is not there, it was the loser of a
 * race and starts again from the winner's version. The loser always detects,
 * so both changes survive — the retry re-applies onto whatever landed rather
 * than onto the snapshot it started with.
 *
 * ── It did not detect anything ──────────────────────────────────────────────
 *
 * This checked `settled()` against the value `update()` returned, and both
 * backends issue their write with `return=representation` — Supabase PATCH,
 * Base44 PUT — so that value is the row as THIS write left it. A loser's own
 * change is by definition present in its own echo. `settled()` was true every
 * time and the retry loop never ran once.
 *
 * Demonstrated with two handlers that both call this: the host confirms Alice
 * while Bob taps "I've sent it", both reading before either writes. Bob's write
 * lands, the host's stale array lands on top, and Bob is 'unpaid' having been
 * told he succeeded. His audit row says he self-reported; the session says he
 * never did.
 *
 * ── What it does now ────────────────────────────────────────────────────────
 *
 * A real compare-and-swap, where the backend can express one. Read `version`,
 * write `version + 1`, and condition the write on the value that was read.
 * Postgres evaluates the guard and the update as one statement, so of two
 * racing writers exactly one matches; the other updates zero rows, gets null
 * back, and loops to re-apply on top of the winner. Neither change is lost, and
 * the loser finds out on the write itself rather than by guessing from a read.
 *
 * Requires supabase/migrations/0005_sessions_version.sql. If that has not been
 * applied, worker/lib/db.js reports the undefined column, this falls back for
 * the rest of the isolate's life, and the fallback below is what runs.
 *
 * ── The fallback, and what it is worth ──────────────────────────────────────
 *
 * Base44's REST layer has no conditional write, so on that backend this writes
 * unconditionally and then does a GENUINE re-read — a `filter()`, not the
 * write's echo — to see whether the change survived.
 *
 * Be clear about what that buys: it catches the case where the other write
 * lands inside our write-then-read window, and misses the case where it lands
 * after our re-read. It is a narrower window, not a closed one. It is the best
 * available against a backend that only offers last-writer-wins, and it is the
 * reason the Supabase path is the one worth being on.
 *
 * `mutate(session)` returns the patch to write, or null to mean "nothing to do".
 * It may throw an AppError to refuse outright — a claim that collided with
 * someone else's is a 409, not something to retry into.
 * `settled(session)` says whether this call's intent is visible in a fresh read.
 */
/**
 * Set once if the database has no `version` column, i.e. migration 0005 has not
 * been applied to whatever this Worker is pointed at.
 *
 * Module scope so one failed write teaches the whole isolate rather than every
 * request rediscovering it. Deliberately fails open to the weaker scheme: a
 * Worker that refused to write bills because a migration was outstanding would
 * be a worse outage than the race it is guarding against.
 */
let conditionalWritesUnavailable = false;

/** Does this failure mean "no such column", as opposed to a real write error? */
function isUndefinedColumn(error) {
  const body = error?.body;
  if (body && typeof body === 'object' && body.code === '42703') return true;
  return /42703|column .*version.* does not exist/i.test(String(error?.message || ''));
}

/**
 * How many times a write is re-read and re-applied after losing a race.
 *
 * It was 3. A whole table scans the QR inside a few seconds and every phone
 * reads the same version of the row, so the compare-and-swap lets one writer
 * through per round. With five diners at the same instant, two ran out of
 * attempts, and joinSession told them "joined" while their seat and their
 * dishes were never written (worker/functions.test.mjs, "five diners").
 * Ten rounds with jittered backoff covers a busy table; past that the caller is
 * told to try again rather than told a write landed that did not.
 */
export const PATCH_ATTEMPTS = 10;

/** Random wait before a retry, so writers that collided do not collide again in lockstep. */
function contentionBackoff(attempt) {
  const ms = Math.min(250, 15 * (attempt + 1)) * (0.5 + Math.random());
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function patchSession(svc, sessionId, mutate, settled, attempts = PATCH_ATTEMPTS) {
  let latest = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await contentionBackoff(attempt);
    const rows = await svc.entity('Session').filter({ id: sessionId });
    latest = rows[0];
    if (!latest) return null;

    const patch = mutate(latest);
    if (!patch) return latest;

    const canSwap =
      svc.conditionalWrites &&
      !conditionalWritesUnavailable &&
      typeof latest.version === 'number';

    if (canSwap) {
      // Compare-and-swap. null means zero rows matched: somebody else's write
      // moved the version between our read and now, so start over from theirs.
      let written;
      try {
        written = await svc.entity('Session').update(
          sessionId,
          { ...patch, version: latest.version + 1 },
          { ifMatch: { version: latest.version } },
        );
      } catch (error) {
        if (!isUndefinedColumn(error)) throw error;
        // Migration 0005 is outstanding. Say so once — loudly, because the
        // fallback is the behaviour that loses a diner's claim — and carry on
        // through the unconditional path below.
        conditionalWritesUnavailable = true;
        console.error(
          JSON.stringify({
            level: 'error',
            code: 'sessions_version_missing',
            message:
              'sessions.version is absent, so writes cannot be conditional. Apply ' +
              'supabase/migrations/0005_sessions_version.sql. Concurrent claims can be lost until then.',
          }),
        );
        written = undefined;
      }
      if (written) return written;
      if (!conditionalWritesUnavailable) continue;
    }

    await svc.entity('Session').update(sessionId, patch);

    // A genuine read, not the update's return value — see above.
    const after = await svc.entity('Session').filter({ id: sessionId });
    latest = after[0] || latest;
    if (settled(latest)) return latest;

    // Someone else's save landed on top of ours. Loop: the next read sees their
    // version and our change is re-applied over it instead of under it.
  }

  // Out of attempts and the caller's change is still not in the row. Returning
  // `latest` here used to be read as success: the handler answered 200 for a
  // write that never landed. Say so instead; the client can simply try again.
  if (latest && typeof settled === 'function' && !settled(latest)) {
    throw new AppError(
      'split_busy',
      'Lots of people are updating this split right now. Please try again.',
      503,
      { retry: true, detail: { sessionId, attempts } },
    );
  }

  return latest;
}

export function mintHostKey() {
  return b64url(crypto.getRandomValues(new Uint8Array(24)));
}

/**
 * True when this request may act as the host of `session`.
 *
 * Either identity is sufficient and neither is trusted from the body alone:
 * the key is checked against the stored hash, and ownership against Base44's
 * answer for who the caller is.
 */
export async function isHost(env, request, session, providedKey) {
  if (session.host_key_hash && typeof providedKey === 'string' && providedKey) {
    if (safeEqual(await sha256Hex(providedKey), session.host_key_hash)) return true;
  }
  if (!session.created_by_id) return false;
  const user = await currentUser(env, request);
  return Boolean(user && user.id && user.id === session.created_by_id);
}

// ── Participant keys ────────────────────────────────────────────────────────
//
// Who is allowed to act as one diner in a split?
//
// participant_id was the answer, and it could not be. It is minted in the
// browser, and scopeForParticipant lists every participant's id in every poll
// response — it has to, so the table can see who claimed what and who has
// settled. The thing that authorised acting as a diner was therefore published
// to everyone at that diner's table, and to anyone the claim link reached.
//
// Measured against the handlers as they were, any diner could read another's
// exact amount_owed by replaying an id out of the response they had just been
// handed; could call markMePaid as them, so the host saw a diner asserting they
// had sent money when they had not; and could call joinSession as them to
// release their claims — leaving them owing nothing and the table short.
//
// So a diner gets a secret too, exactly as the host does. Same shape as the
// host key deliberately: minted once, only its SHA-256 stored, and a second
// mechanism would be a second thing to get wrong.

/** 18 bytes, base64url. Same generator as the host key, one size down. */
export function mintParticipantKey() {
  return b64url(crypto.getRandomValues(new Uint8Array(18)));
}

/**
 * Whether `providedKey` proves the caller is `participant`.
 *
 * ── Rows minted before this existed ───────────────────────────────────────
 *
 * A participant with no stored hash predates participant keys. Splits live for
 * thirty days, so on the day this ships every split in flight is in that state,
 * and refusing them would strand tables mid-meal — diners unable to claim, mark
 * themselves paid, or see their own share, with no way to obtain a key for a
 * row that has none.
 *
 * Those rows are therefore allowed through, and joinSession mints a key for
 * them the next time the diner's client calls it, which Claim.jsx does on load.
 * The permissive window is bounded by the split's own expiry rather than open
 * ended, and no session created after this deploy is ever in it.
 */
export async function isParticipant(participant, providedKey) {
  if (!participant) return false;
  if (!participant.participant_key_hash) return true;
  if (typeof providedKey !== 'string' || !providedKey) return false;
  return safeEqual(await sha256Hex(providedKey), participant.participant_key_hash);
}

/** True when this row still needs a key minted for it. */
export const needsKey = (participant) => Boolean(participant) && !participant.participant_key_hash;

// ── The functions ───────────────────────────────────────────────────────────

/**
 * A guest's view of a session.
 *
 * Everyone at the table shares one session row, but a diner has no business
 * seeing what anyone else owes, nor the host's payment details. Only the
 * caller's own amount_owed is included; names and paid-or-not stay visible
 * because the table needs to see who has settled up.
 */
export function scopeForParticipant(session, participantId) {
  return {
    id: session.id,
    title: session.title,
    split_mode: session.split_mode,
    total_amount: session.total_amount,
    tax: session.tax,
    tip: session.tip,
    items: session.items,
    status: session.status,
    expires_at: session.expires_at,
    host_payment_info: session.host_payment_info,
    participants: (session.participants || []).map((p) => ({
      participant_id: p.participant_id,
      name: p.name,
      payment_status: p.payment_status,
      ...(p.participant_id === participantId
        ? { amount_owed: p.amount_owed, paid_amount: p.paid_amount, paid_at: p.paid_at }
        : {}),
    })),
    // Needed by the client to decide whether to show the rating prompt at all.
    ...(session.restaurant_id ? { restaurant_id: session.restaurant_id } : {}),
  };
}

/**
 * The host's view: everything about the split except the things that grant
 * control of it.
 *
 * host_key_hash never leaves the Worker. It is only a SHA-256 and so not
 * directly usable, but a hash handed to every client is a hash somebody will
 * eventually run a wordlist against, and there is no reason for it to travel.
 *
 * The same now applies per diner. participant_key_hash sits inside the
 * participants array, so the outer destructure walks straight past it and every
 * host response would have carried one hash per person at the table. The
 * argument against shipping the host's hash is not weaker for being made about
 * six smaller ones.
 */
export function publicSession(session) {
  const { host_key_hash, ...rest } = session || {};
  if (!Array.isArray(rest.participants)) return rest;
  return {
    ...rest,
    participants: rest.participants.map((participant) => {
      const { participant_key_hash, ...safe } = participant || {};
      return safe;
    }),
  };
}
