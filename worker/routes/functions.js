/**
 * POST /api/fn/<name> — the Base44 functions, running here instead.
 *
 * Base44 blocks backend functions on this app's plan: every invoke answers
 * "Functions are blocked - app owner lacks backend functions capability". That
 * covers creating a split, joining one, verifying a QR, marking paid — so the
 * product could not perform a single core action while the marketing pages
 * rendered perfectly, because those are prerendered and touch no API.
 *
 * The bodies here are ports of base44/functions/<name>/entry.ts. Those files
 * stay in the repo: they are the reference, they still describe the intended
 * behaviour, and if the plan ever gains the capability they are what would run.
 * When you change behaviour, change both, or the next person will read the one
 * that is not executing.
 *
 * src/api/base44Client.js rewrites functions.invoke() to point at this route,
 * so every call site is unchanged and the SDK's { data } response shape is
 * preserved.
 */
import { audit as recordAudit } from '../lib/audit.js';
import { dataMisconfiguration } from '../lib/data.js';
import { AppError, errorResponse, requestId } from '../lib/errors.js';
import { financeHandlers } from './finance.js';
import { DEMO_HANDLERS } from './fn/demos.js';
import { FUNNEL_HANDLERS } from './fn/funnel.js';
import { GROUP_HISTORY_HANDLERS } from './fn/group-history.js';
import { GROUP_PUSH_HANDLERS } from './fn/group-push.js';
import { GROUP_REMINDER_HANDLERS } from './fn/group-reminders.js';
import { GROUP_HANDLERS } from './fn/groups.js';
import { HISTORY_HANDLERS } from './fn/history.js';
import { MY_DATA_HANDLERS } from './fn/my-data.js';
import { findOrAdoptRestaurant, ownerView } from './fn/restaurant-model.js';
import { RESTAURANT_HANDLERS } from './fn/restaurants.js';
import { ROOM_HANDLERS } from './fn/rooms.js';
import { SPLIT_HANDLERS } from './fn/splits.js';

const HANDLERS = {
  ...SPLIT_HANDLERS,
  ...RESTAURANT_HANDLERS,
  ...DEMO_HANDLERS,
  ...ROOM_HANDLERS,
  ...GROUP_HANDLERS,
  ...GROUP_REMINDER_HANDLERS,
  ...GROUP_HISTORY_HANDLERS,
  ...GROUP_PUSH_HANDLERS,
  ...HISTORY_HANDLERS,
  ...MY_DATA_HANDLERS,
  ...FUNNEL_HANDLERS,
};


// Financial Intelligence (worker/routes/finance.js). Merged in rather than
// written inline so this file does not grow another thousand lines, and handed
// the ownership lookup so both modules resolve "whose restaurant" identically.
Object.assign(HANDLERS, financeHandlers({ findOrAdoptRestaurant, ownerView }));

