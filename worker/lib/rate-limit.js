/**
 * Per-IP rate limiting for the unauthenticated API surface.
 *
 * The audit put "WAF rate-limit rules on the five public /api routes" on the
 * ship-blocker list. This does it in code instead of the dashboard, so the
 * limits are versioned, reviewable, and travel with a fresh clone rather than
 * living as console state nobody can see in a diff.
 *
 * Why it matters here specifically: these endpoints have to be open. A diner
 * scanning a table tent has no account, so createSession, joinSession,
 * markMePaid, submitGuestRating and rating-alert all accept anonymous callers
 * by design. Anonymous and unbounded are different things — rating-alert sends
 * an SMS per call, and there is no spend cap on the Twilio account.
 *
 * Uses Cloudflare's native rate limiting binding, which needs no KV, no Durable
 * Object and no external store.
 *
 * ── Absent binding means no limiting ────────────────────────────────────────
 *
 * If API_RATE_LIMITER is not bound this returns null and the request proceeds.
 * That is deliberate: it means commenting the binding out of wrangler.jsonc is
 * a safe way to switch limiting off in a hurry, and that a deploy cannot fail
 * on a feature an account might not have.
 *
 * The binding is LIVE — see the block in wrangler.jsonc. This header used to
 * say it was committed commented out, which was true when it was written and
 * has not been since; a comment that describes a security control as off when
 * it is on is worth correcting, because the next person reads it before they
 * read the config.
 *
 * Application-level dedupe still stands regardless: rating-alert claims
 * GuestRating.alerted_at before sending, and createSession caps a restaurant at
 * 100 guest sessions an hour. This is the outer wall, not the only one.
 */
import { raiseAlarm } from './alarm.js';

/**
 * Every /api endpoint metered here.
 *
 * It listed eight of the fourteen functions. Three of the six omissions are
 * added below; the other three are omitted on purpose and that is written out
 * underneath, because an unexplained gap in a list like this reads as an
 * oversight and gets "fixed" into an outage.
 *
 * getPublicRestaurant is an anonymous read keyed on a restaurant slug, and
 * slugs are public — they are in the URLs on the table tents — so this is the
 * one endpoint here where an attacker needs to guess nothing at all.
 * validateReceiptParse touches no database but runs arithmetic across a
 * caller-supplied array, so it is metered for CPU rather than for rows.
 * generateQRSignature mints an access grant and computes an HMAC.
 *
 * All three are called once per user action and never polled, so a per-address
 * limit cannot collide with normal use the way it would below.
 */
