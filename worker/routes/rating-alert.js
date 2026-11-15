/**
 * POST /api/rating-alert
 *
 * Pages the operator the moment a guest leaves a low rating — usually while
 * that guest is still in the building, though not always: /r/<slug>/rate never
 * expires, so the same alert carries a scan made from home hours later, and
 * `onSite` below is what decides which of those two the copy may claim. Lookup
 * the rating by ID to validate ownership and fetch the restaurant's contact
 * info server-side, preventing spam.
 *
 * Requires: rating_id (UUID of the GuestRating record)
 * Bindings: BASE44_APP_ID (or VITE_BASE44_APP_ID) and BASE44_MASTER_KEY for the
 *           service-role lookups; POSTMARK_SERVER_TOKEN or RESEND_API_KEY;
 *           TWILIO_* for the SMS half.
 *
 * Both app-id names are accepted because this file documented BASE44_APP_ID and
 * read VITE_BASE44_APP_ID. Setting the documented one left every alert failing
 * with "Service misconfigured", and nothing surfaced it: RatingCapture fires
 * this best-effort and never checks the status, so a 500 is indistinguishable
 * from a delivered page. A silently dead low-rating alert is the entire B2B
 * product not working, so accept either name rather than make an operator guess.
 *
 * Never give the master key a VITE_ prefix. Vite inlines every VITE_* variable
 * into the client bundle at build time, so that would publish it.
 */
import { hasModule } from '../../shared/finance.js';
import { json, clean, esc, EMAIL_RE, sendEmail, sendSms } from '../lib/email.js';
// Same origin helper the ported functions use. This file previously hard-coded
// api.base44.com/v0, which 404s — every lookup here had been failing silently,
// because the caller fires this best-effort and never reads the response.
import { serviceRole } from '../lib/data.js';
import { supabaseUrl } from '../lib/db.js';
import { consumeDailyBudget } from '../lib/budget.js';
import { entitlement } from '../../shared/entitlement.js';
import { isIssue, issueLabel } from '../../shared/guest-recovery.js';
import { ratingThreshold } from './functions.js';

// Pages per restaurant per hour. A busy Saturday with a broken kitchen stays
// well under it; a script calling this endpoint for every slug does not.
export const ALERTS_PER_HOUR = 20;

const MAX_BODY_BYTES = 512;

