# Groups: weekly email reminders

Status: **built, not live.** Code is on branch `claude/group-reminders`. It does
nothing in production until the owner steps at the bottom are done: the Postmark
stream, the migration and the deploy. Until the stream is configured the feature
reports itself unavailable and every screen hides it.

Closes the one gap left in the Groups feature list (`docs/GROUPS.md`).
Reminders used to go out only by hand, through the phone's share sheet.

## The rule that shapes everything

**BillTap only emails a person who asked to be emailed, using an address they
typed in themselves.**

A group member is a name, not an account. The bookkeeper can't add someone
else's address and start BillTap mailing them. That would be BillTap sending
collection notices to a stranger on a third party's word, and spam complaints
would land on the same sending domain that carries restaurant low-rating
alerts, the paid product's headline feature. So the bookkeeper switches
reminders **on for the group**, and each person **opts themselves in** from
their own view link.

Email only. SMS waits for the same A2P 10DLC registration the restaurant alerts
are waiting on. Nothing here claims texts.

## User flow

1. **Bookkeeper** (edit link) → ⚙ People & settings → *Weekly email
   reminders*: Off (default) / On, a weekday (Monday by default) and a minimum
   (default $5). Saved through `updateGroup`'s `reminder_policy`. This emails
   nobody.
2. **Member** opens the view link `/g/<id>`, picks who they are, and sees
   *"Get a reminder on Mondays"*. They type their own email (Turnstile-checked).
3. BillTap sends **one confirmation email** on the transactional stream.
   Nothing else is ever sent to an unconfirmed address, and an unconfirmed
   sign-up is deleted after 7 days.
4. The link opens `/reminders#c=<token>`. **Opening it does nothing**: the
   person taps *Confirm reminders*. Corporate mail scanners open every link
   in an email, and a link that confirmed on a GET would let a scanner opt
   someone in.
5. Once confirmed: on the chosen weekday, if the member owes **at least the
   minimum** (after subtracting payments they reported that aren't confirmed
   yet), they get one email. Owe nothing → no email.
6. Stopping: every reminder has Postmark's one-click unsubscribe (headers and
   footer link, managed by Postmark on the Broadcast stream) **and** BillTap's
   own *Stop these reminders* link (`/reminders#u=<token>`, one tap, deletes
   the row).

## The email

- From and reply-to `hello@billtap.app`, set explicitly so it doesn't depend on `LEAD_NOTIFY_FROM` (the restaurant-alert sender).
- Subject: `You owe Ana $42.10 in "Apt 4B"`, or `You owe $52.50 in "Apt 4B"`
  when several people are owed.
- Body: each person owed and how much (`simplifyDebts`, the same numbers as the
  Balances tab), a *Pay with Venmo / Cash App* link or the Zelle handle where
  that person saved one (US dollars only), "$20 you reported paying is on its
  way" when relevant, and the **view link**.
- **Never the edit link.** An email can be forwarded; the view link can't
  change anything. Tested.
- Footer: why you got this, the stop link, and `MAIL_POSTAL_ADDRESS` if set.

## Two kinds of mail, two Postmark streams

| Mail | Stream | Why |
| --- | --- | --- |
| Confirmation | default transactional (`outbound`) | One-off mail the person just asked for, like a password reset. |
| Weekly reminder | `POSTMARK_GROUP_REMINDER_STREAM` (a **Broadcast** stream) | Postmark asks that recurring mail to a list go on Broadcast. It adds RFC 8058 one-click unsubscribe and suppresses whoever uses it, and complaints there can't touch the stream that carries rating alerts. |

A stream send never falls back to Resend, because that would go around Postmark's
unsubscribe handling. When Postmark refuses an address as suppressed
(ErrorCode 406), `sendEmail` reports `inactive_recipient`, no other provider is
tried, and the cron deletes the subscription.

## Guardrails