export async function onRequestPost({ request, env, ctx, name }) {
  // Minted before anything can fail, so even a rejected body carries one. The
  // caller is shown this and the log line and the audit row both carry it, so
  // "it said error, request 4f2a91" is one query rather than a conversation.
  const id = requestId();
  const route = `fn/${name}`;

  // Own properties only: 'constructor' and friends are not handlers.
  const handler = Object.hasOwn(HANDLERS, name) ? HANDLERS[name] : undefined;
  if (!handler) {
    return errorResponse(new AppError('unknown_function', `Unknown function: ${name}`, 404), { id, route, env, ctx, request });
  }

  // Which database this Worker talks to is a binding, not an import — see
  // worker/lib/data.js. An unrecognised value throws here rather than falling
  // back, so a typo in the cutover surfaces on the first request instead of
  // quietly leaving the app on the old database.
  let missing;
  try {
    missing = dataMisconfiguration(env);
  } catch (error) {
    return errorResponse(
      new AppError('misconfigured', 'Service misconfigured', 500, { detail: error.message }),
      { id, route, env, ctx, request },
    );
  }
  if (missing) {
    return errorResponse(
      new AppError('misconfigured', 'Service misconfigured', 500, { detail: missing }),
      { id, route, env, ctx, request },
    );
  }

  /**
   * A ceiling on the body, before anything reads it.
   *
   * `request.text()` was unbounded. Nothing here needs a large body — the
   * biggest legitimate one is a 50-item receipt with participants, a few tens
   * of kilobytes — but an anonymous caller could hand this endpoint tens of
   * megabytes and the Worker would buffer all of it and then JSON.parse it,
   * inside a 128 MB isolate, before a single validation ran. That is a cheap
   * way to burn CPU and memory on an endpoint that takes no credentials, and
   * three of the fourteen functions here are reachable without any.
   *
   * 256 KB is roughly ten times the largest real payload. Checked against the
   * declared length first so an oversized request is refused without reading
   * it, and against the actual text too, because Content-Length is the
   * client's claim and a chunked body carries none at all.
   */
  //
  // The one exception is a financial document upload: an 8 MB PDF is ~11 MB
  // once base64'd into JSON. It is signed-in only and on the costly rate limit,
  // and the handler re-checks the decoded size against MAX_UPLOAD_BYTES.
  //
  // And a group receipt photo: up to 1.5 MB decoded, ~2 MB as base64. Editors
  // only, metered as costly, and re-checked after decoding (group-history.js).
  const MAX_BODY_BYTES = name === 'uploadFinancialDocument' ? 12 * 1024 * 1024
    : name === 'attachGroupReceipt' ? 2_100_000
      : 256 * 1024;
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return errorResponse(
      new AppError('body_too_large', 'That request is too large.', 413),
      { id, route, env, ctx, request },
    );
  }

  let body = {};
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return errorResponse(
        new AppError('body_too_large', 'That request is too large.', 413),
        { id, route, env, ctx, request, requestBody: body },
      );
    }
    if (raw) body = JSON.parse(raw);
  } catch {
    return errorResponse(new AppError('invalid_json', 'Invalid JSON', 400), { id, route, env, ctx, request, requestBody: body });
  }

  // A JSON body that is not an object indexes nothing. Every handler destructures
  // fields off `body`, and `null` — valid JSON — makes each of them throw a
  // TypeError that surfaces as a 500 for what is plainly a bad request.
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return errorResponse(
      new AppError('invalid_json', 'Expected a JSON object', 400),
      { id, route, env, ctx, request, requestBody: body },
    );
  }

  /**
   * Recording an action, bound to this request.
   *
   * Handed to handlers rather than imported by them so the request id and the
   * request itself cannot be forgotten at a call site — the two fields that
   * make a row traceable are the two most easily left out.
   */
  const record = (entry) => recordAudit(env, ctx, { ...entry, request, requestId: id });

  try {
    // Work a handler may finish after answering (push notifications), so the
    // person saving an expense never waits on someone else's phone.
    const waitUntil = typeof ctx?.waitUntil === 'function' ? (p) => ctx.waitUntil(p) : null;
    const response = await handler({ request, env, body, audit: record, requestId: id, waitUntil });
    // On every response, not just failures. A support conversation usually
    // starts with something that succeeded and should not have.
    const headers = new Headers(response.headers);
    headers.set('X-Request-Id', id);
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    // The function name is in `route`, because these all answer on one path and
    // an unlabelled stack says nothing about which of the thirteen failed.
    return errorResponse(error, { id, route, env, ctx, request, requestBody: body });
  }
}

export { HANDLERS };

// Moved to worker/routes/fn/ (plan step 4.1); still exported from here so
// every existing import keeps working.
export { resolvePartyLimit, PATCH_ATTEMPTS } from './fn/session-model.js';
export { DEFAULT_RATING_THRESHOLD, ratingThreshold, SERVICE_STYLES, DEFAULT_SERVICE_STYLE, serviceStyle, slugify, isGoogleReviewUrl, restaurantPatch, ownerView, ROOM_HEADER } from './fn/restaurant-model.js';
export { demoTtlHours, demoRooms, demoOperators, isDemoOperator, demoName } from './fn/demo-model.js';
