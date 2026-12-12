/**
 * Weekly reminder emails for groups. See docs/GROUP-REMINDERS.md.
 *
 * ── The rule ────────────────────────────────────────────────────────────────
 *
 * BillTap only emails a person who asked to be emailed, at an address they
 * typed in themselves. The bookkeeper turns reminders on for the group
 * (updateGroup's reminder_policy); that emails nobody. Each member opts in from
 * their own view link (subscribeGroupReminders), and the only thing an
 * unconfirmed address ever receives is the one confirmation email.
 *
 * ── Two kinds of mail, two streams ──────────────────────────────────────────
 *
 * The confirmation is a one-off the person just asked for, so it goes on the
 * ordinary transactional stream like a password reset. The weekly reminders
 * are recurring mail to a list, which Postmark wants on a Broadcast stream
 * (POSTMARK_GROUP_REMINDER_STREAM). On that stream Postmark adds the one-click
 * List-Unsubscribe headers and footer link itself and suppresses whoever uses
 * them, and complaints there cannot touch the stream that carries restaurant
 * low-rating alerts. Without the stream configured, the feature reports itself
 * unavailable rather than sending recurring mail on the transactional stream.
 *
 * ── What nobody can read ────────────────────────────────────────────────────
 *
 * Anyone's address. Not other members, not the bookkeeper, not the person
 * themselves after they typed it: the API returns a masked form at most.
 */
import { formatCents, isCurrency } from '../../../shared/group-ledger.js';
import {
  PENDING_TTL_MS, cleanEmail, maskEmail, reminderDecision, sanitizePolicy,
} from '../../../shared/group-reminders.js';
import { paymentLinks, methodName } from '../../../shared/payment-apps.js';
import { raiseAlarm } from '../../lib/alarm.js';
import { consumeDailyBudget } from '../../lib/budget.js';
import { serviceRole } from '../../lib/data.js';
import { esc, json, sendEmail } from '../../lib/email.js';
import { environmentName, mayRunScheduledWork } from '../../lib/environment.js';
import { AppError } from '../../lib/errors.js';
import { checkTurnstile, challengeFailed } from '../../lib/turnstile.js';
import {
  GROUP_ID_RE, loadGroup, materializeRecurring, readEntries, requireGroupId, requireSupabase,
} from './groups.js';
import { b64url, sha256Hex } from './shared.js';

const SITE = 'https://billtap.app';
/**
 * Both reminder emails come from, and are answered at, hello@billtap.app, the
 * public BillTap address. Set here rather than left to LEAD_NOTIFY_FROM, which
 * names the sender for restaurant alerts and may differ. billtap.app is
 * verified as a whole domain in Postmark, so any address on it may send.
 */
const FROM = 'BillTap <hello@billtap.app>';
const REPLY_TO = 'hello@billtap.app';
const MEMBER_ID_RE = /^m_[A-Za-z0-9_-]{1,24}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{30,64}$/;

/** A confirmation email is not re-sent to the same address sooner than this. */
const RESEND_CONFIRM_MS = 10 * 60 * 1000;

/** Groups looked at per cron run. Far above today's volume; logged when reached. */
const MAX_GROUPS_PER_RUN = 150;

const rand = (bytes) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
const subId = (groupId, memberId) => `${groupId}:${memberId}`;
const originOf = (env) => env.PUBLIC_BASE_URL || SITE;

/** Whether recurring reminders can be sent from this deployment at all. */
export function remindersAvailable(env) {
  return Boolean(env?.POSTMARK_GROUP_REMINDER_STREAM && env?.POSTMARK_SERVER_TOKEN);
}

function requireMember(group, memberId) {
  if (typeof memberId !== 'string' || !MEMBER_ID_RE.test(memberId)) {
    throw new AppError('invalid_member', 'Pick who you are in this group first.', 400);
  }
  const member = (group.members || []).find((m) => m.id === memberId);
  if (!member || member.left) throw new AppError('invalid_member', 'That person is not in this group.', 400);
  return member;
}