const LIMITED = new Set([
  '/api/rating-alert',
  '/api/restaurant-lead',
  // Public, unauthenticated, and it can send mail. Exactly the shape that gets
  // used as somebody's free mailer if nothing counts it.
  '/api/waitlist',
  '/api/fn/createSession',
  '/api/fn/joinSession',
  '/api/fn/markMePaid',
  '/api/fn/submitGuestRating',
  // Sends real mail and texts to the owner's own alert contacts; counted so a
  // stuck button cannot become a phone bill.
  '/api/fn/sendTestAlert',
  '/api/fn/verifyQRToken',
  '/api/fn/getSplitStatus',
  '/api/fn/getPublicRestaurant',
  '/api/fn/validateReceiptParse',
  '/api/fn/generateQRSignature',
  /**
   * Groups (worker/routes/fn/groups.js). The writes are counted so a script
   * cannot fill a table; sixty a minute is far beyond a person typing in a
   * week of receipts. getGroup is a read and is not listed, so opening a
   * busy group never competes with adding to it.
   */
  '/api/fn/createGroup',
  '/api/fn/updateGroup',
  '/api/fn/addGroupEntry',
  '/api/fn/updateGroupEntry',
  '/api/fn/deleteGroupEntry',
  '/api/fn/stopRecurring',
  '/api/fn/deleteGroup',
  // Anyone with a view link may report a payment, so it is counted like a write.
  '/api/fn/reportGroupPayment',
  '/api/fn/confirmGroupPayment',
  '/api/fn/saveGroup',
  '/api/fn/unsaveGroup',
  // Reaches an outside rate service; cached, but counted so a loop cannot hammer it.
  '/api/fn/getFxRate',
  // Anyone with an invite link may add their own name, so it is counted.
  '/api/fn/joinGroup',
  // Group reminders (worker/routes/fn/group-reminders.js). Subscribing sends an
  // email, so it is also in COSTLY. Confirm and stop take an unguessable token
  // and do one write, and are counted so a loop cannot guess at them.
  '/api/fn/subscribeGroupReminders',
  '/api/fn/confirmGroupReminders',
  '/api/fn/unsubscribeGroupReminders',
  // Expense history (worker/routes/fn/group-history.js). Comments can be
  // written from any view link, so they are counted like a reported payment;
  // a photo upload is also COSTLY. Reading the history and signing a photo
  // link are counted so a loop cannot hammer storage.
  '/api/fn/commentOnGroupEntry',
  '/api/fn/deleteGroupComment',
  '/api/fn/attachGroupReceipt',
  '/api/fn/removeGroupReceipt',
  '/api/fn/getGroupReceiptUrl',
  '/api/fn/getGroupEntryHistory',
  // Push subscriptions (worker/routes/fn/group-push.js): one write each, from
  // any link to the group, counted like a comment.
  '/api/fn/subscribeGroupPush',
  '/api/fn/unsubscribeGroupPush',
  // Join counts (worker/routes/fn/funnel.js): public, from every guest at a
  // table, so counted per diner like the split's own calls.
  '/api/fn/countFunnelStep',
  // Each call can read up to fifty splits to check the caller's part in them.
  '/api/fn/saveMySplits',
  '/api/fn/forgetMySplits',
  /**
   * The whole point of that endpoint. Receipt uploads went browser-to-storage
   * and so were never metered by anything at all; minting the ticket here is
   * what makes an upload countable.
   *
   * Keyed on the address, and deliberately not added to PER_PARTICIPANT below.
   * It is called from the review screen before any split exists, so there is no
   * participant id to send and the participant key would silently fall back to
   * the address anyway — a listing there would claim a protection it does not
   * have. The address is the right key regardless: one call per bill
   * photographed is a handful an hour even for a busy room, nowhere near the
   * limit, while an attacker minting tickets in a loop is exactly what this is
   * for.
   */
  '/api/fn/createReceiptUpload',
  // Every call spends money at the model provider, so this is worth a limit —
  // but a table is one NAT, so it is keyed per participant below rather than
  // per address.
  '/api/scan-receipt',
  /**
   * Publishes a page bearing a real business's name. The allowlist in
   * worker/routes/functions.js is the control; this is the bound on what a
   * mistake in it, or a stolen operator session, can produce in a minute.
   *
   * Listed as costly below rather than here-only, and the number is not the
   * "20 an hour" this was specified as: Cloudflare's rate-limit binding takes a
   * period of 10 or 60 seconds and nothing else, so an hourly bucket is not
   * expressible without a Durable Object. Ten a minute is the costly budget and
   * it is the right shape anyway — it is far above a human typing names at a
   * table, and it is a hard ceiling on a loop.
   */
  '/api/fn/createDemoRestaurant',
  // Same session, same allowlist, same write as createDemoRestaurant — it must
  // not be the unmetered way to do metered work.
  '/api/fn/extendDemoRestaurant',
  // Each call is a Claude request on an owner's document or numbers.
  '/api/fn/uploadFinancialDocument',
  '/api/fn/generateCombinedInsights',
]);

