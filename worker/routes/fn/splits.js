/**
 * Split functions: create, join, claim, pay, confirm, and the polled reads.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { validateReceiptParse as computeParse } from '../../../shared/receipt-math.js';
import { PAYMENT_METHODS, normalizeHandle } from '../../../shared/payment-apps.js';
import { ACTIONS } from '../../lib/audit.js';
import { backendName, currentUser, serviceRole } from '../../lib/data.js';
// Straight from db.js rather than through the backend switch: storage is
// Supabase's and there is no Base44 equivalent to route to. createReceiptUpload
// checks the backend itself before calling this.
import { createSignedUpload } from '../../lib/db.js';
import { json } from '../../lib/email.js';
import { AppError } from '../../lib/errors.js';
import { firstInWindow } from '../../lib/rate-limit.js';
import { PAYMENT_HANDLE_RE, isHost, isParticipant, mintHostKey, mintParticipantKey, needsKey, ownReceiptUrl, patchSession, publicSession, qrSecret, resolvePartyLimit, scopeForParticipant, ticketColumns } from './session-model.js';
import { NO_AUDIT, PARTICIPANT_RE, clean, etagJson, hmac, safeEqual, sha256Hex } from './shared.js';

export const SPLIT_HANDLERS = {
  /**
   * A diner's own view of the split, cheap enough to ask for repeatedly.
   *
   * The three screens used to watch base44.entities.Session.subscribe() for
   * changes. That was never going to work for the people this product is for.
   * The socket connects anonymously — its own URL reads app_id=null&token=null —
   * and Session's read rule matches created_by_id or a participant id that is a
   * Base44 user. A guest is neither, so nothing was ever delivered to them: the
   * table sat watching a screen that could not change, which is precisely the
   * moment the product is sold on.
   *
   * Worse if it had worked. Claim.jsx wrote event.data straight into state, and
   * event.data is the raw row — every diner's amount_owed and, since the last
   * change, host_key_hash with it. This returns the same scoped view
   * joinSession does: names, who has settled, your own share, nothing else.
   */
  async getSplitStatus({ env, request, body }) {
    const { session_id, participant_id, participant_key } = body;
    if (!session_id || typeof session_id !== 'string') {
      return json({ error: 'session_id is required' }, 400);
    }
    if (participant_id !== undefined && participant_id !== null
        && !PARTICIPANT_RE.test(String(participant_id))) {
      return json({ error: 'Invalid participant_id' }, 400);
    }

    const sessions = await serviceRole(env).entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);

    /**
     * Which diner this caller is allowed to be shown as themselves.
     *
     * It used to be whichever one they named. Since the previous response hands
     * out every participant's id, that meant asking twice — once as yourself to
     * learn the ids, once as somebody else — returned their amount_owed,
     * paid_amount and paid_at. The scoping below is the only thing keeping one
     * diner's share from the rest of the table, so the id alone cannot be what
     * unlocks it.
     *
     * A caller who names a diner without holding their key is not refused; they
     * are simply nobody, and get the same view a bystander with the link gets.
     * Refusing outright would turn a stale key into a broken screen for a diner
     * who has done nothing wrong, and there is nothing here worth refusing over
     * — everything withheld is withheld either way.
     */
    const rows = session.participants || [];
    const claimed = participant_id ? rows.find((p) => p.participant_id === participant_id) : null;
    const asSelf = (await isParticipant(claimed, participant_key)) ? participant_id : null;

    return etagJson(request, { session: scopeForParticipant(session, asSelf || null) });
  },

  /**
   * A ticket to upload one receipt photograph.
   *
   * ── The hole this closes ──────────────────────────────────────────────────
   *
   * Migration 0004 grants anon insert on the receipts bucket, because the
   * person photographing the bill is a guest with no account and there is no
   * credential to demand. src/lib/uploadReceipt.js therefore posts straight
   * from the browser to Supabase Storage — which means the upload never reaches
   * this Worker, and the rate limiter has never seen one. 0004's header argues
   * the bucket's size limit stops it being "free unbounded storage"; that
   * bounds each object at 10 MB and says nothing at all about how many, and
   * nothing else bounded that either.
   *
   * Minting a signed upload URL puts the decision back here without moving the
   * bytes: this call is metered like every other, and the browser still uploads
   * directly to storage, so a 10 MB photo does not round-trip through an
   * isolate on a restaurant's wifi.
   *
   * ── Why the key is minted here ────────────────────────────────────────────
   *
   * The client used to choose it. The bucket is public and the key is the only
   * thing standing between one table's bill and anyone who fancies looking, so
   * who generates it is not a detail — a caller that picks its own key can pick
   * a guessable one, or one that collides with a key it wants to learn about.
   * The uuid is generated on this side and the caller only says what kind of
   * image it is.
   *
   * Still anonymous, and it must stay that way: requiring a session here would
   * mean photographing a receipt needs an account, which is the product gone.
   */
  async createReceiptUpload({ env, body }) {
    if (backendName(env) !== 'supabase') {
      // The bucket is Supabase's. On the Base44 backend there is nothing to
      // sign, and the client falls back to its direct upload.
      return json({ error: 'Signed uploads are not available.', code: 'not_configured' }, 503);
    }

    // Matches ALLOWED_TYPES in worker/routes/scan-receipt.js, plus jpg for the
    // extension form. The extension decides how the object is served back, so
    // it is an allow-list rather than whatever the caller sent.
    const ALLOWED = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']);
    const raw = typeof body?.extension === 'string' ? body.extension.toLowerCase() : '';
    const extension = ALLOWED.has(raw) ? raw : 'jpg';

    const key = `${crypto.randomUUID()}.${extension}`;

    try {
      const { path, token } = await createSignedUpload(env, 'receipts', key);
      return json({ path, token, bucket: 'receipts' });
    } catch (error) {
      // Not fatal to the caller: uploadReceipt falls back to the direct write
      // that has always worked, so a signing outage costs metering rather than
      // the ability to photograph a bill.
      console.error('createReceiptUpload: signing failed', error?.message);
      return json({ error: 'Could not prepare the upload.', code: 'sign_failed' }, 503);
    }
  },

  /**
   * Advisory arithmetic check on a parsed receipt. No stored data involved.
   *
   * The scan no longer waits on this — the browser runs the same function from
   * shared/receipt-math.js, because a network round trip to add up a column of
   * numbers the phone is already holding is time spent in front of someone
   * staring at a spinner. Kept for any caller that wants the check server-side,
   * and sharing the implementation is what stops the two answers drifting.
   */
  async validateReceiptParse({ body }) {
    const result = computeParse(body);
    if (result.error) return json(result, 400);
    return json(result);
  },

  /**
   * Mints the signed QR token for a session. Host only.
   *
   * Either proof works. It used to accept only a signed-in owner, which meant
   * the host of a table-tent split — the flow the product is sold on — could
   * not produce the QR code their table needs to scan. They had made a split
   * nobody could join.
   */
  async generateQRSignature({ env, request, body, audit = NO_AUDIT }) {
    const { session_id, host_key } = body;
    if (!session_id || typeof session_id !== 'string') {
      return json({ error: 'session_id is required' }, 400);
    }

    if (host_key) {
      const rows = await serviceRole(env).entity('Session').filter({ id: session_id });
      if (!rows[0]) return json({ error: 'Session not found' }, 404);
      if (!(await isHost(env, request, rows[0], host_key))) {
        await audit({
          action: ACTIONS.HOST_KEY_REJECTED,
          sessionId: session_id,
          restaurantId: rows[0].restaurant_id,
          actorHostKey: host_key,
          outcome: 'denied',
          detail: { reason: 'qr_signature' },
        });
        throw new AppError('not_host', 'Not the host of this split.', 403);
      }
    } else {
      const user = await currentUser(env, request);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      // Ownership against the stored row, not the database's view of the caller.
      // This read used to go through asCaller. sessions has RLS on and no
      // policies, so a caller-scoped select returns zero rows for everybody and
      // every signed-in host got "Session not found" for their own split.
      const mine = await serviceRole(env).entity('Session').filter({ id: session_id });
      if (!mine.length) return json({ error: 'Session not found' }, 404);
      // Same 404 as a missing split: whether a session id exists is not
      // something a stranger needs confirmed.
      if (mine[0].created_by_id !== user.id) return json({ error: 'Session not found' }, 404);
    }

    const expiry = Date.now() + 30 * 60 * 1000;
    const sig = await hmac(qrSecret(env), `${session_id}.${expiry}`);

    // A QR token is what lets a stranger at a table open this bill. Issuing one
    // is a grant of access, so it is recorded as one — otherwise "how did they
    // get into our split" has no answer at all.
    await audit({
      action: ACTIONS.HOST_KEY_ISSUED,
      sessionId: session_id,
      actorHostKey: host_key,
      detail: { reason: 'qr_token' },
    });

    return json({ qr_token: `${session_id}.${expiry}.${sig}`, expires_at: expiry });
  },

  /**
   * The host's own settings for a split: where to send the money, whether
   * claiming has opened, and the amounts in a custom split.
   *
   * All three were raw Session.update calls from src/pages/SessionHost.jsx, so
   * all three were governed by Base44's update rule — created_by_id must equal
   * the caller. A table-tent split has no created_by_id, so for a guest host
   * every one of them failed silently. The most damaging was the payment
   * details: without them the claim screen has no Venmo handle to send anyone
   * to, so nobody at that table could pay at all.
   */
  async updateSplitSettings({ env, request, body, audit = NO_AUDIT }) {
    const { session_id, host_key, host_payment_info, status, custom_amounts } = body;
    if (!session_id || typeof session_id !== 'string') {
      return json({ error: 'session_id is required' }, 400);
    }

    const svc = serviceRole(env);
    const sessions = await svc.entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);
    if (!(await isHost(env, request, session, host_key))) {
      await audit({
        action: ACTIONS.HOST_KEY_REJECTED,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorHostKey: host_key,
        outcome: 'denied',
        detail: { reason: 'update_settings' },
      });
      throw new AppError('not_host', 'Only the host can change this split.', 403);
    }

    const patch = {};

    if (host_payment_info !== undefined) {
      const method = host_payment_info?.method;
      const handle = clean(host_payment_info?.handle, 64);
      if (!PAYMENT_METHODS.includes(method)) {
        return json({ error: 'Pick Venmo, Cash App, Zelle or PayPal' }, 400);
      }
      if (!handle) return json({ error: 'A payment handle is required' }, 400);
      // Every diner's phone builds a venmo:// or cash.app link out of this
      // string. Left open, a host could store `name&amount=500` and have the
      // link carry a second amount, or a `/` and `?` that move the web
      // fallback somewhere else. Usernames, emails and phone numbers need none
      // of the characters that mean something inside a URL.
      if (!PAYMENT_HANDLE_RE.test(handle)) {
        return json({ error: 'That payment handle has characters we cannot use. Use the username, email or phone number only.' }, 400);
      }
      // And the shape the chosen app can actually be pointed at: a Venmo
      // username, a Cash App $cashtag, a Zelle email or phone. Accepting any of
      // them for any app meant a phone number saved as a Venmo handle, and a
      // whole table handed a link that opened Venmo on nobody.
      // See shared/payment-apps.js.
      const normalized = normalizeHandle(method, handle);
      if ('error' in normalized) return json({ error: normalized.error }, 400);
      patch.host_payment_info = { method, handle: normalized.handle };
    }

    // The host opening claiming, and nothing else. 'completed' belongs to
    // confirmPayment, which is the only place the last 'paid' can be written.
    if (status !== undefined) {
      if (status !== 'claiming') return json({ error: 'status can only be set to claiming' }, 400);
      if (session.status !== 'completed') patch.status = 'claiming';
    }

    /**
     * Recomputes the participant rows for a set of custom amounts.
     *
     * Takes the session to work from, so it can run twice: once here against
     * the row this request read, to produce the friendly 400/409 a host can act
     * on, and again inside patchSession against whatever version the write
     * actually lands on.
     *
     * Refusals are thrown, not returned, because the second call happens inside
     * a mutate callback that can only hand back a patch. onRequestPost renders
     * them as the same statuses and sentences either way.
     */
    const applyCustomAmounts = (from) => {
      const rows = from.participants || [];
      const total = Number(from.total_amount) || 0;

      // Say what is actually wrong. A host who retypes the amounts so they add
      // up to the bill, not realising one diner is already settled, would
      // otherwise be told their $30 of amounts comes to $45 — a number that
      // appears nowhere on their screen and that they cannot act on.
      const frozen = rows.filter((p) => {
        if (p.payment_status !== 'paid') return false;
        const asked = Number(custom_amounts[p.participant_id]);
        return Number.isFinite(asked) && Math.abs(asked - (Number(p.amount_owed) || 0)) > 0.005;
      });
      if (frozen.length) {
        const names = frozen.map((p) => p.name || 'Someone').join(', ');
        throw new AppError(
          'already_paid',
          `${names} already paid, so that amount cannot change. Undo the confirmation first if it was wrong.`,
          409,
        );
      }

      const next = rows.map((p) => {
        // A settled diner's amount is frozen here for the same reason it is in
        // joinSession: they have already handed over a number, and quietly
        // restating it would leave them marked paid against a figure they never
        // sent.
        if (p.payment_status === 'paid') return p;
        const raw = custom_amounts[p.participant_id];
        if (raw === undefined) return p;
        const amount = Number(raw);
        if (!Number.isFinite(amount) || amount < 0) return p;
        return { ...p, amount_owed: Math.round(amount * 100) / 100 };
      });

      // The table must still be paying the bill. Rejecting rather than silently
      // storing a set of amounts that do not add up is the difference between
      // a host noticing now and a host noticing when they are short.
      const sum = next.reduce((s, p) => s + (Number(p.amount_owed) || 0), 0);
      if (Math.abs(sum - total) > 0.05) {
        throw new AppError(
          'amounts_do_not_add_up',
          `Those amounts add up to $${sum.toFixed(2)}, but the bill is $${total.toFixed(2)}.`,
          400,
        );
      }

      return next;
    };

    if (custom_amounts !== undefined) {
      if (!custom_amounts || typeof custom_amounts !== 'object') {
        return json({ error: 'custom_amounts must be an object' }, 400);
      }
      // Validated now so an unacceptable request is refused before anything is
      // written; recomputed again below against the row being written onto.
      applyCustomAmounts(session);
      patch.split_mode = 'custom';
    }

    if (!Object.keys(patch).length && custom_amounts === undefined) {
      return json({ error: 'Nothing to change' }, 400);
    }

    /**
     * Through patchSession, because this writes `participants` — the same whole
     * array every other handler rewrites.
     *
     * A host setting custom amounts while a diner joins is not a rare shape: it
     * is what a host does the moment they see the split is uneven, which is
     * while people are still arriving. Written unconditionally, whichever
     * landed second erased the other — either the new arrival vanished, or the
     * host's amounts silently reverted with the screen still showing them.
     */
    const updated = await patchSession(
      svc,
      session_id,
      (fresh) => ({
        ...patch,
        ...(custom_amounts !== undefined ? { participants: applyCustomAmounts(fresh) } : {}),
        // Re-evaluated against the fresh row: confirmPayment may have completed
        // the split while this was in flight, and reopening it then would undo
        // a completion the host did not ask to undo.
        ...(patch.status === 'claiming' && fresh.status === 'completed' ? { status: fresh.status } : {}),
      }),
      (fresh) => {
        if (patch.host_payment_info) {
          const stored = fresh.host_payment_info || {};
          if (stored.handle !== patch.host_payment_info.handle) return false;
        }
        if (custom_amounts === undefined) return true;
        // Every amount we asked for is the amount now stored.
        return (fresh.participants || []).every((p) => {
          const asked = Number(custom_amounts[p.participant_id]);
          if (!Number.isFinite(asked) || p.payment_status === 'paid') return true;
          return Math.abs((Number(p.amount_owed) || 0) - Math.round(asked * 100) / 100) < 0.005;
        });
      },
    );

    if (!updated) return json({ error: 'Session not found' }, 404);

    // "Someone changed my split after we agreed it" is a dispute between two
    // people at one table, and this row is the only witness to it. The previous
    // mode is kept alongside the new one, because what changed matters more
    // than what it is now.
    await audit({
      action: ACTIONS.SPLIT_SETTINGS_CHANGED,
      sessionId: session_id,
      restaurantId: session.restaurant_id,
      actorHostKey: host_key,
      detail: {
        split_mode: updated.split_mode,
        previous_split_mode: session.split_mode,
        status: updated.status,
        previous_status: session.status,
        participant_count: (updated.participants || []).length,
      },
    });

    return json({ session: publicSession(updated) });
  },

  /** Checks a scanned token and hands back the session id it points at. */
  async verifyQRToken({ env, body }) {
    const { qr_token } = body;
    if (!qr_token || typeof qr_token !== 'string') {
      return json({ valid: false, error: 'qr_token is required' }, 400);
    }

    const parts = qr_token.split('.');
    if (parts.length !== 3) return json({ valid: false, error: 'Malformed QR code' }, 400);

    const [sessionId, expiryRaw, sig] = parts;
    const expiry = Number(expiryRaw);
    if (!Number.isFinite(expiry)) return json({ valid: false, error: 'Malformed QR code' }, 400);
    if (Date.now() > expiry) return json({ valid: false, error: 'This QR code has expired' }, 400);

    const expected = await hmac(qrSecret(env), `${sessionId}.${expiry}`);
    if (!safeEqual(expected, sig)) return json({ valid: false, error: 'Invalid QR code' }, 400);

    return json({ valid: true, session_id: sessionId });
  },

  /**
   * Creates a split. The one function a guest reaches with no account at all.
   *
   * Auth is conditional: a restaurant_slug means a diner scanned a table tent,
   * and requiring a login there would defeat the entire product.
   */
  async createSession({ env, request, body, audit = NO_AUDIT }) {
    const { title, image_url, items, tax, tip, split_mode, total_amount: customTotal, restaurant_slug, ticket, kind: rawKind } = body;
    // A string or nothing: an object would reach filter() as an operator and
    // attach this split to whichever restaurant matched first.
    if (restaurant_slug != null && typeof restaurant_slug !== 'string') {
      return json({ error: 'Invalid restaurant' }, 400);
    }
    const user = await currentUser(env, request);

    /**
     * Splitting a bill, or only leaving a rating.
     *
     * A closed choice and never free text, so the body cannot write a kind
     * that the column's check constraint would reject or that no later query
     * knows to look for. Anything unrecognised is a split, which is what every
     * caller before this meant.
     *
     * The rating-only session exists because the paid product — the alert and
     * the review handoff — used to be reachable only by completing a split.
     * See migration 0024 for why the row is created at all rather than the
     * rating being recorded loose: submitGuestRating takes restaurant_id from
     * the stored session and never from its caller, and that is what stops the
     * endpoint being pointed at any restaurant by anyone.
     */
    const kind = rawKind === 'rating_only' ? 'rating_only' : 'split';

    // No sign-in gate. An account-less host is the product's premise — "split a
    // bill, no account" — and this function already mints a host_key and stores
    // created_by_id: null, while the whole host-key path (generateQRSignature,
    // getSessionAsHost, confirmPayment, updateSplitSettings) authorises those
    // splits without an account. Requiring a user OR a restaurant_slug here was
    // the single place that broke it: a guest who tapped "Split a bill" got a
    // 401 and could never reach the QR the table was meant to scan. Abuse is
    // bounded by the per-address rate limit on /api/fn/createSession.
    if (!title || typeof title !== 'string' || !title.trim()) {
      return json({ error: 'title is required' }, 400);
    }

    const mode = ['itemized', 'even', 'custom'].includes(split_mode) ? split_mode : 'itemized';
    const taxVal = Number(tax) || 0;
    const tipVal = Number(tip) || 0;
    if (taxVal < 0 || tipVal < 0) return json({ error: 'tax and tip cannot be negative' }, 400);
    if (taxVal > 10000 || tipVal > 10000) return json({ error: 'tax or tip value is unreasonably large' }, 400);

    /**
     * The line items, normalised to the five fields the app actually uses.
     *
     * They were stored exactly as the client sent them: any length, any shape,
     * any extra fields, any string size. This row is then handed back to every
     * diner at the table on every poll, so an oversized items array is not just
     * a large write — it is a large read repeated for the length of a meal.
     *
     * 200 is well past a real receipt. The longest genuine one seen here is a
     * few dozen lines; the review screen makes a diner tap through each of them
     * before the split is created, so nobody is arriving here with hundreds by
     * accident.
     *
     * Field-by-field rather than a spread, so an unknown key from a crafted
     * client cannot be persisted and served back to the table. `id` is kept as
     * given because joinSession matches claims on it, and `claimed_by` because
     * a split can be created with items already assigned — but both are
     * constrained to the shapes the rest of the code assumes.
     */
    const rawList = Array.isArray(items) ? items : [];
    if (rawList.length > 200) {
      return json({ error: 'That receipt has too many line items.' }, 400);
    }
    const list = rawList
      .filter((item) => item && typeof item === 'object')
      .map((item, index) => ({
        id: typeof item.id === 'string' && item.id ? item.id.slice(0, 64) : `item-${index}`,
        name: clean(item.name, 120),
        price: Number.isFinite(Number(item.price)) ? Number(item.price) : 0,
        quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
        claimed_by: Array.isArray(item.claimed_by)
          ? item.claimed_by.filter((pid) => typeof pid === 'string' && PARTICIPANT_RE.test(pid)).slice(0, 50)
          : [],
      }));

    const subtotal = list.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 1), 0);
    const total = mode === 'itemized'
      ? subtotal + taxVal + tipVal
      : (Number(customTotal) || subtotal + taxVal + tipVal);

    if (total > 10000) return json({ error: 'Bill total cannot exceed $10,000' }, 400);

    const svc = serviceRole(env);

    // Derived server-side, never accepted from the client — otherwise anyone
    // could attribute ratings, and the guest emails attached to them, to a
    // restaurant they have never been to.
    let restaurantId = null;
    try {
      if (restaurant_slug) {
        const bySlug = await svc.entity('Restaurant').filter({ slug: restaurant_slug });
        if (bySlug.length) restaurantId = bySlug[0].id;
      } else if (user) {
        // Never a demo row, however this read happens to be ordered.
        //
        // The branch above is a guest arriving from a table tent and is left
        // alone — a split started from a demo QR *should* belong to the demo,
        // which is the whole point of it. This branch is different: it is an
        // operator starting a split from his own phone with no slug, and the
        // filter carries no `order`, so PostgREST is free to hand back a demo
        // he created that afternoon. His own meal would then be filed against
        // a prospect's page and deleted with it tonight.
        const owned = await svc.entity('Restaurant').filter({ owner_id: user.id });
        const real = owned.filter((r) => !r.demo);
        if (real.length) restaurantId = real[0].id;
      }
    } catch (e) {
      console.error('createSession: restaurant lookup failed', e?.message);
    }

    /**
     * Guest sessions one restaurant may open in an hour, per kind.
     *
     * Named rather than left inline so the numbers are findable. This is the
     * only capacity ceiling in the product, and a venue busy enough to reach it
     * legitimately is a venue whose guests are being turned away — which is why
     * reaching it is logged.
     *
     * ── Why the two kinds are counted separately ──────────────────────────
     *
     * They were one number over one pool, which would have broken the
     * pay-first room before it had a chance to work. A rating-only row is
     * opened by a guest who scanned a sticker (migration 0026): at a
     * counter-service place that is every guest, not the fraction of tables
     * that split a check, and a lunch rush is measured in hundreds an hour.
     * One shared cap of 100 would stop a busy coffee shop collecting reviews
     * part-way through every lunch — and refuse them with "too many splits in
     * progress", to a guest who had not split anything, at a restaurant that
     * never presents a check.
     *
     * Worse, it coupled the two: a rush of ratings would lock out the split
     * flow at a restaurant running both, and a lock-out on the split flow is a
     * table that cannot pay.
     *
     * A rating row is also much cheaper than a split — no items, no
     * participants, no polling for the length of a meal, one guest_ratings row
     * at the end — so the ceiling that fits a split is the wrong ceiling for
     * it. 600 an hour is ten a minute sustained, past what any single room
     * produces and still a wall in front of a script. The per-address limiter
     * in worker/lib/rate-limit.js is the first wall regardless; this is the
     * per-restaurant one behind it.
     */
    const GUEST_SESSIONS_PER_HOUR = { split: 100, rating_only: 600 };

    /**
     * Guests are rate-limited per restaurant rather than per account. Skipping
     * it would leave an unauthenticated endpoint minting rows without bound.
     *
     * ── This read had no bound of its own ─────────────────────────────────
     *
     * It asked for every session the restaurant had ever had — `select=*`, no
     * limit, no time predicate — and then counted the last hour in JavaScript.
     * On the guest critical path, on an endpoint that takes no credentials, on
     * a table whose rows carry the whole items and participants arrays.
     *
     * A restaurant doing forty splits a night crosses ten thousand rows inside
     * a year, and every one of them was pulled across the wire and parsed into
     * a 128 MB isolate to answer a question about the previous sixty minutes.
     * The index for exactly this query — sessions (restaurant_id, created_date
     * desc) — has been in 0001 the whole time and nothing was using it.
     *
     * The count is what matters, so ask for the count: the hour as a predicate,
     * two columns instead of forty, and one more row than the threshold so a
     * busy restaurant reads 101 rows rather than its entire history.
     *
     * The JavaScript window filter stays. It is not redundant — base44.js
     * cannot express an operator and answers `queryOperators: false`, so on
     * that backend this still reads everything and the filter below is what
     * makes the answer correct. It costs one pass over at most 101 rows when
     * the database has already done the narrowing.
     */
    if (!user && restaurantId) {
      try {
        const since = Date.now() - 60 * 60 * 1000;
        const cap = GUEST_SESSIONS_PER_HOUR[kind];
        const recent = svc.queryOperators
          ? await svc.entity('Session').filter(
              { restaurant_id: restaurantId, kind, created_date: { gte: new Date(since).toISOString() } },
              { select: 'id,created_date,kind', limit: cap + 1 },
            )
          : await svc.entity('Session').filter({ restaurant_id: restaurantId });
        const inWindow = recent.filter((s) => {
          // A row written before migration 0024 carries no kind and meant
          // 'split'. Reading it as anything else would count a year of old
          // bills against a counter's rating ceiling.
          if ((s.kind || 'split') !== kind) return false;
          const t = new Date(s.created_date).getTime();
          return !Number.isNaN(t) && t >= since;
        });
        if (inWindow.length >= cap) {
          /**
           * Logged, because this is the one refusal in the product a restaurant
           * can reach by being busy.
           *
           * It returned a 429 and recorded nothing anywhere. Abuse and success
           * look identical from outside — a hundred splits in an hour is either
           * somebody scripting the endpoint or a full room on a Saturday — and
           * the difference matters enormously to the restaurant, who in the
           * second case watches diners fail to start splits with no indication
           * that a ceiling exists at all. This line is what makes it visible in
           * the logs before it is visible as a support email.
           */
          console.warn(JSON.stringify({
            guest_session_cap: true,
            restaurant_id: restaurantId,
            kind,
            in_window: inWindow.length,
            cap,
          }));
          /**
           * Two sentences, because one of them was a lie in the other room.
           *
           * "Too many splits in progress" is accurate at a table waiting on a
           * check and nonsense to somebody holding a coffee who tapped a star
           * — they split nothing, and the restaurant they are standing in has
           * never presented a bill in its life. A refusal a guest cannot make
           * sense of is a guest who decides the code is broken and tells their
           * friends so.
           */
          return json({
            error: kind === 'rating_only'
              ? 'We have taken a lot of ratings here in the last hour. Try again shortly.'
              : 'This restaurant has too many splits in progress. Try again shortly.',
          }, 429);
        }
      } catch (e) {
        // A failed count must not block a paying restaurant's diners.
        console.error('createSession: guest rate-limit check failed', e?.message);
      }
    }

    // Always the service role, with the owner stamped explicitly below.
    // This was `user ? asCaller(env, request) : svc`, which was right against
    // Base44 (it stamped created_by_id from the caller's token) and wrong
    // against Supabase: sessions is RLS-on with no policies, so the insert ran
    // as `authenticated` against a default-deny table and returned 42501.
    // A guest could create a split and a signed-in operator could not.
    const writer = svc;

    // Minted here and returned exactly once. Only the hash is stored, so a leak
    // of the Session row does not hand anyone the host controls.
    const hostKey = mintHostKey();

    const session = await writer.entity('Session').create({
      title: title.trim().slice(0, 100),
      image_url: ownReceiptUrl(env, image_url),
      split_mode: mode,
      kind,
      total_amount: Math.round(total * 100) / 100,
      tax: Math.round(taxVal * 100) / 100,
      tip: Math.round(tipVal * 100) / 100,
      items: list,
      participants: [],
      status: 'waiting',
      expires_at: Date.now() + 30 * 24 * 60 * 60 * 1000,
      host_key_hash: await sha256Hex(hostKey),
      // Nothing else fills this in any more. It is what puts the split in the
      // operator dashboard and what isHost() falls back to without a host key.
      // From the verified user, never from the request body.
      created_by_id: user?.id || null,
      ...(restaurantId ? { restaurant_id: restaurantId } : {}),
      /**
       * What the POS printed on the ticket, when the scan could read it.
       *
       * Re-validated here rather than trusted from the body. The client got
       * these from /api/scan-receipt, which already clamps them — but this
       * endpoint is unauthenticated by design and the body is whatever anyone
       * chose to send, so the scan having been careful is not a reason for
       * this to be careless. `ticketDetails` is the same function both sides
       * use, so the two cannot drift into disagreeing about what a table
       * number may contain.
       *
       * Only written when something was actually printed. Columns left null
       * are what the alert falls back on, and a row of empty strings would
       * make "we could not read a table number" indistinguishable from "the
       * table number is blank".
       */
      ...ticketColumns(ticket),
    });

    // The start of the trail for this bill. Every later row about this split —
    // who claimed what, who was confirmed paid — hangs off this session id, and
    // without a row saying when and by whom it began, the rest has no anchor.
    await audit({
      action: ACTIONS.SPLIT_CREATED,
      sessionId: session.id,
      restaurantId: restaurantId,
      actorUserId: user?.id || null,
      actorHostKey: hostKey,
      detail: {
        amount: Math.round(total * 100) / 100,
        item_count: list.length,
        split_mode: mode,
        kind,
      },
    });

    return json({ session: publicSession(session), host_key: hostKey });
  },

  /**
   * The host's own view of a split: everyone, and what everyone owes.
   *
   * Needed because Base44's read rule on Session matches created_by_id or a
   * participant id, and the host of a table-tent split is neither — the row has
   * no owner and they never joined as a diner. Reading it through the SDK
   * returned nothing, so the screen that lists who has paid was empty for
   * exactly the person it exists for.
   */
  async getSessionAsHost({ env, request, body, audit = NO_AUDIT }) {
    const { session_id, host_key } = body;
    if (!session_id || typeof session_id !== 'string') {
      return json({ error: 'session_id is required' }, 400);
    }

    const svc = serviceRole(env);
    const sessions = await svc.entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);

    if (!(await isHost(env, request, session, host_key))) {
      await audit({
        action: ACTIONS.HOST_KEY_REJECTED,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorHostKey: host_key,
        outcome: 'denied',
        detail: { reason: 'host_view' },
      });
      throw new AppError('not_host', 'Not the host of this split.', 403);
    }

    /**
     * "Who could see my table's bill?" This is the read that answers it — every
     * name and every amount at that table, in one response.
     *
     * At most one row a minute, because this endpoint is polled. Every host
     * screen in the product runs src/hooks/useLiveSplit against it on a
     * three-second interval, so the unguarded version wrote twenty rows a
     * minute for as long as a host left the page up — 1,800 over a meal, from
     * one table — into a table with no delete path and no retention sweep. The
     * rejections below are NOT coalesced: a wrong host key is the security
     * event, and nothing polls with one.
     *
     * See firstInWindow() for why an unavailable sampler writes the row anyway.
     */
    if (await firstInWindow(env, `host-access:${session_id}`)) {
      await audit({
        action: ACTIONS.SPLIT_HOST_ACCESS,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorHostKey: host_key,
        detail: { participant_count: (session.participants || []).length, status: session.status },
      });
    }

    /**
     * How full this split is allowed to get, told to the person who can act on
     * it.
     *
     * The guest who gets turned away already sees why — "this split is full,
     * ask whoever started it to upgrade" — and that is the wrong person to be
     * showing an upsell to. They cannot upgrade anything; they are the eleventh
     * friend at dinner. The host is the one holding the account and the card,
     * and until now the only thing that ever told them about the limit was
     * somebody at the table saying "it won't let me in".
     *
     * Sent on every host poll rather than only when full, so the screen can
     * warn as the table fills instead of after somebody has already been
     * refused. Being told at ten that the next person will not fit is worth
     * more than being told at eleven that they did not.
     */
    const party = await resolvePartyLimit(env, svc, session);

    return etagJson(request, {
      session: publicSession(session),
      party: {
        limit: party.limit,
        tier: party.tier,
        joined: (session.participants || []).length,
        // Computed here so the client cannot disagree with the endpoint that
        // does the refusing.
        full: (session.participants || []).length >= party.limit,
      },
    });
  },

  /**
   * The host confirming that money actually arrived — or taking it back.
   *
   * This is the only thing in the product that writes 'paid'. A diner tapping
   * "I've sent payment" writes pending_verification and nothing more, because a
   * diner asserting they paid is not evidence that they did; the person whose
   * Venmo it lands in is the only one who knows.
   *
   * It replaces a raw Session.update from src/pages/ReceiptDetail.jsx that sent
   * the whole participants array back. That is the same shape of bug the audit
   * found in joinSession: two confirmations at once and one is silently erased,
   * and a crafted client could rewrite every amount in the split. Here the
   * caller names one participant and the server patches that row against stored
   * data.
   */
  async confirmPayment({ env, request, body, audit = NO_AUDIT }) {
    const { session_id, participant_id, host_key, action = 'confirm' } = body;
    if (!session_id || typeof session_id !== 'string') {
      return json({ error: 'session_id is required' }, 400);
    }

    /**
     * Settling everyone who said they sent it, in one tap.
     *
     * ── The friction this removes ─────────────────────────────────────────
     *
     * Nothing can verify a Venmo or Zelle transfer — neither offers an API
     * that reports an incoming personal payment — so the host confirming is
     * not a formality this product has failed to automate. It is the only
     * evidence there is, and it stays.
     *
     * What was wasteful is the shape of it. The host reads four payments in
     * their banking app, comes back, and taps four separate buttons, matching
     * name to name each time. That is where a table of six goes wrong: one
     * person gets missed, or confirmed twice over on a slow connection.
     *
     * ── Why this confirms only the reported ───────────────────────────────
     *
     * Not "mark everyone paid". It settles exactly the diners who have
     * themselves tapped "I've sent it" — the pending_verification rows — so
     * the two-sided signal the split is built on survives the shortcut: the
     * diner asserts, the host agrees. Somebody who has claimed items and
     * quietly sent nothing is not swept up by a host's single tap.
     *
     * And only the set the host was looking at. A diner who self-reports
     * between the screen rendering and this call is deliberately left for the
     * next tap rather than confirmed by a host who never saw them.
     */
    const bulk = action === 'confirm_reported';

    if (!bulk && (!participant_id || !PARTICIPANT_RE.test(String(participant_id)))) {
      return json({ error: 'Invalid participant_id' }, 400);
    }
    if (action !== 'confirm' && action !== 'undo' && !bulk) {
      return json({ error: "action must be 'confirm', 'undo' or 'confirm_reported'" }, 400);
    }

    /**
     * The single place in this codebase where a diner becomes paid.
     *
     * Both routes through this handler — the host confirming one person, and
     * the host confirming everyone who reported — settle through here, so
     * there is exactly one expression that can write the paid status and one
     * definition of what settling means. worker/money-invariants.test.mjs
     * greps this file to hold that line: a second assignment anywhere is a
     * second answer to "who is trusted to say the money arrived".
     *
     * `paid_amount` is frozen from `amount_owed` at this moment on purpose.
     * The owed figure keeps moving as people join and claim; what was actually
     * settled does not, so a host can see that Alice paid $26 against a share
     * that later became $31 rather than being shown one comforting number.
     */
    const settle = (p) => ({
      ...p,
      payment_status: 'paid',
      paid_amount: Math.round((Number(p.amount_owed) || 0) * 100) / 100,
      paid_at: Date.now(),
    });

    const svc = serviceRole(env);
    const sessions = await svc.entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);

    if (!(await isHost(env, request, session, host_key))) {
      // Recorded, and recorded as denied. A rejected host key is the signature
      // of someone trying to mark themselves paid on a bill they do not own,
      // and it is the one failure here that is worth being able to count.
      await audit({
        action: ACTIONS.HOST_KEY_REJECTED,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorHostKey: host_key,
        actorParticipantId: participant_id,
        outcome: 'denied',
        detail: { reason: 'confirm_payment' },
      });
      throw new AppError('not_host', 'Only the host can confirm a payment.', 403);
    }

    const participants = session.participants || [];

    if (bulk) {
      const reported = participants.filter((p) => p.payment_status === 'pending_verification');
      // Nothing to do, and not an error: the host tapped it when the list was
      // already clear, or twice in a row.
      if (!reported.length) {
        return json({ session: publicSession(session), unchanged: true, confirmed: 0 });
      }
      const reportedIds = new Set(reported.map((p) => p.participant_id));

      const settledSession = await patchSession(
        svc,
        session_id,
        (fresh) => {
          const rows = fresh.participants || [];
          const next = rows.map((p) => {
            // Re-checked against the row being written onto: somebody the host
            // confirmed individually while this was in flight is already paid,
            // and must keep the amount that was frozen for them then.
            if (!reportedIds.has(p.participant_id) || p.payment_status !== 'pending_verification') return p;
            return settle(p);
          });
          const everyonePaid = next.length > 0 && next.every((p) => p.payment_status === 'paid');
          return {
            participants: next,
            status: everyonePaid
              ? 'completed'
              : (fresh.status === 'completed' ? 'claiming' : fresh.status),
          };
        },
        (fresh) => {
          // Done when nobody from the list is still waiting. A diner whose
          // report was undone, or who left, while this was in flight is not
          // something this write can or should settle.
          const rows = fresh.participants || [];
          return [...reportedIds].every(
            (id) => rows.find((p) => p.participant_id === id)?.payment_status !== 'pending_verification',
          );
        },
      );

      if (!settledSession) return json({ error: 'Session not found' }, 404);

      /**
       * One audit row per diner, not one for the batch.
       *
       * The row exists to end a dispute, and a dispute is always about one
       * person and one amount — "the host confirmed $23.40 for p_17 at
       * 8:42pm". A single row saying "confirmed four people" answers that
       * question for nobody.
       */
      const after = settledSession.participants || [];
      for (const id of reportedIds) {
        const row = after.find((p) => p.participant_id === id);
        await audit({
          action: ACTIONS.PAYMENT_CONFIRMED,
          sessionId: session_id,
          restaurantId: settledSession.restaurant_id,
          actorHostKey: host_key,
          actorParticipantId: id,
          detail: {
            amount: row?.paid_amount ?? null,
            status: settledSession.status,
            verified_by: host_key ? 'host_key' : 'session',
            // So the trail shows this was the batch tap rather than the host
            // reading and confirming this diner on their own.
            bulk: true,
          },
        });
      }

      return json({ session: publicSession(settledSession), confirmed: reportedIds.size });
    }

    const target = participants.find((p) => p.participant_id === participant_id);
    if (!target) return json({ error: 'Participant not found in session' }, 404);

    // Idempotent. The host taps twice on a slow connection, or two host devices
    // confirm the same diner; both must land on one settled row, not two.
    const alreadySettled = target.payment_status === 'paid';
    if (action === 'confirm' && alreadySettled) {
      return json({ session: publicSession(session), unchanged: true });
    }
    if (action === 'undo' && !alreadySettled) {
      return json({ session: publicSession(session), unchanged: true });
    }

    const wanted = action === 'confirm' ? 'paid' : 'unpaid';

    const updated = await patchSession(
      svc,
      session_id,
      (fresh) => {
        const rows = fresh.participants || [];
        if (!rows.find((p) => p.participant_id === participant_id)) return null;

        const next = rows.map((p) => {
          if (p.participant_id !== participant_id) return p;
          if (action === 'undo') {
            const { paid_amount, paid_at, ...rest } = p;
            return { ...rest, payment_status: 'unpaid' };
          }
          return settle(p);
        });

        // The one place a split can complete, because it is the one place the
        // last 'paid' can be written.
        const everyonePaid = next.length > 0 && next.every((p) => p.payment_status === 'paid');
        return {
          participants: next,
          status: everyonePaid
            ? 'completed'
            : (fresh.status === 'completed' ? 'claiming' : fresh.status),
        };
      },
      (fresh) => (fresh.participants || [])
        .find((p) => p.participant_id === participant_id)?.payment_status === wanted,
    );

    if (!updated) return json({ error: 'Session not found' }, 404);

    // The row that settles the argument. The amount is the point: "the host
    // confirmed $23.40 for p_17… at 8:42pm" is the entire content of a payment
    // dispute, and without the number this row cannot end one.
    const settled = (updated.participants || []).find((p) => p.participant_id === participant_id);
    await audit({
      action: action === 'confirm' ? ACTIONS.PAYMENT_CONFIRMED : ACTIONS.PAYMENT_UNCONFIRMED,
      sessionId: session_id,
      restaurantId: updated.restaurant_id,
      actorHostKey: host_key,
      actorParticipantId: participant_id,
      detail: {
        amount: action === 'confirm' ? settled?.paid_amount : (target.paid_amount ?? null),
        status: updated.status,
        verified_by: host_key ? 'host_key' : 'session',
      },
    });

    return json({ session: publicSession(updated) });
  },

  /**
   * Joins a split and claims items.
   *
   * The port fixes what the original did here. It wrote the client's entire
   * `items` and `participants` arrays back to the session, so two people
   * claiming at the same table raced: whoever saved second overwrote the other's
   * claim with their own stale snapshot, silently. The same trust let a crafted
   * client rewrite anyone's amount_owed or mark another diner paid.
   *
   * Now only the caller's own participant row and their own claim deltas are
   * applied, against the stored session rather than the one the browser
   * remembers.
   *
   * ── And now against a version of the row that is still current ─────────────
   *
   * Applying the deltas to stored data fixed a stale CLIENT snapshot. It did
   * nothing about two of these handlers running at once on the server, and this
   * was the only mutating handler that never went through patchSession — a
   * plain read-modify-write, on the endpoint with by far the highest collision
   * rate in the product. Everyone at a table joins within the same fifteen
   * seconds; that is the moment the QR code is for.
   *
   * Measured: two concurrent joins, Alice's and Bob's, both reading before
   * either writes. Alice was erased outright — gone from participants, her item
   * claim cleared, her $40 of a $60 bill uncollected — and her phone was
   * handed a 200. The existing regression test could not see it, because it
   * awaits Alice's call fully before starting Bob's.
   *
   * Everything below now recomputes from `fresh` inside the mutate callback, so
   * a retry re-applies onto whoever won rather than onto the snapshot this
   * request started from.
   */
  async joinSession({ env, body, audit = NO_AUDIT }) {
    const { session_id, participant_id, name, items, participant_key } = body;
    if (!session_id || typeof session_id !== 'string') return json({ error: 'session_id is required' }, 400);
    if (!participant_id || !PARTICIPANT_RE.test(String(participant_id))) {
      return json({ error: 'Invalid participant_id' }, 400);
    }

    const svc = serviceRole(env);
    const sessions = await svc.entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);
    if (session.expires_at && session.expires_at < Date.now()) {
      return json({ error: 'Session has expired' }, 410);
    }

    const current = session.participants || [];
    const already = current.find((p) => p.participant_id === participant_id);
    if (!already) {
      /**
       * The party-size gate the homepage has been describing all along.
       *
       * Checked only for somebody actually new. A diner reopening the page, or
       * a phone retrying a request, must not be refused entry to a split they
       * are already in because the table filled up behind them.
       *
       * `code` is what the client branches on. The message is written for a
       * guest, because a guest is who reads it: they did not choose the plan,
       * they are just the eleventh person at dinner, and telling them to
       * upgrade would be addressing the wrong person entirely.
       */
      const { limit, tier } = await resolvePartyLimit(env, svc, session);
      if (current.length >= limit) {
        return json({
          error: tier === 'free'
            ? `This split is limited to ${limit} people. Ask whoever started it to upgrade, or start a second split.`
            : `Session is full (max ${limit} participants)`,
          code: tier === 'free' ? 'party_limit' : 'session_full',
          limit,
        }, 400);
      }
    }

    /**
     * Acting as an existing diner takes their key.
     *
     * This is the call that could do the most damage without one. Naming
     * somebody else's participant_id — which the previous poll response handed
     * out — let a caller rename them, release their item claims so they owed
     * nothing and the table came up short, or claim extra items for them so
     * they owed more than they ate.
     *
     * A row with no stored hash predates participant keys and is allowed
     * through; one is minted for it below. See isParticipant.
     */
    if (already && !(await isParticipant(already, participant_key))) {
      await audit({
        action: ACTIONS.HOST_KEY_REJECTED,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorParticipantId: participant_id,
        outcome: 'denied',
        detail: { reason: 'participant_key' },
      });
      throw new AppError(
        'not_participant',
        'That is not your place in this split.',
        403,
      );
    }

    // Once the host has confirmed the money arrived, the diner's side of the
    // split is closed. Letting them keep claiming would change what they owe
    // after they had already paid it, and their row is frozen below, so the
    // claim would be recorded against an amount that no longer updates.
    if (already?.payment_status === 'paid') {
      return json({ error: 'Your payment is already settled for this split' }, 409);
    }

    const cleanName = clean(name, 40);

    /**
     * Minted for anyone who does not have one — a diner joining now, or a row
     * created before participant keys existed.
     *
     * Generated once, outside the retry loop, so a retry does not hand back a
     * key different from the one it wrote.
     */
    const mintedKey = !already || needsKey(already) ? mintParticipantKey() : null;
    const mintedHash = mintedKey ? await sha256Hex(mintedKey) : null;

    /**
     * What this caller is asking for, from the body alone.
     *
     * Derived once, outside the retry, because it is a statement of intent — it
     * depends only on the request — while everything it is applied TO is read
     * fresh on each attempt.
     */
    const requested = Array.isArray(items) ? items : [];
    const wanted = new Set(
      requested.filter((i) => (i.claimed_by || []).includes(participant_id)).map((i) => i.id),
    );
    const touched = new Set(requested.map((i) => i.id));

    const updated = await patchSession(
      svc,
      session_id,
      (fresh) => {
        // Re-checked against the version being written onto, not the one this
        // request opened with. A split that expired, filled up or was settled
        // while we were deciding must not be joined on the retry.
        if (fresh.expires_at && fresh.expires_at < Date.now()) {
          throw new AppError('session_expired', 'Session has expired', 410);
        }
        const rows = fresh.participants || [];
        const mine = rows.find((p) => p.participant_id === participant_id);
        if (!mine && rows.length >= 50) {
          throw new AppError('session_full', 'Session is full (max 50 participants)', 409);
        }
        if (mine?.payment_status === 'paid') {
          throw new AppError('already_settled', 'Your payment is already settled for this split', 409);
        }

        const splitMode = fresh.split_mode || 'itemized';
        const storedItems = Array.isArray(fresh.items) ? fresh.items : [];

        // Apply this caller's claim deltas to the STORED items, one at a time.
        let nextItems = storedItems;
        if (splitMode === 'itemized' && requested.length) {
          /**
           * Sharing an item is the normal case, not an error.
           *
           * ── What this used to do ────────────────────────────────────────
           *
           * Any item with an existing claimer was refused outright: one item,
           * one person, forever. That is wrong at a real table — the nachos,
           * the bottle of wine and the shared dessert are exactly the things
           * a group needs to divide — and it made whoever tapped first pay
           * 100% of something two or three people ate.
           *
           * The rest of the system was already built for sharing and could
           * never reach it: shareFor() below divides an item by
           * `claimed_by.length`, and the guest screen renders a `÷N` badge
           * and a "You: $x" line that no session could ever produce.
           *
           * ── Sharing is not stealing ─────────────────────────────────────
           *
           * The distinction the old check missed. Adding yourself alongside
           * the existing claimers is sharing; removing one of them is
           * stealing. Only the second is a problem, and it is already
           * impossible: the map below carries `others` across untouched and
           * edits nothing but this caller's own membership. So there is
           * nothing left to refuse here.
           */
          for (const item of requested) {
            const original = storedItems.find((i) => i.id === item.id);
            if (!original) continue;
            const originalClaimed = original.claimed_by || [];
            const joining =
              wanted.has(item.id) &&
              originalClaimed.length > 0 &&
              !originalClaimed.includes(participant_id);

            /**
             * The one case that still cannot be joined: somebody on this item
             * has already settled.
             *
             * A paid diner's amount is frozen a few lines below, so their
             * share cannot be recomputed downward to make room for a new
             * claimer. Alice pays $24 for the nachos on her own, Bob then
             * joins them and is quoted $12, and the host collects $36 for a
             * $24 plate. Refusing here keeps the table's arithmetic honest;
             * the fix for the group is to settle up after claiming, which is
             * the order the screen already leads them through.
             */
            if (joining) {
              const settled = originalClaimed.some((pid) =>
                rows.find((p) => p.participant_id === pid)?.payment_status === 'paid',
              );
              if (settled) {
                throw new AppError(
                  'item_settled',
                  `Item "${original.name}" is already paid for by someone who has settled`,
                  409,
                );
              }
            }
          }

          // Everything except this caller's own membership is carried over from
          // the stored row, so a concurrent claim by someone else survives.
          nextItems = storedItems.map((stored) => {
            if (!touched.has(stored.id)) return stored;
            const others = (stored.claimed_by || []).filter((id) => id !== participant_id);
            return { ...stored, claimed_by: wanted.has(stored.id) ? [...others, participant_id] : others };
          });
        }

        const count = mine ? rows.length : rows.length + 1;
        const evenShare = count > 0 ? Math.round(((fresh.total_amount || 0) / count) * 100) / 100 : 0;

        /** This caller's share, recomputed from stored data — never taken from the body. */
        const shareFor = (pid) => {
          if (splitMode === 'even') return evenShare;
          if (splitMode === 'custom') return rows.find((p) => p.participant_id === pid)?.amount_owed || 0;
          const claimed = nextItems.filter((i) => (i.claimed_by || []).includes(pid));
          const sub = claimed.reduce((s, i) => {
            const share = (i.claimed_by || []).length || 1;
            return s + ((Number(i.price) || 0) * (Number(i.quantity) || 1)) / share;
          }, 0);
          const allSub = nextItems.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 1), 0);
          const ratio = allSub > 0 ? sub / allSub : 0;
          const extras = (Number(fresh.tax) || 0) + (Number(fresh.tip) || 0);
          return Math.round((sub + extras * ratio) * 100) / 100;
        };

        let nextParticipants = mine
          ? rows.map((p) =>
              p.participant_id === participant_id
                ? {
                  ...p,
                  ...(cleanName ? { name: cleanName } : {}),
                  // Only ever added, never replaced: a row that already has a
                  // hash keeps it, or a caller could rotate a diner's key out
                  // from under them and lock them out of their own share.
                  ...(mintedHash && needsKey(p) ? { participant_key_hash: mintedHash } : {}),
                }
                : p,
            )
          : [...rows, {
              participant_id,
              name: cleanName || 'Anonymous',
              amount_owed: 0,
              payment_status: 'unpaid',
              ...(mintedHash ? { participant_key_hash: mintedHash } : {}),
            }];

        // payment_status is never taken from the request: markMePaid owns it,
        // and accepting it here would let one diner mark another as paid.
        //
        // A settled diner's amount is frozen. Every join recalculates what
        // everyone owes, and in an even split that moves all of them — so a
        // fifth person arriving after Alice's $30 was confirmed would quietly
        // restate her share as $24 and leave her marked paid against a number
        // she never sent. Her row stops moving once the host confirms it; the
        // arithmetic for everyone still owing continues as before.
        nextParticipants = nextParticipants.map((p) => (
          p.payment_status === 'paid'
            ? p
            : { ...p, amount_owed: splitMode === 'even' ? evenShare : shareFor(p.participant_id) }
        ));

        return {
          participants: nextParticipants,
          status: fresh.status === 'waiting' ? 'claiming' : fresh.status,
          ...(splitMode === 'itemized' ? { items: nextItems } : {}),
        };
      },
      // Our intent is visible when we are in the split and every item we asked
      // for is recorded as ours. Membership alone is not enough: the write that
      // erased Alice also erased her claim, and a diner listed as owing nothing
      // is the same bug wearing a different number.
      (fresh) => {
        const rows = fresh.participants || [];
        if (!rows.find((p) => p.participant_id === participant_id)) return false;
        // Claims are only written in an itemized split, and only for items that
        // exist. Checking for anything else asked for a state the mutation never
        // produces, so the write was retried to exhaustion on every such join.
        if ((fresh.split_mode || 'itemized') !== 'itemized') return true;
        const freshItems = Array.isArray(fresh.items) ? fresh.items : [];
        return [...wanted].every((id) => {
          const item = freshItems.find((i) => i.id === id);
          return !item || (item.claimed_by || []).includes(participant_id);
        });
      },
    );

    if (!updated) return json({ error: 'Session not found' }, 404);

    // Who claimed what, and what they were told they owe. The other half of a
    // "that was not my order" dispute — payment.self_reported says a diner sent
    // money, this says what the app had asked them for at that moment.
    await audit({
      action: ACTIONS.SPLIT_CLAIMED,
      sessionId: session_id,
      restaurantId: updated.restaurant_id,
      actorParticipantId: participant_id,
      detail: {
        amount: (updated.participants || []).find((p) => p.participant_id === participant_id)?.amount_owed ?? null,
        // From the row that was actually written, not the one this request
        // opened with — a retry may have landed on a split whose mode changed
        // underneath it, and the audit row has to describe what happened.
        split_mode: updated.split_mode || 'itemized',
        participant_count: (updated.participants || []).length,
      },
    });

    return json({
      session: scopeForParticipant(updated, participant_id),
      // Returned exactly once, the way createSession returns the host key. The
      // browser keeps it — see src/lib/participantKey.js — and sends it back on
      // every later call that acts as this diner. Absent on subsequent joins,
      // because there is nothing new to hand over.
      ...(mintedKey ? { participant_key: mintedKey } : {}),
    });
  },

  /** Marks the caller — and only the caller — as having sent payment. */
  async markMePaid({ env, body, audit = NO_AUDIT }) {
    const { session_id, participant_id, participant_key } = body;
    if (!session_id || typeof session_id !== 'string') return json({ error: 'session_id is required' }, 400);
    if (!participant_id || !PARTICIPANT_RE.test(String(participant_id))) {
      return json({ error: 'Invalid participant_id' }, 400);
    }

    const svc = serviceRole(env);
    const sessions = await svc.entity('Session').filter({ id: session_id });
    const session = sessions[0];
    if (!session) return json({ error: 'Session not found' }, 404);

    const participants = session.participants || [];
    const me = participants.find((p) => p.participant_id === participant_id);
    if (!me) return json({ error: 'Participant not found in session' }, 404);

    /**
     * "Only the caller" was not enforced by anything.
     *
     * The doc comment above this handler has always said it marks the caller
     * and only the caller, and the id in the body was the whole of the check —
     * an id every poll response publishes to the table. So any diner could
     * report that any other diner had sent money, and the host's screen would
     * show it. That is not a display bug: a host who believes a diner has paid
     * stops chasing them, and the table comes up short by that diner's share.
     */
    if (!(await isParticipant(me, participant_key))) {
      await audit({
        action: ACTIONS.HOST_KEY_REJECTED,
        sessionId: session_id,
        restaurantId: session.restaurant_id,
        actorParticipantId: participant_id,
        outcome: 'denied',
        detail: { reason: 'participant_key' },
      });
      throw new AppError('not_participant', 'That is not your place in this split.', 403);
    }

    // Already settled by the host — leave it alone. Without this, a diner
    // returning to the tab and tapping the button again would move themselves
    // from 'paid' back to 'pending_verification', undoing the host's
    // confirmation and putting a settled bill back on their to-do list.
    if (me.payment_status === 'paid') {
      return json({ session: scopeForParticipant(session, participant_id), unchanged: true });
    }

    // pending_verification, not paid: only the host confirms receipt of money.
    // Completion is decided in confirmPayment, which is the only place the last
    // 'paid' can be written — asserting you have sent money is not the same
    // event as the money arriving.
    //
    // Through patchSession because this is the likeliest collision in the
    // product: five people round a table tapping "I've sent it" within a few
    // seconds of each other while the host works down the same list.
    const updated = await patchSession(
      svc,
      session_id,
      (fresh) => {
        const rows = fresh.participants || [];
        const mine = rows.find((p) => p.participant_id === participant_id);
        if (!mine || mine.payment_status === 'paid') return null;
        return {
          participants: rows.map((p) =>
            p.participant_id === participant_id ? { ...p, payment_status: 'pending_verification' } : p,
          ),
          status: fresh.status,
        };
      },
      (fresh) => {
        const mine = (fresh.participants || []).find((p) => p.participant_id === participant_id);
        // 'paid' also settles this call: the host confirmed while we were
        // writing, and that is a stronger statement than the one we came to make.
        return mine?.payment_status === 'pending_verification' || mine?.payment_status === 'paid';
      },
    );

    if (!updated) return json({ error: 'Session not found' }, 404);

    // The other side of a payment dispute. This row says a diner asserted they
    // sent money at 8:31pm; the payment.confirmed row says the host agreed it
    // arrived at 8:42pm. Which is why the actor is recorded as a claim — nobody
    // verified anything here, and a trail that implied otherwise would be worse
    // than none.
    await audit({
      action: ACTIONS.PAYMENT_SELF_REPORTED,
      sessionId: session_id,
      restaurantId: updated.restaurant_id,
      actorParticipantId: participant_id,
      detail: { amount: Number(me.amount_owed) || 0, status: 'pending_verification' },
    });

    return json({ session: scopeForParticipant(updated, participant_id) });
  },
};