async function findByToken(svc, column, token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const value = column === 'confirm_token_hash' ? await sha256Hex(token) : token;
  const rows = await svc.entity('GroupReminderSub').filter({ [column]: value });
  return rows[0] || null;
}

/** Shell shared by both emails: plain, readable, no tracking pixels. */
function layout(bodyHtml, footerHtml) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#14181f">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">
${bodyHtml}
</div>
<div style="max-width:520px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#6b7280">${footerHtml}</div>
</body></html>`;
}

function postalLine(env) {
  const address = String(env.MAIL_POSTAL_ADDRESS || '').trim();
  return address ? address : '';
}

/** The confirmation email. Exported for tests. */
export function confirmEmail({ env, groupName, memberName, token }) {
  const url = `${originOf(env)}/reminders#c=${token}`;
  const subject = `Confirm weekly reminders for "${groupName}"`;
  const postal = postalLine(env);
  const text = [
    `Hi ${memberName},`,
    '',
    `Someone using this address asked BillTap for a weekly email when you owe money in "${groupName}".`,
    '',
    `Confirm: ${url}`,
    '',
    'If that was not you, ignore this email. Nothing else will be sent to this address.',
    '',
    `BillTap · ${SITE}${postal ? ` · ${postal}` : ''}`,
  ].join('\n');
  const html = layout(
    `<p style="margin:0 0 12px">Hi ${esc(memberName)},</p>
<p style="margin:0 0 20px">Someone using this address asked BillTap for a weekly email when you owe money in <strong>${esc(groupName)}</strong>.</p>
<p style="margin:0 0 20px"><a href="${esc(url)}" style="display:inline-block;background:#f0b429;color:#14181f;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:10px">Confirm reminders</a></p>
<p style="margin:0;color:#6b7280;font-size:14px">If that was not you, ignore this email. Nothing else will be sent to this address.</p>`,
    `BillTap · <a href="${SITE}" style="color:#6b7280">billtap.app</a>${postal ? ` · ${esc(postal)}` : ''}`,
  );
  return { subject, text, html };
}

/**
 * One weekly reminder. Exported for tests.
 *
 * Carries the VIEW link only. An email can be forwarded; the view link can
 * change nothing, and the edit key never leaves the bookkeeper's devices.
 */
