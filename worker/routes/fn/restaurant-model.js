/**
 * Restaurants: settings and their validation, slugs, the owner view, and
 * which restaurant a signed-in owner is acting on.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */
import { ACTIONS } from '../../lib/audit.js';
import { EMAIL_RE, NO_AUDIT, clean } from './shared.js';

/**
 * At or below how many stars the operator gets paged.
 *
 * This number decides one thing: whether a guest is asked what went wrong, and
 * whether that pages the manager while the guest is still in the building. It
 * does not decide whether they are shown the Google link. Every guest is shown
 * the Google link.
 *
 * It briefly meant the other thing. `routed_to_google` used to be stored as
 * `stars > threshold` and RatingCapture used the same comparison to decide
 * whether the Google button existed at all, so raising this to four was raising
 * the bar a guest had to clear before they were allowed to review the place in
 * public. That is review gating: soliciting reviews only from the guests you
 * expect to like you. The FTC's rule on consumer reviews treats suppressing
 * solicited negative reviews as a deceptive practice, and Google's own policy
 * calls it out by name and removes the reviews it catches — including, in
 * practice, the good ones sitting next to them.
 *
 * It also cost volume, which is the thing the restaurant is actually buying. A
 * four-star guest is a happy guest who would have written something warm, and
 * at a threshold of four they were never asked.
 *
 * So: back to three, and back to meaning what the settings screen has always
 * called it — "alert me at or below". Changing it means changing it in four
 * places at once: here, the client fallback in src/components/RatingCapture.jsx,
 * the dashboard form's initial state, and the column default in the schema. The
 * server and the client disagreeing about this is an operator not being paged
 * about a complaint the app showed the guest making.
 */
export const DEFAULT_RATING_THRESHOLD = 3;

/**
 * The threshold a stored row actually means, as a number.
 *
 * One function because there were two readings of the same column and they did
 * not agree. `ownerView` coerced, on the grounds that `rating_threshold` is
 * `numeric` and a driver is entitled to hand that back as a string; the read in
 * submitGuestRating tested `Number.isFinite` on the raw value, which is false
 * for the string "3" — so the same row could be a three on the settings screen
 * and a four to the code deciding whether to page anyone.
 *
 * That is the precise divergence every comment in this file says must not
 * exist: an operator never paged about a complaint the app showed the guest
 * making. Whether any driver in this stack really does stringify a numeric is
 * beside the point — one of the two readings was wrong about it, and a single
 * function cannot be wrong in two directions at once.
 *
 * Null, undefined and empty are the default. Anything that will not coerce to a
 * finite number is the default too, rather than NaN — `stars <= NaN` is false
 * for every rating, which would page nobody about anything and look like a
 * quiet night.
 */
export function ratingThreshold(value) {
  // Numbers and strings only, and `Number()` after that rather than around it.
  // `Number([])` is 0 and `Number(' ')` is 0, both finite, and zero is the one
  // value that must never be arrived at by accident: the alert fires on
  // `stars <= threshold`, so a zero means a one-star guest walks out without
  // the manager ever hearing about it — the exact page this product is sold on.
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return DEFAULT_RATING_THRESHOLD;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : DEFAULT_RATING_THRESHOLD;
  }
  if (typeof value !== 'number') return DEFAULT_RATING_THRESHOLD;
  return Number.isFinite(value) ? value : DEFAULT_RATING_THRESHOLD;
}

/**
 * The two rooms this product knows how to be in.
 *
 * 'table'   — a check arrives at the end. Paying and finishing are the same
 *             moment, so the rating hangs off "I've paid" and always has.
 * 'counter' — the money is taken before the food. Paying happens *before the
 *             first bite*, so that same trigger would be asking a guest to
 *             rate a meal they have not eaten.
 *
 * Exported because the client renders off it, the settings form writes it, and
 * a third spelling invented in any one of those places is a guest shown a
 * screen no branch knows about. See migration 0026.
 */
export const SERVICE_STYLES = new Set(['table', 'counter']);

/** The default when a row predates the column, or carries something odd. */
export const DEFAULT_SERVICE_STYLE = 'table';

