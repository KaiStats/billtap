/**
 * Demo pages: lifetimes, names, slugs and the view a salesperson sees.
 *
 * Split out of worker/routes/functions.js (November 2026, plan step 4.1).
 * The code moved verbatim; worker/routes/functions.js still routes every call
 * and re-exports what it exported before.
 */

/**
 * How long a demo page lives.
 *
 * ── Back to a day, deliberately ─────────────────────────────────────────────
 *
 * This was briefly a week, on the argument that "let me show my partner" is
 * the commonest good outcome at a door and the partner is in on Tuesday. That
 * is true, and it is not worth what it costs.
 *
 * What it costs is a standing list of live public pages carrying the names of
 * businesses that agreed to nothing. Every day of life is another day each of
 * those pages can be found, indexed, or stumbled on by the owner whose name is
 * on it — and seven of them at a time rather than one. The original note here
 * had it right: a page carrying a stranger's business name that outlives the
 * conversation it was made for is not a demo any more.
 *
 * The Tuesday case does not need a longer default, because it now has an
 * explicit answer. extendDemoRestaurant pushes a live demo's clock out on
 * demand, without changing its slug, so the operator extends the one demo a
 * prospect actually asked to keep. That is strictly better than extending
 * every demo he has ever made on the chance that one of them mattered: the
 * pages that no one asked about expire tonight, which is the whole point.
 */
const DEMO_HOURS_DEFAULT = 24;

/** Floor on a configured DEMO_TTL_HOURS. Below this it is not a demo window. */
const DEMO_HOURS_MIN = 1;

/** Ceiling on a configured DEMO_TTL_HOURS. Above this it is not a demo any more. */
const DEMO_HOURS_MAX = 720;

/**
 * How many hours a demo lives, from env, clamped and never throwing.
 *
 * This runs mid-sales-call. A bad or absent DEMO_TTL_HOURS binding must
 * produce a sane demo, not a 500 in front of a prospect — so unset, empty,
 * non-numeric, zero and negative all fall back to the default rather than
 * erroring.
 */
export function demoTtlHours(env) {
  const raw = env?.DEMO_TTL_HOURS;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return DEMO_HOURS_DEFAULT;
  return Math.min(DEMO_HOURS_MAX, Math.max(DEMO_HOURS_MIN, n));
}

/** Longest restaurant name a demo will accept. Plenty for any real sign. */
const DEMO_NAME_MAX = 120;

/** A multi-room demo: one page per room, at most this many in one go. */
const DEMO_ROOMS_MAX = 5;

/** Rooms an owner can add online; more by email. */
export const MAX_ROOMS = 10;

/**
 * Room names for a multi-room demo, trimmed and de-duplicated, or an error.
 * Empty means a single-room demo, exactly as before.
 */
export function demoRooms(value) {
  if (value === undefined || value === null) return { rooms: [] };
  if (!Array.isArray(value)) return { error: 'Rooms must be a list.' };
  const rooms = [...new Set(value.map((r) => (typeof r === 'string' ? r.trim() : '')).filter(Boolean))];
  if (rooms.length > DEMO_ROOMS_MAX) return { error: `Up to ${DEMO_ROOMS_MAX} rooms per demo.` };
  return { rooms };
}

/**
 * The addresses allowed to stand up a page in a stranger's name.
 *
 * ── The one thing in this file that fails closed ────────────────────────────
 *
 * Every other ambiguity in this codebase resolves to "serve" — shared/
 * entitlement.js says so at length, and it is right, because wrongly refusing a
 * paying restaurant takes away something they bought while wrongly serving an
 * unpaid one costs a month of margin and is recoverable by asking.
 *
 * This is the same reasoning pointed the other way. What a mistake here costs
 * is not margin: it is any signed-up user being able to publish a live public
 * page bearing a real business's name, on our domain, without that business
 * hearing about it. There is no version of that which is recoverable by
 * asking. So an absent or empty DEMO_OPERATOR_EMAILS denies everybody,
 * including whoever is reading this — a misconfigured deploy costs one evening
 * of demos, and the failure it prevents costs somebody else's name.
 *
 * Compared case-insensitively because an email address is, and because the
 * address in the allowlist is typed into a secret by hand while the one in the
 * session comes from whatever the operator typed at sign-in.
 */