export function reminderEmail({ env, group, memberName, owed, unsubToken }) {
  const currency = isCurrency(group.currency) ? group.currency : 'USD';
  const money = (c) => formatCents(c, { currency });
  const nameOf = (id) => (group.members || []).find((m) => m.id === id)?.name || 'someone';
  const memberOf = (id) => (group.members || []).find((m) => m.id === id);
  const view = `${originOf(env)}/g/${group.id}`;
  const stop = `${originOf(env)}/reminders#u=${unsubToken}`;
  const postal = postalLine(env);

  const single = owed.owes.length === 1;
  const subject = single
    ? `You owe ${nameOf(owed.owes[0].to)} ${money(owed.owes[0].cents)} in "${group.name}"`
    : `You owe ${money(owed.total)} in "${group.name}"`;

  const lines = owed.owes.map((s) => {
    const payee = memberOf(s.to);
    // Venmo and Cash App links take dollars; for any other currency the
    // handle is shown on the group page instead.
    const links = payee?.payment && (currency === 'USD' || payee.payment.method === 'paypal') ? paymentLinks(payee.payment, s.cents / 100, `${group.name} (BillTap)`, currency) : null;
    // Zelle has no link at all; the handle is what the payer needs to copy.
    const zelle = currency === 'USD' && payee?.payment?.method === 'zelle' ? payee.payment.handle : null;
    return { name: nameOf(s.to), cents: s.cents, link: links?.web || null, zelle, method: payee?.payment ? methodName(payee.payment.method) : null };
  });

  const pendingText = owed.pending > 0 ? `${money(owed.pending)} you reported paying is on its way, so ${money(owed.due)} is still to settle.` : '';

  const text = [
    `Hi ${memberName},`,
    '',
    `Your weekly BillTap reminder for "${group.name}":`,
    ...lines.map((l) => `- ${l.name}: ${money(l.cents)}${l.link ? ` (pay with ${l.method}: ${l.link})` : l.zelle ? ` (Zelle: ${l.zelle})` : ''}`),
    ...(pendingText ? ['', pendingText] : []),
    '',
    `See the details and pay: ${view}`,
    '',
    `You get this because you asked for weekly reminders in "${group.name}". Stop them: ${stop}`,
    `BillTap · ${SITE}${postal ? ` · ${postal}` : ''}`,
  ].join('\n');

  const rows = lines.map((l) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid #eef0f3">${esc(l.name)}</td>
<td style="padding:10px 0;border-bottom:1px solid #eef0f3;text-align:right;font-weight:700">${esc(money(l.cents))}</td>
<td style="padding:10px 0 10px 12px;border-bottom:1px solid #eef0f3;text-align:right">${l.link ? `<a href="${esc(l.link)}" style="color:#b7791f;font-weight:600">Pay with ${esc(l.method)}</a>` : l.zelle ? `<span style="color:#6b7280">Zelle: ${esc(l.zelle)}</span>` : ''}</td>
</tr>`).join('');

  const html = layout(
    `<p style="margin:0 0 12px">Hi ${esc(memberName)},</p>
<p style="margin:0 0 16px">Your weekly reminder for <strong>${esc(group.name)}</strong>. You owe:</p>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>
${pendingText ? `<p style="margin:16px 0 0;color:#6b7280;font-size:14px">${esc(pendingText)}</p>` : ''}
<p style="margin:24px 0 0"><a href="${esc(view)}" style="display:inline-block;background:#f0b429;color:#14181f;font-weight:700;text-decoration:none;padding:12px 20px;border-radius:10px">See the group</a></p>`,
    `You get this because you asked for weekly reminders in “${esc(group.name)}”. <a href="${esc(stop)}" style="color:#6b7280">Stop these reminders</a>.<br>BillTap · <a href="${SITE}" style="color:#6b7280">billtap.app</a>${postal ? ` · ${esc(postal)}` : ''}`,
  );
  return { subject, text, html };
}

export const GROUP_REMINDER_HANDLERS = {
  /**
   * The reminder state for one member on this device: whether the group has
   * reminders on, and whether this member is pending or subscribed. Never the
   * address itself, only its masked form.
   */
  async getMyReminders({ env, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    const policy = sanitizePolicy(group.reminder_policy);
    const available = remindersAvailable(env);
    let mine = 'none';
    let masked = null;
    // Every group page asks this on open. Where reminders cannot be sent the
    // table is never read, so a deployment ahead of its migration (0037), or
    // one without the Postmark stream, answers "unavailable" instead of a 500.
    if (available && typeof body?.member_id === 'string' && MEMBER_ID_RE.test(body.member_id)) {
      const rows = await svc.entity('GroupReminderSub').filter({ id: subId(group.id, body.member_id) });
      if (rows[0]) {
        mine = rows[0].confirmed_at ? 'on' : 'pending';
        masked = maskEmail(rows[0].email);
      }
    }
    return json({ available, policy, mine, email: masked });
  },

  /**
   * "Email me weekly": from any link, behind Turnstile and the costly rate
   * limit, because it sends an email to an address the caller typed.
   */
  async subscribeGroupReminders({ env, request, body }) {
    requireSupabase(env);
    requireGroupId(body?.group_id);
    if (!remindersAvailable(env)) return json({ error: 'Email reminders are not available yet.', code: 'unavailable' }, 503);
    const challenge = await checkTurnstile(request, env);
    if (challenge) return challengeFailed(json, challenge);

    const email = cleanEmail(body?.email);
    if (!email) return json({ error: 'That email address does not look right.' }, 400);
    const svc = serviceRole(env);
    const group = await loadGroup(svc, body.group_id);
    if (!sanitizePolicy(group.reminder_policy)) {
      return json({ error: 'Reminders are turned off for this group. Ask whoever keeps the books to turn them on.', code: 'off' }, 409);
    }
    const member = requireMember(group, body?.member_id);

    const id = subId(group.id, member.id);
    const existing = (await svc.entity('GroupReminderSub').filter({ id }))[0] || null;
    const now = Date.now();
    if (existing && existing.email === email) {
      if (existing.confirmed_at) return json({ mine: 'on', email: maskEmail(email) });
      const age = now - Date.parse(existing.updated_date || existing.created_date || 0);
      // A double tap, or an impatient retry: no second email to the same inbox.
      if (Number.isFinite(age) && age < RESEND_CONFIRM_MS) return json({ mine: 'pending', email: maskEmail(email) });
    }

    const confirmToken = rand(24);
    const row = {
      email,
      confirm_token_hash: await sha256Hex(confirmToken),
      unsub_token: rand(24),
      confirmed_at: null,
      last_sent_at: null,
      updated_date: new Date(now).toISOString(),
    };
    // Counted like any other send, so a run on this form cannot outspend the day.
    if (!(await consumeDailyBudget(env, 'group_reminders'))) {
      return json({ error: 'Too many reminder emails today. Please try again tomorrow.' }, 429);
    }
    // Sent before anything is stored. If the send fails nothing changes: an
    // existing confirmed address keeps working, and the person can try again at
    // once instead of meeting the double-tap guard above.
    const mail = confirmEmail({ env, groupName: group.name, memberName: member.name, token: confirmToken });
    const sent = await sendEmail(env, { to: email, ...mail, from: FROM, replyTo: REPLY_TO });
    if (!sent.ok && sent.reason !== 'suppressed_outside_production') {
      return json({ error: 'We could not send the confirmation email. Check the address and try again.' }, 502);
    }
    if (existing) await svc.entity('GroupReminderSub').update(id, row);
    else await svc.entity('GroupReminderSub').create({ id, group_id: group.id, member_id: member.id, ...row });
    return json({ mine: 'pending', email: maskEmail(email) });
  },

  /** The link in the confirmation email. One tap on the page, not a GET a mail scanner could follow. */
  async confirmGroupReminders({ env, body }) {
    requireSupabase(env);
    const svc = serviceRole(env);
    const sub = await findByToken(svc, 'confirm_token_hash', body?.token);
    if (!sub) return json({ error: 'That link has expired or was already replaced. Ask for reminders again from the group.' }, 404);
    if (!sub.confirmed_at) {
      await svc.entity('GroupReminderSub').update(sub.id, { confirmed_at: new Date().toISOString(), updated_date: new Date().toISOString() });
    }
    const group = await loadGroup(svc, sub.group_id).catch(() => null);
    return json({ confirmed: true, group_id: sub.group_id, group_name: group?.name || null });
  },

  /** "Stop these reminders". Deleting is the whole of it; a second tap finds nothing and says so kindly. */
  async unsubscribeGroupReminders({ env, body }) {
    requireSupabase(env);
    const svc = serviceRole(env);
    const sub = await findByToken(svc, 'unsub_token', body?.token);
    if (!sub) return json({ stopped: true, group_id: null });
    await svc.entity('GroupReminderSub').remove(sub.id);
    return json({ stopped: true, group_id: sub.group_id });
  },
};

/** Every row of a filter, paged. */
async function readAllSubs(svc, query) {
  const out = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const rows = await svc.entity('GroupReminderSub').filter(query, { limit: 1000, offset, order: 'created_date' });
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/**
 * The daily cron (GROUP_REMINDER_CRON in worker/index.js).
 *
 * Runs every day and sends only to groups whose chosen weekday is today, UTC.
 * At 16:00 UTC that is the same calendar day across the US, morning in Pacific.
 *
 * @param {object} env
 * @param {{ now?: Date }} [options]
 */
export async function sendGroupReminders(env, { now = new Date() } = {}) {
  const summary = {
    job: 'group-reminders', groups: 0, considered: 0, sent: 0, failed: 0, removed: 0, expired: 0,
    skipped: /** @type {Record<string, number>} */ ({}),
  };
  if (!mayRunScheduledWork(env)) return { ...summary, skipped_run: 'environment', environment: environmentName(env) };
  if (!remindersAvailable(env)) return { ...summary, skipped_run: 'not_configured' };
  const svc = serviceRole(env);
  const today = now.toISOString().slice(0, 10);

  // Never confirmed in a week: forget the address.
  const pendingRows = await readAllSubs(svc, { confirmed_at: { is: 'null' } });
  for (const sub of pendingRows) {
    if (now.getTime() - Date.parse(sub.created_date) > PENDING_TTL_MS) {
      await svc.entity('GroupReminderSub').remove(sub.id);
      summary.expired += 1;
    }
  }

  const subs = (await readAllSubs(svc, { confirmed_at: { not: 'is.null' } })).filter((s) => s.confirmed_at);
  const byGroup = new Map();
  for (const s of subs) {
    if (!GROUP_ID_RE.test(String(s.group_id))) continue;
    if (!byGroup.has(s.group_id)) byGroup.set(s.group_id, []);
    byGroup.get(s.group_id).push(s);
  }

  let stop = false;
  for (const [groupId, groupSubs] of byGroup) {
    if (stop) break;
    if (summary.groups >= MAX_GROUPS_PER_RUN) {
      await raiseAlarm(env, { alarm: 'group_reminders_run_capped', severity: 'warning', groups: byGroup.size, effect: 'the rest wait for the next run' });
      break;
    }
    let group = await loadGroup(svc, groupId).catch(() => null);
    if (!group) continue; // deleted between the read and now; the cascade takes its subs
    const policy = sanitizePolicy(group.reminder_policy);
    if (!policy || now.getUTCDay() !== policy.weekday) {
      const reason = policy ? 'not_today' : 'off';
      summary.skipped[reason] = (summary.skipped[reason] || 0) + groupSubs.length;
      continue;
    }
    summary.groups += 1;
    // Rent that came due since anyone last opened the group is added now, as
    // opening it would, so the reminder does not undercount.
    group = await materializeRecurring(svc, group, today);
    const { entries, complete } = await readEntries(svc, group.id);
    // Never email an amount worked out from part of the group.
    if (!complete) {
      summary.skipped.too_many_entries = (summary.skipped.too_many_entries || 0) + groupSubs.length;
      continue;
    }

    for (const sub of groupSubs) {
      summary.considered += 1;
      const decision = reminderDecision({ sub, policy, members: group.members || [], entries, now });
      if (!('owed' in decision)) {
        if (decision.reason === 'not_a_member') {
          await svc.entity('GroupReminderSub').remove(sub.id);
          summary.removed += 1;
        } else {
          summary.skipped[decision.reason] = (summary.skipped[decision.reason] || 0) + 1;
        }
        continue;
      }
      if (!(await consumeDailyBudget(env, 'group_reminders'))) {
        await raiseAlarm(env, { alarm: 'group_reminders_budget_exhausted', severity: 'warning', sent: summary.sent, effect: 'the rest wait for next week' });
        stop = true;
        break;
      }
      const memberName = group.members.find((m) => m.id === sub.member_id)?.name || 'there';
      const mail = reminderEmail({ env, group, memberName, owed: decision.owed, unsubToken: sub.unsub_token });
      const sent = await sendEmail(env, { to: sub.email, ...mail, from: FROM, replyTo: REPLY_TO, stream: env.POSTMARK_GROUP_REMINDER_STREAM });
      if (sent.ok) {
        await svc.entity('GroupReminderSub').update(sub.id, { last_sent_at: now.toISOString(), updated_date: now.toISOString() });
        summary.sent += 1;
      } else if (sent.reason === 'inactive_recipient') {
        // They unsubscribed through Postmark's link, or the address bounced.
        await svc.entity('GroupReminderSub').remove(sub.id);
        summary.removed += 1;
      } else {
        summary.failed += 1;
      }
    }
  }
  return summary;
}