/**
 * The style a stored row actually means.
 *
 * One reading, for the reason ratingThreshold() is one: the guest's screen and
 * the operator's settings form both ask this question, and a row that reads
 * 'counter' on one and 'table' on the other is an operator printing a sticker
 * for a screen their guests will never see.
 *
 * Anything unrecognised — null on a row written before 0026, a value from a
 * database that skipped the check constraint — is 'table'. That is the
 * conservative direction: the split flow stays reachable and a tent already on
 * a table keeps working. The opposite default would silently hide the split
 * button from every restaurant that has one printed.
 */
export function serviceStyle(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SERVICE_STYLES.has(raw) ? raw : DEFAULT_SERVICE_STYLE;
}

/** Days of trial a new restaurant starts with. Matches the copy on the form. */
export const TRIAL_DAYS = 30;

/**
 * A url-safe name for the table tents.
 *
 * Apostrophes are removed rather than replaced. Every other punctuation mark
 * becomes a hyphen, which is right for "Fish & Chips" — but `Harry's` under that
 * rule is `harry-s`, and this string is printed on a card, read aloud down a
 * phone, and typed by hand when the QR does not scan. `harrys` is the name;
 * `harry-s` is a bug someone has to live with in print.
 *
 * Accents are folded for the same reason: `Café` becomes `cafe` rather than
 * `caf`, which is what dropping non-ascii would have produced.
 */
export function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2018\u2019`\u00b4]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/**
 * Where a Google review link is allowed to land — host *and* path.
 *
 * RatingCapture.jsx calls `window.open` on this value, on a guest's phone,
 * moments after they scanned a QR code off a table. Unrestricted, the field is
 * a redirect to anywhere handed to strangers under the restaurant's name — and
 * it is reachable by any operator, and by anyone who claimed a restaurant
 * through the email trigger in supabase/migrations/0003. "Only an operator can
 * set it" is not a control when claiming a restaurant is an email away.
 *
 * ── Why the host alone is not the check ─────────────────────────────────────
 *
 * The first version of this allowed any path on any Google host, which let the
 * whole control be walked around without leaving Google:
 *
 *   https://www.google.com/url?q=https://evil.example  — Google's own
 *     off-site redirector. On an allowed host, and it goes anywhere.
 *   https://goo.gl/AbCdEf — a general-purpose shortener, not a Maps one. The
 *     destination is whatever the person who minted it chose.
 *
 * So `goo.gl` is gone (Google stopped serving those links in 2025 in any case)
 * and every remaining host carries a path rule. The property being enforced is
 * not "this is a Google domain" — it is "this lands on a Google review or Maps
 * page", which is the only thing a guest tapping "Leave a review" consented to.
 *
 * `maps.app.goo.gl` stays: those are minted by Google's own Maps share sheet
 * and resolve into Maps, so the destination space is not caller-chosen the way
 * a goo.gl short link's is. `business.google.com` is gone too — it is the
 * operator's admin console, never somewhere to send a guest.
 *
 * The TLD pattern is tightened to com / <cc> / co.<cc> / com.<cc>, which is
 * where a "Write a review" link from a localised Maps ends up. The old
 * `[a-z]{2,3}` also matched things like google.zip and google.top.
 */
const GOOGLE_TLD = String.raw`(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})`;

const GOOGLE_LINK_RULES = [
  // Business Profile short links: g.page/r/<cid>/review, g.page/<name>/review.
  { host: /^(?:www\.)?g\.page$/, path: /^\/[\w-]+(?:\/[\w-]+)*\/?$/ },
  // Maps share links.
  { host: /^maps\.app\.goo\.gl$/, path: /^\/[\w-]+\/?$/ },
  // The "Write a review" form itself — the shape a place_id link takes.
  { host: /^search\.google\.com$/, path: /^\/local\/writereview\/?$/ },
  // Maps place pages on google.com and its country variants.
  { host: new RegExp(String.raw`^(?:www\.)?google\.${GOOGLE_TLD}$`), path: /^\/maps(?:\/|$)/ },
  // maps.google.<tld>, where the place is usually in the query string.
  { host: new RegExp(String.raw`^maps\.google\.${GOOGLE_TLD}$`), path: /^\/(?:maps(?:\/|$))?$/ },
];

/**
 * True for an https link that lands on a Google review or Maps page.
 *
 * Exported so the test can assert the refusals directly — the interesting
 * cases are all strings the endpoint must say no to, and reaching them through
 * an HTTP round trip would only obscure which one failed.
 */
export function isGoogleReviewUrl(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  // `https://google.com@evil.example/` parses with evil.example as the host and
  // google.com as a username. Refusing any userinfo at all is cheaper than
  // reasoning about it.
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  return GOOGLE_LINK_RULES.some((rule) => rule.host.test(host) && rule.path.test(path));
}

