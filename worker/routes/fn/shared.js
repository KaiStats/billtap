/**
 * Plumbing every function module uses: response caching, crypto helpers,
 * the dashboard read limits, and the small validators.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */

/**
 * The audit hook when nobody supplied one.
 *
 * onRequestPost always passes a real one, so in production this is unreachable.
 * It exists because the rule in worker/lib/audit.js — recording an action must
 * never be able to break it — has to hold at this boundary too. A handler
 * called directly, by a test or by a future path, does its work and skips the
 * row rather than throwing on a missing dependency.
 */
/** @type {(entry?: any) => Promise<void>} */
export const NO_AUDIT = async () => {};

/** One page of a dashboard read. */
const DASHBOARD_PAGE = 1000;

/**
 * The ceiling on a dashboard read, across all pages.
 *
 * Chosen to be far past any real restaurant and still bounded. A room seating
 * a hundred people, rated by every table, every night, takes years to reach it
 * — and if one ever does, the response says so rather than the operator quietly
 * receiving part of their list.
 */
export const DASHBOARD_MAX = 20000;

/**
 * Every row for one restaurant, walked in pages, with a hard stop.
 *
 * `filter` with no limit is one unbounded query whose size is the restaurant's
 * whole history. Paging does not make the payload smaller — the client needs
 * all of it, because it averages the ratings and exports the contacts — but it
 * does mean no single query is unbounded, and it gives a place to stop.
 *
 * Falls back to the single read on a backend that cannot express a limit, which
 * is the behaviour that was there before.
 */
/** Every row for one restaurant since `since` (epoch ms), paged. */
export async function recentRows(svc, entity, restaurantId, since) {
  const rows = [];
  for (let offset = 0; offset < DASHBOARD_MAX; offset += DASHBOARD_PAGE) {
    const page = await svc.entity(entity).filter(
      { restaurant_id: restaurantId, created_at: { gte: since } },
      { limit: DASHBOARD_PAGE, offset, order: 'created_date' },
    );
    rows.push(...page);
    if (page.length < DASHBOARD_PAGE) break;
  }
  return rows;
}

export async function readAll(svc, entity, restaurantId) {
  if (!svc.queryOperators) {
    return { rows: await svc.entity(entity).filter({ restaurant_id: restaurantId }), truncated: false };
  }

  const rows = [];
  for (let offset = 0; offset < DASHBOARD_MAX; offset += DASHBOARD_PAGE) {
    const page = await svc.entity(entity).filter(
      { restaurant_id: restaurantId },
      { limit: DASHBOARD_PAGE, offset, order: 'created_date' },
    );
    rows.push(...page);
    if (page.length < DASHBOARD_PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const escHtml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Guest participant ids are minted client-side; keep the shape constrained. */
export const PARTICIPANT_RE = /^p_\d+_[a-z0-9]+$/;

const enc = new TextEncoder();

/**
 * A JSON response the caller can be told to skip re-reading.
 *
 * ── Why the polled reads get this and nothing else does ─────────────────────
 *
 * getSplitStatus and getSessionAsHost are the only endpoints in the product
 * called on a timer. src/hooks/useLiveSplit polls one of them every three
 * seconds on every phone at the table, so a five-person split with the host
 * screen open is six callers at twenty calls a minute — 120 requests a minute,
 * per table, each answered with the entire session: every item, every claim,
 * every participant.
 *
 * Almost none of those responses differ from the one before. The client already
 * knows this — it fingerprints what arrives and discards anything identical —
 * so the bytes were crossing a restaurant's wifi, being parsed, hashed and
 * thrown away, twenty times a minute per diner, for the length of a meal.
 *
 * The hash is taken over the exact bytes that would have been sent, which is
 * what makes this safe rather than merely cheap: an unchanged ETag means a
 * byte-identical body, so there is no state in which a diner is told "nothing
 * changed" about a response that would have differed. In particular it hashes
 * the *scoped* body, so a diner whose own amount moved gets a new tag even when
 * the table's shared view did not.
 *
 * The database read still happens. This saves the response, not the query — the
 * freshness of the answer is unchanged, and that is deliberate. A screen at a
 * table showing a stale total is the one failure this product cannot have.
 */
export async function etagJson(request, payload) {
  const body = JSON.stringify(payload);
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(body));
  const etag = `"${[...new Uint8Array(digest)].slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0')).join('')}"`;

  const headers = { 'Cache-Control': 'no-store', ETag: etag };

  if (request?.headers?.get('If-None-Match') === etag) {
    // No body, by definition — a 304 carrying one is malformed, and the
    // Response constructor refuses it.
    return new Response(null, { status: 304, headers });
  }

  return new Response(body, {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

export function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

/** Constant-time-ish compare, so a bad signature leaks nothing by timing. */
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── Host keys ───────────────────────────────────────────────────────────────
//
// Who is allowed to confirm that money arrived?
//
// Only the person whose Venmo it went to. For a split created by a signed-in
// user that is answerable from Base44's own rules — created_by_id is them. For
// a split created from a table tent it is not: the guest has no account, the
// row has no owner, and Session's update rule (base44/entities/Session.jsonc)
// therefore matches nobody. The host of a table-tent split could not confirm a
// payment at all, and src/pages/ReceiptDetail.jsx decided who was host from a
// `?host=1` query parameter, which is not authorization, it is a suggestion.
//
// So creating a split mints a secret. The creator gets it once and keeps it in
// their browser; the session stores only its SHA-256. Presenting the secret is
// what proves you are the host. It works identically for both kinds of host,
// it survives Base44 having no opinion about guests, and losing it costs you
// the host controls rather than someone else's money.

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