/**
 * ── Deliberately NOT limited: getSessionAsHost, confirmPayment,
 *    updateSplitSettings ─────────────────────────────────────────────────────
 *
 * These are the host's endpoints, and the case for metering them is real: each
 * loads a session row before it tests the host key, so a caller with no key can
 * make the Worker do database work. They are still left open, for two reasons
 * that outweigh it.
 *
 * The work is bounded and the ids are not guessable. Without a valid session id
 * the read is one primary-key lookup that returns nothing, and session ids are
 * not enumerable — an attacker cannot turn this into volume without already
 * knowing which bills to ask about.
 *
 * And metering them per address would break the product. src/hooks/useLiveSplit
 * polls getSessionAsHost every 3 seconds while a host screen is open — 20 calls
 * a minute, per host — and getSessionAsHost carries no participant id, so it
 * would key on CF-Connecting-IP. A restaurant's wifi is one NAT: three tables
 * with the host screen open exceed 60 a minute between them, doing nothing but
 * watching who has paid. That is the precise failure this file was rewritten to
 * avoid, and adding it back under the heading of hardening would be worse than
 * the gap.
 *
 * What would let them be metered safely: a bucket key these calls can supply
 * that is neither the address nor the host secret — a hash of the host key sent
 * as its own header, the way X-BillTap-Participant works for the diner-side
 * endpoints. Until that exists, this is the honest trade.
 */

/**
 * Base44's own auth endpoints, once reached through the /api/apps/** proxy.
 *
 * Kept as a matcher rather than deleted, and it is important to be honest about
 * why: the proxy is gone — worker/index.js answers everything under /api/ that
 * it does not recognise with a JSON 404 — so nothing matches these today and
 * they protect nothing. They stay because the patterns are the record of which
 * paths were unmetered and why it mattered (reset-password-request emails any
 * address handed to it; /auth/login is a password oracle), and because a
 * matcher costs nothing while a rediscovered proxy route would cost plenty.
 *
 * If Base44 is ever fully removed, remove these with it.
 */
const LIMITED_PATTERNS = [
  /^\/api\/apps\/[^/]+\/auth\/reset-password-request\/?$/,
  /^\/api\/apps\/[^/]+\/auth\/reset-password\/?$/,
  /^\/api\/apps\/[^/]+\/auth\/login\/?$/,
  /^\/api\/apps\/[^/]+\/auth\/register\/?$/,
  /^\/api\/apps\/[^/]+\/auth\/resend-otp\/?$/,
];

/** Whether this path is subject to a limit at all. */
export function isLimited(path) {
  return LIMITED.has(path) || LIMITED_PATTERNS.some((re) => re.test(path));
}

/**
 * Endpoints a whole table hammers at once, on one wifi connection.
 *
 * Keying these by IP punishes the exact scene the product is sold for. Six
 * people at a table are one CF-Connecting-IP, because the restaurant's wifi is
 * one NAT — and on a busy Friday it is every table in the room. Each of them
 * claiming five items, tapping paid, and their screens polling for who else has
 * settled runs to hundreds of calls a minute from a single address, all of it
 * legitimate. The first thing a per-IP limit would have done in production is
 * 429 a paying restaurant's diners mid-meal.
 *
 * So these are keyed per participant instead. That is weaker against a
 * determined attacker, who can mint a new participant id and get a fresh
 * bucket — accepted, because what they get for it is cheap database work that
 * is already bounded elsewhere: createSession caps a restaurant at 100 guest
 * splits an hour, a split holds at most 50 participants, and none of these
 * endpoints spends money.
 *
 * The endpoints that do spend money stay on the IP. rating-alert sends an SMS
 * per call against an account with no spend cap, restaurant-lead sends email,
 * createSession writes rows. Those are worth being strict about even at the
 * cost of an occasional false positive.
 */
const PER_PARTICIPANT = new Set([
  '/api/fn/joinSession',
  '/api/fn/markMePaid',
  '/api/fn/getSplitStatus',
  // Daily join counts: five or so per diner, stored as totals only.
  '/api/fn/countFunnelStep',
]);