/**
 * The fields an operator may set on their own restaurant, and only those.
 *
 * One validator for both the create and the update path. Two would drift, and
 * the direction they drift in is predictable: the create path is written first,
 * the update path is written under time pressure later, and the field that ends
 * up unchecked is whichever one was added last.
 *
 * Everything else on the row is server-owned and silently ignored when sent:
 * `plan` and `trial_ends_at` are what the operator is being billed on,
 * the Stripe ids are what the billing routes match against, `owner_id` is the
 * answer to "whose restaurant is this", and the slug is on printed cards. A
 * request carrying any of them is not refused — a browser sending back the row
 * it was given should not fail — it just does not get to set them.
 *
 * @returns {{ error: string } | { patch: object, fields: string[] }}
 */
export function restaurantPatch(body, { creating = false } = {}) {
  const patch = {};
  const fields = [];
  const has = (key) => body?.[key] !== undefined && body?.[key] !== null;

  if (creating || has('name')) {
    const name = clean(body?.name, 80);
    if (!name) return { error: 'Give the restaurant a name.' };
    patch.name = name;
    fields.push('name');
  }

  if (has('google_review_url')) {
    const raw = clean(body.google_review_url, 500);
    if (!raw) {
      // An empty string is "clear it", which is a legitimate thing to want:
      // it puts the Google handoff back to disabled rather than pointing it
      // somewhere stale.
      patch.google_review_url = null;
    } else if (!isGoogleReviewUrl(raw)) {
      return {
        error: 'That has to be an https link to Google — the "Share review form" '
          + 'link from your Google Business profile, which looks like https://g.page/r/…/review.',
      };
    } else {
      patch.google_review_url = raw;
    }
    fields.push('google_review_url');
  }

  if (has('alert_email')) {
    const email = clean(body.alert_email, 200).toLowerCase();
    if (email && !EMAIL_RE.test(email)) return { error: "That alert email doesn't look right." };
    patch.alert_email = email || null;
    fields.push('alert_email');
  }

  if (has('alert_phone')) {
    const phone = clean(body.alert_phone, 32);
    // Digits and the punctuation people write phone numbers with. Loose enough
    // for an international number, tight enough that the field is not a free
    // text column on a row the alert path reads.
    if (phone && !/^\+?[\d\s().-]{7,32}$/.test(phone)) {
      return { error: "That phone number doesn't look right." };
    }
    patch.alert_phone = phone || null;
    fields.push('alert_phone');
  }

  /**
   * What their Google listing says today.
   *
   * Two fields, one meaning: the count and the star average an operator (or,
   * later, the Google Business Profile API) reads off their listing. The
   * baseline is NOT settable from here — see saveMyRestaurant, which fills it
   * from the first reading and then never moves it. Letting a caller write the
   * baseline would let them rewrite history and report a lift that did not
   * happen.
   *
   * Bounds match the column constraints in migration 0025. These are typed by
   * hand, and a rating of 45 would render as a lift no restaurant has had.
   */
  if (has('google_review_count')) {
    const count = Number(body.google_review_count);
    if (!Number.isInteger(count) || count < 0 || count > 1000000) {
      return { error: "That review count doesn't look right." };
    }
    patch.google_review_count = count;
    fields.push('google_review_count');
  }

  if (has('google_rating')) {
    const stars = Number(body.google_rating);
    if (!Number.isFinite(stars) || stars < 0 || stars > 5) {
      return { error: 'A Google rating has to be between 0 and 5.' };
    }
    // One decimal, which is all Google shows and all the column stores.
    patch.google_rating = Math.round(stars * 10) / 10;
    fields.push('google_rating');
  }

  if (has('rating_threshold')) {
    const threshold = Number(body.rating_threshold);
    // One to four, matching the form. Five would page the operator about every
    // rating they ever get, raves included, which is the alert trained out of
    // usefulness rather than configured — and a value the dashboard cannot
    // produce should not arrive by another door.
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 4) {
      return { error: 'Alert threshold must be between 1 and 4 stars.' };
    }
    patch.rating_threshold = threshold;
    fields.push('rating_threshold');
  }

  /**
   * Whether this room presents a check, or takes the money at a counter first.
   *
   * A closed set, like `kind` on a session and for the same reason: this
   * decides which screen a guest is shown, and a value no branch renders is a
   * guest staring at a blank card holding somebody else's phone. Anything
   * unrecognised is refused rather than defaulted, because unlike `kind` this
   * one is only ever sent by our own settings form — a body carrying something
   * else is a bug worth surfacing, not a legacy caller worth tolerating.
   *
   * See migration 0026 for why it exists at all. The short version: at a
   * pay-first counter, "you have paid" happens before the first bite, so the
   * moment this product hangs everything off does not mean there what it means
   * in a dining room.
   */
  if (has('service_style')) {
    const style = clean(body.service_style, 16).toLowerCase();
    if (!SERVICE_STYLES.has(style)) {
      return { error: 'Service style has to be either table or counter.' };
    }
    patch.service_style = style;
    fields.push('service_style');
  }

  return { patch, fields };
}