export function demoOperators(env) {
  return new Set(
    String(env?.DEMO_OPERATOR_EMAILS || '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Whether this signed-in user may create demos. Absent allowlist means no. */
export function isDemoOperator(env, user) {
  const allowed = demoOperators(env);
  if (!allowed.size) return false;
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  return Boolean(email) && allowed.has(email);
}

/**
 * The alphabet a demo slug is drawn from.
 *
 * No vowels, so a random draw cannot land on a word — a slug that accidentally
 * spells something is printed on a QR card and read aloud across a table, and
 * the failure mode there is not funny. No `l` either, for the mundane reason
 * that `l` and `1` are the same sound down a phone and the same shape in most
 * of the fonts this ends up in; the slug has to survive being dictated when the
 * QR does not scan.
 *
 * Thirty characters, which is not a power of two — see the rejection in
 * randomTail() for why that is handled rather than ignored.
 */
const DEMO_ALPHABET = '0123456789bcdfghjkmnpqrstvwxyz';

/**
 * `length` characters of real randomness.
 *
 * crypto.getRandomValues, which the Workers runtime provides. Rejection
 * sampling rather than a bare `% 30`: the low six values of a byte would come
 * up fractionally more often than the rest, which is not an attack on anything
 * at this size but is free to avoid and would be embarrassing to explain.
 */
function randomTail(length) {
  const out = [];
  // A generous buffer, so the common case is one call into the CSPRNG rather
  // than one per character.
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const byte of bytes) {
      if (byte >= 240) continue; // 240 = 8 * 30; anything above biases the draw
      out.push(DEMO_ALPHABET[byte % DEMO_ALPHABET.length]);
      if (out.length === length) break;
    }
  }
  return out.join('');
}

/**
 * Up to two letters off the front of the name, purely so the slug can be told
 * apart from the other three on the operator's screen.
 *
 * Cosmetic, and the comment on demoSlug() explains why it is allowed to be
 * derived from the name at all when the rest of the slug must not be.
 */
function demoInitials(name) {
  const letters = String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0]);
  // `d` for demo when the name yields no ascii at all — 北京烤鸭 has no
  // initials, and a leading hyphen is not a slug.
  return letters.slice(0, 2).join('') || 'd';
}

/**
 * A slug for a demo page: unguessable, and not the restaurant's name.
 *
 * ── Why not slugify(name) ───────────────────────────────────────────────────
 *
 * `/r/herb-and-rye` is a URL the owner could type on a hunch, and a competitor
 * could stumble onto, and either would reasonably read it as BillTap having
 * launched something on that restaurant's behalf. We have not: nobody there
 * agreed to anything, the page exists because somebody is being shown a
 * product, and it is gone in a day. A guessable address turns a sales demo into
 * a claim about a business we do not represent.
 *
 * `/r/hr-a7f3kq` makes no such claim. It is not discoverable, it cannot be
 * arrived at by guessing, and the two letters at the front carry no more
 * information than the operator's own screen already shows him. All of the
 * entropy is in the tail, which is where the property lives.
 *
 * ── Reserved paths ──────────────────────────────────────────────────────────
 *
 * There is no reserved-slug list in this repo, and after looking for one: there
 * is nothing for a slug to reserve against. Slugs live under `/r/<slug>`, a
 * namespace of its own — SPA_ROUTES in worker/index.js is a list of top-level
 * paths and `/r/new` cannot collide with `/new`. The collision that can happen
 * is with another restaurant's slug, and that is what the loop below checks.
 *
 * ── Why the check, given the entropy ────────────────────────────────────────
 *
 * Thirty to the sixth is about seven hundred million, so a collision is not a
 * thing that happens. It is checked anyway because the cost is one indexed read
 * and the failure it prevents is two restaurants sharing a slug — which is the
 * failure reserveSlug() above is entirely about, and it is worse here: the
 * loser would be a real restaurant whose table tents start resolving to a demo.
 */
export async function demoSlug(svc, name, { attempts = 5 } = {}) {
  const prefix = demoInitials(name);
  for (let n = 0; n < attempts; n += 1) {
    const candidate = `${prefix}-${randomTail(6)}`;
    const taken = await svc.entity('Restaurant').filter({ slug: candidate });
    if (!taken.length) return candidate;
  }
  return null;
}

/**
 * The name, trimmed and checked, or an error to hand back.
 *
 * Control characters are refused rather than stripped. This string is rendered
 * on a public page, put in an audit row, and read back to the operator to
 * confirm he typed the right thing — a name that silently becomes a different
 * name on the way in is the one shape of bug he cannot catch by looking at the
 * screen, because the screen is showing him what we stored.
 */
export function demoName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return { error: 'Type the restaurant name.' };
  if (name.length > DEMO_NAME_MAX) return { error: `Keep the name under ${DEMO_NAME_MAX} characters.` };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return { error: "That name has characters we can't put on a page." };
  return { name };
}

/** What the /new screen is told about a demo it just made, or already had. */
export function demoView(r, origin) {
  return {
    slug: r.slug,
    name: r.name ?? '',
    url: `${origin}/r/${r.slug}`,
    expires_at: r.demo_expires_at ?? null,
  };
}