| Risk | Guard |
| --- | --- |
| Too much mail | At most one reminder per person per group per **6 days**, enforced by `last_sent_at`, not only the weekday match. |
| Asking for money already sent | Reported-but-unconfirmed payments are subtracted, and below the minimum means no email. |
| Understating rent | The cron adds recurring bills that came due first (`materializeRecurring`), as opening the group would. |
| Bookkeeper turns it off | Policy null → the cron skips the group. Subscriptions are kept, so turning it back on doesn't make everyone opt in again. |
| Member removed / left | The cron deletes their subscription. |
| Group deleted / 18-month purge | `on delete cascade`. |
| Runaway sends | `group_reminders` daily budget (default 500, `DAILY_GROUP_REMINDER_BUDGET`), counted for confirmations too; alarms when hit. Max 150 groups a run, alarm if reached. |
| Abuse of the opt-in form | Turnstile, rate limit (LIMITED + COSTLY), budget, and no second confirmation to the same address within 10 minutes. |
| Address leaks | No API returns an address, only `b•••@example.com`. Not to other members, not to the edit key. Tested. |
| Non-production | `mayRunScheduledWork` skips the cron outside production; `mayContactRealPeople` suppresses sends. |

## Data: `supabase/migrations/0037_group_reminders.sql`

- `groups.reminder_policy jsonb`: null = off, else `{ every: 'week', weekday: 0-6, min_cents }`.
- `group_reminder_subs`: id `"<group_id>:<member_id>"`, `email`,
  `confirm_token_hash` (SHA-256, like edit keys), `unsub_token` (stored as
  written, because every reminder must carry the same one; all it can do is
  delete its own row), `confirmed_at`, `last_sent_at`. RLS on, no policies,
  service role only. Included in the nightly backup (`db.test.mjs` requires
  every table to be).

## Code

| Piece | Where |
| --- | --- |
| Pure logic: policy, amount owed, send decision, email masking | `shared/group-reminders.js` |
| API: `getMyReminders`, `subscribeGroupReminders`, `confirmGroupReminders`, `unsubscribeGroupReminders`; the cron `sendGroupReminders`; both emails | `worker/routes/fn/group-reminders.js` |
| Policy write | `updateGroup` in `worker/routes/fn/groups.js` |
| Cron `0 16 * * *` (16:00 UTC = morning across the US), Sentry check-in `group-reminders` | `worker/index.js`, `wrangler.jsonc` |
| Member card / bookkeeper setting / confirm-and-stop page | `src/components/groups/RemindersCard.jsx`, `PeopleSheet.jsx`, `src/pages/Reminders.jsx` |
| Privacy policy rows | `src/pages/Privacy.jsx` (pinned by `src/privacyPolicy.test.mjs`) |
| Tests | `src/groupReminders.test.mjs`, `worker/group-reminders.test.mjs`, the reminders journey in `scripts/groups.browser.mjs` |

## Free or Pro

**Free.** Reminders are one of the things people say the incumbent charges for.

## Owner steps before go-live

| # | Step | Status |
| --- | --- | --- |
| 1 | Postmark → billtap.app server → *Create Message Stream* → type **Broadcasts**, name/ID `group-reminders`, unsubscribe handling left on **Postmark** (the default). | 👤 Owner |
| 2 | Set **as secrets, not plain vars**: `POSTMARK_GROUP_REMINDER_STREAM=group-reminders`, and `MAIL_POSTAL_ADDRESS` to a mailing address for the email footer (`npx wrangler secret put <NAME>`, or the dashboard's *Add* with *Encrypt*). `wrangler.jsonc` has a `vars` block, so every deploy replaces the Worker's plain-text vars with that block and would erase any set in the dashboard; secrets survive deploys. | 👤 Owner |
| 3 | Apply `0037_group_reminders.sql` to production (`skrqxxhoxbrvlviqrhjt`). | 👤 Owner |
| 4 | Merge and deploy. | 👤 Owner |
| 5 | Prove it end to end: turn reminders on in a group of your own (weekday = tomorrow), opt in from the view link with your own address, confirm, owe more than the minimum, and check the email arrives at ~8–9 am Pacific. A cron-sent email is only proven by a received email or the Postmark log. | 👤 Owner |