/**
 * The operator's own view of their restaurant.
 *
 * An allow-list rather than a spread, for the same reason getPublicRestaurant
 * is one: this row also holds `owner_id`, `legacy_owner_id` and the two Stripe
 * ids. The operator is entitled to more of their row than a guest is, and still
 * not to those — a Stripe subscription id in a browser is a support call away
 * from being pasted into a chat window.
 */
export function ownerView(r) {
  return {
    id: r.id,
    name: r.name ?? '',
    slug: r.slug,
    google_review_url: r.google_review_url ?? null,
    alert_email: r.alert_email ?? null,
    alert_phone: r.alert_phone ?? null,
    rating_threshold: ratingThreshold(r.rating_threshold),
    // Which of the two rooms this is, so the dashboard prints the right QR and
    // the settings form opens on what is actually stored. Through the same
    // function the guest's screen reads it with — see serviceStyle().
    service_style: serviceStyle(r.service_style),
    plan: r.plan ?? 'trial',
    trial_ends_at: r.trial_ends_at ?? null,
    current_period_end: r.current_period_end ?? null,
    // Read-only from here — restaurantPatch's allow-list never lets a caller
    // set it. Exposed so src/lib/plan.js can describe the row honestly rather
    // than reading a stale trial_ends_at as "Trial ended" on a row that is
    // being served regardless. See migration 0023.
    reference_account: !!r.reference_account,
    // Which modules are switched on (migration 0028). Missing on rows read
    // before that migration ran, which means Guest Recovery only.
    modules: Array.isArray(r.modules) ? r.modules : ['guest_recovery'],
    // The main restaurant this room is billed on, or null for a main one.
    parent_restaurant_id: r.parent_restaurant_id ?? null,
    /**
     * The review lift, both ends of it.
     *
     * The operator's own numbers, so there is nothing sensitive here — but
     * they are on the allow-list explicitly rather than by a spread, like
     * everything else on this row. The dashboard needs both the current
     * reading and the baseline to show a delta at all, and `_at` so it can
     * say how old a hand-entered figure is rather than implying it is live.
     */
    google_review_count: r.google_review_count ?? null,
    google_rating: r.google_rating ?? null,
    google_reviews_at: r.google_reviews_at ?? null,
    google_review_count_start: r.google_review_count_start ?? null,
    google_rating_start: r.google_rating_start ?? null,
    google_baseline_at: r.google_baseline_at ?? null,
  };
}

/**
 * A slug nobody else holds, or null.
 *
 * Checked as service role against every restaurant, not through the caller's
 * own view. An owner-scoped read would find only their own rows, so every other
 * restaurant's slug would come back free — and two restaurants sharing a slug
 * means one of them has table tents pointing at the other's listing.
 *
 * The check is not the guarantee — the unique index on `restaurants.slug` is.
 * Two operators creating the same name in the same second can both be told a
 * slug is free, and the second insert then fails and surfaces as a 500 they
 * retry, at which point the slug really is taken and they get the suffix. That
 * is the right way round: the loser of the race sees an error and tries again,
 * rather than both of them succeeding and one restaurant's printed cards
 * resolving to the other's page.
 */