/**
 * ── Two entries were removed from that list because they were never in it ───
 *
 * verifyQRToken and /api/scan-receipt were both listed above, and neither has
 * ever been keyed per participant, because neither call sends the header that
 * would make it possible:
 *
 *   verifyQRToken   src/pages/Claim.jsx sends { qr_token } and nothing else.
 *   scan-receipt    src/pages/NewReceipt.jsx posts the image as the body with
 *                   only a Content-Type; it does not go through invoke() at
 *                   all, so the header logic there never runs.
 *
 * limitKey falls back to the address when the header is absent, so both have
 * been address-keyed the whole time while this file said otherwise. The list
 * was a statement of intent that the client never implemented.
 *
 * Corrected by moving them rather than by making the client send an id, because
 * on inspection the address is the right key for both:
 *
 *   Neither can be per-participant at the point it is called. A diner verifies
 *   a QR before they have joined anything, and the person photographing the
 *   bill is the host before any participant exists. There is no id to send.
 *
 *   Both are better off on the address anyway. A participant id is minted in
 *   the browser, so an attacker mints a fresh one per request and gets a fresh
 *   bucket — which is an accepted trade for cheap database reads and a bad one
 *   for scan-receipt, where every call spends money at the model provider.
 *
 * The NAT concern that drove per-participant keying does not apply to either:
 * both are once-per-user-action, not polled. A table of six verifies six QR
 * codes and photographs one bill, over the course of a meal.
 *
 * worker/api.test.mjs asserts this correspondence directly now — that every
 * path claiming per-participant keying is one a client actually sends the
 * header for — so the list cannot drift from the client again.
 */

/**
 * The caller's address.
 *
 * CF-Connecting-IP is set by Cloudflare's edge and cannot be spoofed by the
 * client the way X-Forwarded-For can, so it is the only header worth keying on.
 */