export async function onRequestPost({ request, env }) {
  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: 'Payload too large' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const ratingId = body.rating_id;
  if (!ratingId || typeof ratingId !== 'string') {
    return json({ error: 'rating_id is required' }, 400);
  }

  try {
    // Through the data layer, so this follows DATA_BACKEND like everything
    // else. It used to build Base44 URLs by hand with the master key, which
    // meant the cutover to Supabase would have left it reading a database with
    // nothing in it — and because the caller fires this best-effort and never
    // reads the response, nobody would have found out. That is the exact
    // failure this file already had once: see the header of worker/lib/base44.js.
    let svc;
    try {
      svc = serviceRole(env);
    } catch (error) {
      // Name the missing binding. This is the only signal that exists, so a log
      // saying just "misconfigured" costs an operator the evening it takes to
      // work out which one.
      console.error(`rating-alert: cannot page the operator — ${error.message}`);
      return json({ error: 'Service misconfigured' }, 500);
    }

    const ratings = await svc.entity('GuestRating').filter({ id: ratingId });
    const rating = ratings[0];
    if (!rating) return json({ error: 'Rating not found' }, 404);

    /**
     * How many times this rating may still page somebody: at most twice, and
     * the second one has to earn it.
     *
     * ── Why twice ──────────────────────────────────────────────────────────
     *
     * It used to be once, fired only when a guest tapped "Send to the manager"
     * after writing something. Tapping one star and walking out paged nobody —
     * so the guest the product exists to catch, the one who leaves without a
     * word, was the only one the manager never heard about.
     *
     * Now the first page goes out the moment a low rating is recorded, before
     * anyone has typed anything, and a second follows if they go on to say what
     * happened.
     *
     * ── Why this is still a spend cap ──────────────────────────────────────
     *
     * `alerted_at` was never bookkeeping. This endpoint is unauthenticated by
     * necessity — the guest firing it has no account — so without a dedupe the
     * same rating_id can be replayed for as long as anyone cares to, and every
     * replay is another email and another SMS on accounts with no ceiling.
     *
     * The cap becomes two rather than one, and the second is not something a
     * caller can ask for: it is only available when the row itself has acquired
     * a comment it did not have when the first went out. No comment, no second
     * email, however many times the id is posted.
     */
    const firstSent = Boolean(rating?.alerted_at);
    const followUpSent = Boolean(rating?.comment_alerted_at);
    const hasComment = typeof rating?.comment === 'string' && rating.comment.trim().length > 0;
    const isFollowUp = firstSent;

    if (firstSent && (!hasComment || followUpSent)) {
      return json({ ok: true, already_alerted: true }, 200);
    }

    if (!rating || !rating.restaurant_id) {
      return json({ error: 'Invalid rating' }, 400);
    }

    const restaurants = await svc.entity('Restaurant').filter({ id: rating.restaurant_id });
    const restaurant = restaurants[0];
    if (!restaurant) {
      console.error(`rating-alert: restaurant ${rating.restaurant_id} not found`);
      return json({ error: 'Restaurant not found' }, 404);
    }
    if (!restaurant.alert_email) {
      return json({ error: 'Restaurant has no alert contact' }, 400);
    }

    /**
     * The paid half of this product, and the gate that makes it paid.
     *
     * Being paged about an unhappy guest before they reach Google is the thing
     * a restaurant is buying at $149 a month. Sending it to a restaurant whose
     * trial ended, or whose subscription was cancelled, is the reason nobody
     * had to renew.
     *
     * A 200, not an error. This endpoint is called by the guest's browser
     * moments after they rated, and a failure would surface on their screen as
     * something they did wrong. The rating itself is already stored — the row
     * is the restaurant's and is waiting for them when they pay.
     *
     * `alerted_at` is deliberately NOT stamped: this alert was never sent, and
     * marking it sent would mean it can never be delivered afterwards. An
     * operator who resubscribes should be able to see what they missed.
     */
    const access = entitlement(restaurant);
    if (!access.entitled) {
      console.log(JSON.stringify({
        at: new Date().toISOString(),
        job: 'rating-alert',
        skipped: 'not_entitled',
        restaurant_id: restaurant.id,
        state: access.state,
        reason: access.reason,
      }));
      return json({ ok: true, skipped: 'not_entitled' }, 200);
    }

    // A Financial Intelligence-only plan did not buy Guest Recovery, and the
    // alert is the core of what Guest Recovery sells.
    if (!hasModule(restaurant, 'guest_recovery')) {
      return json({ ok: true, skipped: 'module_off' }, 200);
    }

    const stars = Math.round(rating.stars);
    if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
      return json({ error: 'Invalid rating stars' }, 400);
    }

    /**
     * Which bill this was, so the manager can find the table.
     *
     * ── What the alert could not answer ────────────────────────────────────
     *
     * "Unhappy guest — still on site" and nothing else. The manager knows
     * somebody in the room is unhappy and has no way to tell which of forty
     * tables it is, which makes the one thing this product promises — reach
     * them before they leave — a walk around the room squinting at people.
     *
     * BillTap has no concept of a table: one QR goes on every tent in the
     * building, so nothing anywhere records where a guest sat. But
     * `guest_ratings.session_id` has always pointed at the actual bill, and
     * this endpoint has never read it. The check total is the thing that finds
     * the table — a manager types it into the POS and gets the ticket, which
     * knows both the table and the server.
     *
     * ── Why names are deliberately not in here ─────────────────────────────
     *
     * The participant list is right there and it is tempting. It stays out.
     * src/pages/Privacy.jsx publishes that guest display names are removed
     * thirty days after a session completes, and an email is somewhere that
     * promise cannot reach — a name mailed today is in an inbox forever. The
     * count is enough to recognise a table, and the total is what actually
     * identifies the ticket, so the names would be buying nothing at the price
     * of a published commitment.
     *
     * ── Failure posture ────────────────────────────────────────────────────
     *
     * Wrapped, and every field optional. This is decoration on the one
     * notification the restaurant is paying for; a session that was deleted,
     * a read that times out, or a rating submitted with no session at all must
     * cost the manager some detail, never the page itself.
     */
    // The client decides when to call; the server decides whether to page.
    // Without this, a direct call pages the owner about a five-star rating.
    if (stars > ratingThreshold(restaurant.rating_threshold)) {
      return json({ ok: true, skipped: 'above_threshold' }, 200);
    }

    // Follow-ups count too: each is a page. Two concurrent calls can still
    // both read 19 and both send; the overshoot is bounded by the per-IP
    // costly rate limit, so a reservation table is not worth its migration.
    if (svc.queryOperators) {
      try {
        const since = Date.now() - 60 * 60 * 1000;
        const sent = 0
          + await pagesSince(svc, restaurant.id, 'alerted_at', since)
          + await pagesSince(svc, restaurant.id, 'comment_alerted_at', since);
        if (sent >= ALERTS_PER_HOUR) {
          console.log(JSON.stringify({
            at: new Date().toISOString(), job: 'rating-alert', skipped: 'hourly_cap', restaurant_id: restaurant.id,
          }));
          return json({ ok: true, skipped: 'hourly_cap' }, 200);
        }
      } catch (error) {
        // Fail open: a missed real alert costs more than one extra page.
        console.error('rating-alert: hourly cap check failed:', error?.message);
      }
    }

    let check = null;
    if (rating.session_id) {
      try {
        const sessions = await svc.entity('Session').filter(
          { id: rating.session_id },
          { select: 'id,kind,created_date,total_amount,participants,image_url,ticket_table,ticket_server,ticket_number' },
        );
        const session = sessions[0];
        if (session) {
          const total = Number(session.total_amount);
          check = {
            total: Number.isFinite(total) && total > 0 ? total.toFixed(2) : null,
            guests: Array.isArray(session.participants) ? session.participants.length : 0,
            /**
             * Read straight off the receipt by the scan — see migration 0015.
             *
             * When the table is here the manager needs nothing else: they walk
             * to it. When it is not — an old receipt, a till that prints no
             * table, a split made with "Skip setup" and no photo at all — the
             * total below is still there and still finds the POS ticket. The
             * alert never got worse for anyone; it got much better for most.
             */
            table: session.ticket_table || null,
            server: session.ticket_server || null,
            number: session.ticket_number || null,
            receipt: receiptLink(env, session.image_url),
            /**
             * Not for the manager to read — for `onSite` below to reason with.
             *
             * A split row is a bill somebody photographed at a table, so the
             * moment it was opened is the moment that visit started. A
             * rating_only row is opened by the star tap itself and says
             * nothing about where the guest is standing.
             */
            kind: session.kind || 'split',
            openedAt: Date.parse(session.created_date),
          };
        }
      } catch (error) {
        console.error('rating-alert: could not read the split for the alert detail:', error?.message);
      }
    }

    const restaurantName = clean(restaurant.name, 120) || 'Your restaurant';
    const comment = clean(rating.comment, 1500);
    const guestEmail = clean(rating.guest_email || '', 200).toLowerCase();
    const alertPhone = clean(restaurant.alert_phone || '', 40);
    // The guest's one-tap category, when they picked one. A fixed label, never
    // their text, so it needs no escaping beyond the habit.
    const issue = isIssue(rating.issue) ? issueLabel(rating.issue) : '';
    // Where "I'm handling it" goes: the dashboard, opened on this guest's card.
    // Signing in is the check — the link alone changes nothing.
    const recoverUrl = `https://billtap.app/restaurant-dashboard?rating=${encodeURIComponent(ratingId)}`;

    /**
     * Whether this alert may claim the guest is still in the building.
     *
     * It used to claim it unconditionally — the headline read "Unhappy guest —
     * still on site" for every page sent. That was true when the only way to
     * rate was to finish a split at a table, and it stopped being true the day
     * /r/<slug>/rate went on cups and receipt footers: the link never expires,
     * so a guest can scan it from their sofa at nine at night and the manager
     * gets told to go find them in a dining room that closed an hour ago. A
     * manager who walks the floor twice on a promise the alert made up stops
     * believing the alert, and this alert is the product.
     *
     * ── Why session age, and only for a split ─────────────────────────────
     *
     * A split row is opened when a guest photographs the check, so it is
     * anchored to a real, observed moment inside the visit: a rating landing
     * shortly after it happened while they were sitting there. Three hours is
     * past the length of any meal that ends in a check being split, so beyond
     * it the anchor has stopped meaning anything.
     *
     * A rating_only row carries no such anchor. It is created by the star tap
     * itself (see startRating in src/pages/TableEntry.jsx), so the gap is
     * always near zero whether the guest is at the bus tub or at home — the
     * counter room simply does not know, and this is where the old claim was
     * most confidently wrong. Not knowing is not the same as knowing they
     * left, so the copy below says "may have left" rather than swapping one
     * invented certainty for another.
     */
    const ratedAt = Number(rating.created_at) || Date.now();
    const VISIT_MS = 3 * 60 * 60 * 1000;
    const onSite = Boolean(
      check
      && check.kind === 'split'
      && Number.isFinite(check.openedAt)
      && ratedAt - check.openedAt >= 0
      && ratedAt - check.openedAt < VISIT_MS,
    );

    const when = new Date().toLocaleString('en-US', {
      timeZone: env.RESTAURANT_TZ || 'America/Los_Angeles',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const html = `
      <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px">
        <div style="background:#111827;border-radius:12px;padding:20px;margin-bottom:18px">
          <p style="margin:0 0 6px;color:#f0b429;font-size:12px;letter-spacing:.12em;text-transform:uppercase">
            ${onSite ? 'Unhappy guest — still on site' : 'Unhappy guest — they may have left'}
          </p>
          <p style="margin:0;color:#fff;font-size:26px;font-weight:700">
            ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}
            <span style="font-size:15px;font-weight:400;color:#9ca3af"> &nbsp;${stars} of 5</span>
          </p>
        </div>
        <p style="margin:0 0 4px;font-size:14px"><strong>${esc(restaurantName)}</strong> · ${esc(when)}</p>
        ${check?.table
          ? `<p style="margin:14px 0 0;padding:12px 16px;background:#fffbeb;border-left:3px solid #f0b429;font-size:20px;font-weight:700;color:#111827">
               Table ${esc(check.table)}${check.server ? `<span style="font-size:14px;font-weight:400;color:#666"> · server ${esc(check.server)}</span>` : ''}
             </p>`
          : ''}
        ${check && (check.total || check.guests || check.number)
          ? `<p style="margin:8px 0 0;font-size:14px;color:#111827">
               <strong>${check.table ? 'The check:' : 'Find the table:'}</strong>
               ${[
                 check.total ? `total <strong>$${esc(check.total)}</strong>` : null,
                 check.guests ? `${esc(check.guests)} guest${check.guests === 1 ? '' : 's'}` : null,
                 check.number ? `check #${esc(check.number)}` : null,
               ].filter(Boolean).join(' · ')}
               ${check.receipt ? `<br><a href="${esc(check.receipt)}" style="color:#00a67a">See the receipt</a>` : ''}
             </p>
             ${check.table
               ? ''
               : `<p style="margin:4px 0 0;color:#888;font-size:12px">The receipt did not print a table. Match the total and the time against your POS ticket — that has the table and the server.</p>`}`
          : ''}
        ${issue
          ? `<p style="margin:14px 0 0;font-size:14px"><strong>Issue:</strong> ${esc(issue)}</p>`
          : ''}
        ${comment
          ? `<blockquote style="margin:14px 0;padding:12px 16px;background:#f9fafb;border-left:3px solid #f0b429;font-size:14px;line-height:1.55">${esc(comment)}</blockquote>`
          : `<p style="margin:14px 0;color:#888;font-size:14px">No comment left.</p>`}
        ${guestEmail
          ? `<p style="margin:14px 0 0;font-size:14px">Guest: <a href="mailto:${encodeURIComponent(guestEmail)}" style="color:#00a67a">${esc(guestEmail)}</a> — ${onSite ? 'reaching out now is usually what saves it' : 'a reply tonight is usually what saves it'}.</p>`
          : `<p style="margin:14px 0 0;color:#888;font-size:14px">Guest left no email.</p>`}
        ${onSite
          ? ''
          : `<p style="margin:14px 0 0;color:#888;font-size:13px">This one may have rated after leaving — the code works long after the visit. Answer it rather than walking the floor.</p>`}
        <p style="margin:20px 0 0">
          <a href="${esc(recoverUrl)}" style="display:inline-block;background:#f0b429;color:#111827;font-weight:700;padding:12px 20px;border-radius:999px;text-decoration:none">I'm handling it</a>
        </p>
        <p style="margin:8px 0 0;color:#888;font-size:12px">Then mark how it went — it goes into your monthly recovery report.</p>
      </div>`;

    /** The same detail in the plain-text part, which is what a watch shows. */
    const checkLine = check && (check.total || check.guests || check.table)
      ? '\n' + (check.table ? `TABLE ${check.table}` : 'Find the table:') + ' '
        + [
          check.server ? `server ${check.server}` : null,
          check.total ? `total $${check.total}` : null,
          check.guests ? `${check.guests} guest${check.guests === 1 ? '' : 's'}` : null,
          check.number ? `check #${check.number}` : null,
        ].filter(Boolean).join(' · ')
      : '';

    const text = [
      `${stars}/5 — ${restaurantName} (${when})`,
      onSite ? '\nStill on site.' : '\nMay have rated after leaving.',
      checkLine,
      issue ? `\nIssue: ${issue}` : '',
      comment ? `\n"${comment}"` : '\nNo comment left.',
      guestEmail ? `\nGuest: ${guestEmail}` : '\nNo guest email.',
      check?.receipt ? `\nReceipt: ${check.receipt}` : '',
      `\nI'm handling it: ${recoverUrl}`,
    ].join('');

    // The table goes first, before the restaurant name even: this is read on a
    // lock screen, walking, and it is the only field that says where to go. The
    // total is the fallback for the receipts that print no table.
    const smsBody = [
      check?.table ? `TABLE ${check.table}` : null,
      `${stars}★ at ${restaurantName}`,
      issue || null,
      check?.table ? null : (check?.total ? `$${check.total} check` : null),
      comment ? `"${comment.slice(0, 140)}"` : 'No comment.',
      guestEmail ? `Reply: ${guestEmail}` : 'No guest email.',
    ].filter(Boolean).join(' — ');

    // Claim the alert BEFORE sending, not after.
    //
    // Stamping afterwards leaves the whole send window open to a replay, and
    // two concurrent requests would both read alerted_at as empty and both
    // page. Claiming first means the loser of that race sends nothing.
    /**
     * Claim both stamps at once when the first send already carries the
     * comment.
     *
     * The old flow wrote the comment before any alert went out, so that send
     * has already said everything there is to say. Leaving comment_alerted_at
     * empty would let a second call fire a follow-up containing the identical
     * text — a duplicate email whose only content is what the manager read
     * thirty seconds ago.
     */
    const claimed = await stampAlerted(svc, ratingId, Date.now(), isFollowUp, hasComment);
    if (!claimed) {
      // Could not claim, so cannot guarantee this is not a duplicate. Refusing
      // is the safe direction when the failure mode is an unbounded phone bill.
      console.error('rating-alert: could not stamp alerted_at, refusing to send');
      return json({ error: 'Service error' }, 500);
    }

    // The SMS draws on a global daily cap across every restaurant. When it is
    // spent the email still goes; the manager is told, just not by text.
    const smsAllowed = alertPhone ? await consumeDailyBudget(env, 'sms') : false;

    // Email and SMS in parallel
    const [emailResult, smsResult] = await Promise.all([
      sendEmail(env, {
        to: restaurant.alert_email,
        // The follow-up says so in the subject line. An operator who has
        // already walked to the table needs to know at a glance that this is
        // the same guest adding detail, not a second unhappy one.
        subject: isFollowUp
          ? `↳ ${stars}-star at ${restaurantName} — they've added detail`
          : `⚠︎ ${stars}-star rating at ${restaurantName}`,
        html,
        text,
        replyTo: EMAIL_RE.test(guestEmail) ? guestEmail : undefined,
      }),
      alertPhone && smsAllowed
        ? sendSms(env, { to: alertPhone, body: smsBody })
        : /** @type {{ ok: boolean, reason?: string }} */ ({ ok: false, ...(alertPhone ? { reason: 'daily_budget' } : {}) }),
    ]);

    // Nothing reached the operator. Release the claim so a retry is possible —
    // a permanently swallowed alert is the failure this endpoint exists to
    // prevent — and answer 5xx rather than 200.
    //
    // An operator with no phone number configured is not a failure: email alone
    // is the documented behaviour, so only treat it as failed when the email
    // failed too.
    if (!emailResult.ok && !smsResult.ok) {
      // The same two arguments the claim above was made with, so the release
      // gives back exactly what was taken. Without them a failed *follow-up*
      // cleared `alerted_at` — wiping the record of the first alert, which did
      // reach the manager — while leaving comment_alerted_at stamped, so the
      // retry this rollback exists to allow was the one thing still blocked.
      await stampAlerted(svc, ratingId, null, isFollowUp, hasComment);
      console.error(
        `rating-alert: no channel delivered (email: ${emailResult.reason}, sms: ${smsResult.reason})`,
      );
      return json(
        { error: 'Alert could not be delivered', reason: emailResult.reason, sms_reason: smsResult.reason },
        502,
      );
    }

    return json({
      ok: true,
      notified: emailResult.ok,
      texted: smsResult.ok,
      ...(emailResult.ok ? {} : { reason: emailResult.reason }),
      ...(smsResult.ok ? {} : { sms_reason: smsResult.reason }),
    });
  } catch (error) {
    console.error('rating-alert error:', error.message);
    return json({ error: 'Internal server error' }, 500);
  }
}

/**
 * The receipt link, but only if it is genuinely one of ours.
 *
 * ── Why this is not just the column ─────────────────────────────────────────
 *
 * The first version of this trusted session.image_url and put it straight into
 * an <a href> in the operator's email. It reads like an internal value and it
 * is not: createSession takes image_url out of the request body, so anybody who
 * can start a split chooses it. That turned the low-rating alert — a message
 * the owner opens the moment it arrives, from a sender they trust, about a
 * problem at one of their tables — into an attacker-controlled link with the
 * restaurant's own name on it. It is hard to think of a better phishing lure to
 * hand somebody, and we would have been delivering it.
 *
 * So: it must parse, it must be https, and it must be on the Supabase origin
 * this deployment actually stores objects on, under the public object path that
 * publicObjectUrl builds. Anything else is dropped and the alert simply goes
 * without a picture — the table number and the total are what the operator
 * walks over with anyway.
 *
 * @returns {string|null}
 */
function receiptLink(env, value) {
  if (typeof value !== 'string' || !value) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:') return null;

  let expected;
  try { expected = new URL(supabaseUrl(env)); } catch { return null; }
  if (url.origin !== expected.origin) return null;
  if (!url.pathname.startsWith('/storage/v1/object/public/')) return null;

  return url.href;
}

/**
 * Sets (or clears) GuestRating.alerted_at as service role.
 *
 * Returns true when the write landed. The caller treats a failure as "do not
 * send", because the whole point of the stamp is that it is the only thing
 * standing between an unauthenticated endpoint and an unbounded SMS bill.
 */
async function stampAlerted(svc, ratingId, value = Date.now(), isFollowUp = false, carriedComment = false) {
  try {
    // Which of the two stamps is being claimed — see the block that decides.
    // The follow-up writes its own column so the first one stays a record of
    // when the manager was actually first told.
    //
    // A first send that already carried the comment claims both: there is no
    // detail left to follow up with, and leaving the second column empty would
    // let a later call send the same paragraph again.
    const patch = isFollowUp
      ? { comment_alerted_at: value }
      : { alerted_at: value, ...(carriedComment ? { comment_alerted_at: value } : {}) };
    await svc.entity('GuestRating').update(ratingId, patch);
    return true;
  } catch (error) {
    console.error('rating-alert: alerted_at write failed:', error.message);
    return false;
  }
}

/** @returns {Promise<number>} pages sent since `since` for one restaurant */
async function pagesSince(svc, restaurantId, column, since) {
  const rows = await svc.entity('GuestRating').filter(
    { restaurant_id: restaurantId, [column]: { gte: since } },
    { select: 'id,alerted_at,comment_alerted_at', limit: ALERTS_PER_HOUR + 1 },
  );
  return rows.filter((r) => Number(r[column]) >= since
    // A first alert that carried the comment stamps both columns with the
    // same time for one page; count it once, under alerted_at.
    && !(column === 'comment_alerted_at' && Number(r.comment_alerted_at) === Number(r.alerted_at))).length;
}