export async function reserveSlug(svc, name) {
  const base = slugify(name);
  // A name that survives slugify as nothing — 北京烤鸭, or a name that is all
  // punctuation — used to fall back to the bare word `restaurant`, which hands
  // the first such operator /r/restaurant and the second /r/restaurant-2. The
  // first is worse than the second: it reads like a placeholder somebody forgot
  // to fill in, and it is claimed first-come by whoever signs up earliest.
  //
  // A random tail is not a good slug either — nothing here can make one out of
  // a name with no ascii in it. It is only the honest version: unmistakably
  // machine-assigned, so the operator asks for a real one instead of printing
  // it on a table tent believing we chose it. Giving them a way to choose is
  // the actual fix and it is a product decision, not a rename in this function.
  const candidates = [];
  if (base) {
    candidates.push(base);
    for (let n = 2; n <= 9; n += 1) candidates.push(`${base.slice(0, 37)}-${n}`);
    // A short random tail after the numbered ones, so a popular name does not
    // depend on nine sequential round trips being enough.
    for (let n = 0; n < 3; n += 1) {
      candidates.push(`${base.slice(0, 35)}-${crypto.randomUUID().slice(0, 4)}`);
    }
  } else {
    // Never the bare word, and never a leading hyphen either — `-a1b2` is what
    // the numbered branch produces when base is empty.
    for (let n = 0; n < 4; n += 1) {
      candidates.push(`restaurant-${crypto.randomUUID().slice(0, 6)}`);
    }
  }

  for (const candidate of candidates) {
    const taken = await svc.entity('Restaurant').filter({ slug: candidate });
    if (!taken.length) return candidate;
  }
  return null;
}

// ── Demo pages ──────────────────────────────────────────────────────────────

/**
 * The caller's restaurant: the one they own, or an unclaimed one that is
 * theirs by email and has been waiting for them.
 *
 * ── The failure this exists to stop ─────────────────────────────────────────
 *
 * Ownership is `owner_id`, and a row created by hand in SQL has none. The
 * trigger in migration 0003 is what normally fills it in, and it does not fire
 * here for two reasons at once: it only matches rows carrying a
 * `legacy_owner_id` (a hand-made row has none), and it only fires on INSERT
 * into auth.users (an operator who already has an account will never insert
 * again).
 *
 * Mariposa is both of those. Without this, its GM signs in, is shown the
 * *create* form because nothing matches his owner_id, types the name he already
 * has, and gets a second restaurant on `mariposa-2`. Every table tent already
 * printed points at `/r/mariposa` — the row he no longer owns — so his ratings
 * and his alerts go on landing there while his dashboard reads zero forever.
 * Nobody finds out from an error; they find out from a month of silence.
 *
 * ── Why claiming by email is not a new key to anything ──────────────────────
 *
 * This is the same trust model migration 0003 already documents and the same
 * one magic-link sign-in has by construction: whoever controls the inbox can
 * hold a session as that address regardless, so matching on it grants nothing
 * that was not already reachable. What changes here is only *when* it can
 * happen — at any sign-in rather than only at the first one.
 *
 * The blast radius is the same as 0003's, for the same reason: only a row with
 * `owner_id` null is adoptable, and every row this endpoint creates sets
 * `owner_id` at creation. A restaurant that has an owner cannot be taken from
 * them by anyone, through here or anywhere else.
 *
 * Both lookups resolve oldest-first. `filter()` sends no `order` unless asked
 * and PostgREST is under no obligation to be consistent without one, so an
 * operator who somehow has two rows should at least see the same one on every
 * request rather than flipping between them — which is the difference between
 * a duplicate that can be merged by hand and one whose dashboard changes
 * between refreshes.
 */
/** The header the dashboard sends to say which of the owner's rooms it is showing. */
export const ROOM_HEADER = 'x-billtap-room';