function clientKey(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

/**
 * Participant ids are minted client-side, so this header is not a claim about
 * identity — it only decides which bucket the request counts against. The shape
 * check keeps one caller from spraying arbitrary keys, and anything that fails
 * it falls back to the address.
 */
const PARTICIPANT_RE = /^p_\d+_[a-z0-9]+$/;

function limitKey(request, path) {
  const ip = clientKey(request);
  if (!PER_PARTICIPANT.has(path)) return ip;
  const participant = request.headers.get('X-BillTap-Participant');
  return participant && PARTICIPANT_RE.test(participant) ? `p:${participant}` : ip;
}

/**
 * Endpoints where a request costs money, not just a row.
 *
 * ── Why these get their own budget ─────────────────────────────────────────
 *
 * There was one limiter binding and therefore one bucket per key, shared by
 * every metered path. That has a consequence nobody chose: a caller's sixty
 * requests a minute are spent on whatever they ask for first. Sixty
 * getPublicRestaurant reads and the next rating-alert from that address is
 * refused — and the reverse, an address that has spent nothing on reads can
 * still send sixty SMS in a minute.
 *
 * Sixty SMS a minute is the number that matters. worker/lib/email.js sends
 * through Twilio against an account with no spend cap, and the header of this
 * file has said so since it was written; the limit protecting it was the same
 * sixty that a poll loop is expected to use.
 *
 * A second namespace gives them a budget of their own, so a busy reader cannot
 * exhaust the money bucket and an attacker cannot reach the money bucket
 * through reads. Ten a minute is far above real use: a rating alert fires once
 * per low rating, a lead form once per submission, a receipt is photographed
 * once per bill.
 *
 * scan-receipt is here rather than with the reads for the same reason — every
 * call is a model invocation that is billed — and that is also why it is no
 * longer claimed to be per-participant above: a fresh browser-minted id per
 * request would be a fresh budget to spend from.
 */
const COSTLY = new Set([
  // Sends an SMS, per call, against an account with no spend cap.
  '/api/rating-alert',
  // Sends email.
  '/api/restaurant-lead',
  // Writes a row and sends an email, unauthenticated.
  '/api/waitlist',
  // Writes a session row, and mints a host key.
  '/api/fn/createSession',
  // Writes a group row, and mints an edit key. Unauthenticated, like createSession.
  '/api/fn/createGroup',
  // Sends an email to an address the caller typed, from any view link.
  '/api/fn/subscribeGroupReminders',
  // Stores up to 1.5 MB in private storage.
  '/api/fn/attachGroupReceipt',
  // Spends at the model provider.
  '/api/scan-receipt',
  // Signs an upload, which is what permits an object to be created.
  '/api/fn/createReceiptUpload',
  // Writes a row and publishes a public page in a third party's name. Nothing
  // else in this app creates something addressed to the outside world.
  '/api/fn/createDemoRestaurant',
  // Same write, same page, just a later clock.
  '/api/fn/extendDemoRestaurant',
  // Spends at the model provider.
  '/api/fn/uploadFinancialDocument',
  '/api/fn/generateCombinedInsights',
  // Sends an SMS to the restaurant's alert phone. Signed in, but any account
  // can create a restaurant and set that phone, so it is metered like
  // rating-alert: its own bucket, and refused when the limiter is down.
  '/api/fn/sendTestAlert',
]);

/** Which binding a path draws from. */
function limiterFor(env, path) {
  return COSTLY.has(path)
    ? (env.API_RATE_LIMITER_COSTLY || env.API_RATE_LIMITER)
    : env.API_RATE_LIMITER;
}

/**
 * True the first time a key is seen in the current minute, false after that.
 *
 * Not a limit on requests — nothing is refused here. It is a coalescer for
 * work that a polling client would otherwise repeat every three seconds, and
 * it exists because of one call site: getSessionAsHost wrote a
 * `split.host_access` audit row per invocation, and src/hooks/useLiveSplit
 * polls that endpoint every three seconds for as long as a host screen is
 * open. Twenty rows a minute, per open screen, into a table that is append-only
 * by design — no update path, no delete path, no retention sweep — every one of
 * them recording that the host looked at their own bill.
 *
 * A host leaves that screen up for the length of a meal. Ninety minutes is
 * 1,800 rows for one table; a twenty-table Saturday is thirty-six thousand from
 * one venue in one night. That is a storage problem, it is twenty extra
 * subrequests a minute on the hottest path in the product, and AuditLog is the
 * largest thing the nightly backup has to page through — but the reason it is
 * worth fixing is that it destroys the signal. `split.host_access` is there to
 * answer "who could see my table's bill", and an answer buried in poll noise is
 * not an answer.
 *
 * Cloudflare's binding takes a period of 10 or 60 seconds and nothing else, so
 * a minute is the coarsest window available. One row a minute still records
 * that the host had the split open, and still records the first read the moment
 * a screen opens.
 *
 * ── Fails open, and that direction is deliberate ────────────────────────────
 *
 * An unbound or throwing limiter returns true, so the row is written. Extra
 * audit rows are noise and noise can be filtered later; a missing row is
 * evidence that no longer exists, and the audit log is what a payment dispute
 * is settled from. Noise is recoverable, loss is not.
 *
 * The binding is declared on every environment in wrangler.jsonc and
 * scripts/check-wrangler.mjs will not let one inherit it by accident, so
 * "unbound" means somebody removed it rather than somebody forgot.
 */
export async function firstInWindow(env, key) {
  const limiter = env?.AUDIT_SAMPLER;
  if (!limiter) return true;
  try {
    const { success } = await limiter.limit({ key });
    return success;
  } catch (error) {
    console.error('audit sampler failed, recording anyway:', error?.message);
    return true;
  }
}

/**
 * Refusal used when a path that spends money cannot be metered.
 *
 * 503 rather than 429: the caller did nothing wrong, the protection is down.
 * The scanner already treats a 503 as "split evenly instead", so a diner sees
 * a way forward, not an error page.
 */
function meteringUnavailable() {
  return new Response(
    JSON.stringify({
      error: 'This is unavailable for a moment. Please try again shortly.',
      code: 'metering_unavailable',
    }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '60' },
    },
  );
}

/**
 * Emergency switch. Setting the Worker var RATE_LIMIT_FAIL_OPEN to "true"
 * restores the old behaviour (a costly path proceeds unmetered when its
 * limiter is gone). Exists so an operator can choose availability over cost
 * deliberately, in a diff, rather than by deleting a binding.
 */
function failOpenAllowed(env) {
  return String(env?.RATE_LIMIT_FAIL_OPEN || '').toLowerCase() === 'true';
}

/**
 * Address-wide backstop for the per-participant paths.
 *
 * A participant id is minted in the browser, so a caller who rotates the
 * X-BillTap-Participant header gets a fresh per-participant bucket on every
 * request. This second check counts the same requests against the caller's
 * address, through API_RATE_LIMITER_ADDRESS, whose ceiling is set high enough
 * for a full restaurant on one Wi-Fi network (see wrangler.jsonc). Rotating
 * the header no longer escapes it.
 *
 * These paths are database reads, not spending, so a missing or failing
 * backstop is logged and the request proceeds.
 */
async function addressBackstop(request, env, path) {
  if (!PER_PARTICIPANT.has(path)) return true;
  const limiter = env?.API_RATE_LIMITER_ADDRESS;
  if (!limiter) return true;
  try {
    const { success } = await limiter.limit({ key: `a:${clientKey(request)}` });
    return success;
  } catch (error) {
    console.error('address backstop failed, allowing request:', error?.message);
    return true;
  }
}

/**
 * Returns a Response when the request must not proceed, or null to proceed.
 *
 * Two policies, by what a request costs:
 *
 *   Ordinary paths fail OPEN. Being unable to check a limit is not a reason
 *   to refuse a diner a read.
 *
 *   Costly paths (COSTLY: model calls, SMS, email, uploads) fail CLOSED with a
 *   503. A missing or broken limiter in front of a public endpoint that spends
 *   money is an open tap on the provider bill. The independent audit of
 *   November 2026 asked for exactly this split.
 */
export async function rateLimit(request, env, path) {
  if (!isLimited(path)) return null;

  // Only a POST to a costly path can spend: every costly route answers any
  // other method with 405 before doing anything. So only a POST fails closed;
  // a stray GET still reaches its route and gets the right status.
  const costly = COSTLY.has(path) && request.method === 'POST';
  const limiter = limiterFor(env, path);
  // Still metered, by the 60-a-minute read bucket, but the 10-a-minute ceiling
  // on money paths is gone and nothing else would say so.
  if (costly && limiter && !env?.API_RATE_LIMITER_COSTLY) {
    await raiseAlarm(env, {
      alarm: 'rate_limiter_costly_binding_missing',
      key: path,
      severity: 'warning',
      effect: 'costly request metered by API_RATE_LIMITER instead — add API_RATE_LIMITER_COSTLY in wrangler.jsonc',
    });
  }
  if (!limiter) {
    const failOpen = !costly || failOpenAllowed(env);
    // Logged and sent to Sentry (worker/lib/alarm.js): a protection that is
    // off has to reach a person, not just a log.
    await raiseAlarm(env, {
      alarm: 'rate_limiter_binding_missing',
      key: path,
      severity: costly ? 'critical' : 'warning',
      effect: failOpen
        ? 'request allowed unmetered — check the bindings in wrangler.jsonc'
        : 'costly request refused (fail closed) — check the bindings in wrangler.jsonc',
    });
    return failOpen ? null : meteringUnavailable();
  }

  try {
    const { success } = await limiter.limit({ key: limitKey(request, path) });
    if (success && await addressBackstop(request, env, path)) return null;
  } catch (error) {
    const failOpen = !costly || failOpenAllowed(env);
    await raiseAlarm(env, {
      alarm: 'rate_limiter_error',
      key: path,
      severity: costly ? 'critical' : 'warning',
      message: error?.message,
      effect: failOpen ? 'request allowed unmetered' : 'costly request refused (fail closed)',
    });
    return failOpen ? null : meteringUnavailable();
  }

  return new Response(
    JSON.stringify({ error: 'Too many requests. Please wait a moment and try again.' }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        // A real number, so a client can back off rather than hammer.
        'Retry-After': '60',
      },
    },
  );
}

export { LIMITED, LIMITED_PATTERNS, PER_PARTICIPANT, COSTLY, limitKey, limiterFor };