export async function findOrAdoptRestaurant(svc, user, audit = NO_AUDIT, request = null) {
  const owned = await svc.entity('Restaurant')
    .filter({ owner_id: user.id }, { order: 'created_date' });
  // Demo rows are owned by the operator who created them and carry his address,
  // so without this they are indistinguishable here from his own restaurant —
  // and this function is what three screens use to answer "which restaurant is
  // yours". The failure is quiet and it belongs to the person selling: he opens
  // the dashboard between calls and is shown a prospect's name, that prospect's
  // ratings averaged into his own, and a settings form that edits a page due to
  // be deleted tonight. Filtered here rather than at each of the three call
  // sites, because the fourth one added later would be the one that forgets.
  //
  // In the Worker rather than in the query: `demo` does not exist on the Base44
  // backend, and worker/lib/base44.js answers an operator it cannot express by
  // refusing. A filter shaped that way would work on Supabase and throw on the
  // rollback path.
  const real = owned.filter((row) => !row.demo);
  // A multi-room owner picks a room on the dashboard. Only rows this user
  // already owns can be picked, so the header can narrow the choice but never
  // widen it; an unknown or stale id falls back to the main restaurant.
  const picked = request?.headers?.get?.(ROOM_HEADER);
  if (picked) {
    const hit = real.find((row) => row.id === picked);
    if (hit) return hit;
  }
  // The main restaurant first: the one rooms hang off, not a room itself.
  const main = real.find((row) => !row.parent_restaurant_id) || real[0];
  if (main) return main;

  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email) return null;
  // Adoption hands over a restaurant's guests and settings on the strength of
  // an email match, so the address must be proven.
  //
  // Fails closed on Supabase. GoTrue serialises email_confirmed_at with
  // omitempty, so an unconfirmed user arrives with the key ABSENT rather than
  // null, and the `'email_confirmed_at' in user` test this used to be let
  // exactly those users through. Password sign-up is open to anybody holding
  // the anon key, which ships in the bundle, so "the UI only offers a magic
  // link" is not what stands between a stranger and a restaurant.
  //
  // The legacy backend's users never carried the field at all, so the old
  // shape is kept there and only there.
  const proven = Boolean(user.email_confirmed_at || user.confirmed_at);
  if (svc.queryOperators ? !proven : ('email_confirmed_at' in user && !user.email_confirmed_at)) return null;

  // Matched on the address in the database and narrowed to unclaimed here,
  // rather than sending `owner_id=is.null` — worker/lib/base44.js cannot
  // express an operator and refuses rather than silently answering with
  // everything, so a query shaped that way would work on Supabase and throw on
  // the other backend. The read is still one indexed lookup: the rows sharing
  // an alert_email are one restaurant's, not a table scan.
  //
  // `alert_email` is stored lowercased — restaurantPatch lowercases every write
  // and migration 0010 folded the rows that predate it — so this is an exact
  // match rather than a pattern, and no address containing a `%` or a `_` can
  // widen it.
  const sharing = await svc.entity('Restaurant').filter({ alert_email: email });
  const orphan = sharing
    // A demo row is never adoptable, however its owner_id came to be empty. It
    // carries the operator's own alert_email by design — see
    // createDemoRestaurant — so it is the row most likely to match here, and
    // adopting one would hand somebody a restaurant in a stranger's name and
    // then delete it out from under them the same night.
    .filter((row) => !row.demo)
    .filter((row) => row.owner_id === null || row.owner_id === undefined)
    .sort((a, b) => String(a.created_date ?? '').localeCompare(String(b.created_date ?? '')))[0];
  if (!orphan) return null;

  const claimed = await svc.entity('Restaurant').update(orphan.id, { owner_id: user.id });
  await audit({
    action: ACTIONS.RESTAURANT_CLAIMED,
    restaurantId: orphan.id,
    actorUserId: user.id,
    detail: { slug: orphan.slug },
  });
  return claimed || { ...orphan, owner_id: user.id };
}

// ── QR token signing ────────────────────────────────────────────────────────
//
// HMAC-SHA256 over "<session_id>.<expiry>", base64url. Same scheme as
// generateQRSignature/verifyQRToken so tokens minted before this port still
// verify — a token in a printed QR outlives the deploy that changed how it is
// checked.

/**
 * The main restaurant behind the one the owner is looking at: the room picked
 * in the switcher (X-BillTap-Room, owned rows only), its parent if it is a
 * room, else itself. Falls back to the first main restaurant. An owner can
 * have more than one main restaurant, so "the first one" alone attached rooms
 * and charges to the wrong restaurant.
 */
export function mainFor(owned, request) {
  const picked = request?.headers?.get?.(ROOM_HEADER);
  const row = (picked && owned.find((r) => r.id === picked)) || null;
  if (row && !row.parent_restaurant_id) return row;
  if (row) return owned.find((r) => r.id === row.parent_restaurant_id && !r.parent_restaurant_id) || null;
  return owned.find((r) => !r.parent_restaurant_id) || null;
}
