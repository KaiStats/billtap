# Groups: scheduled reminders (spec)

Status: **spec, not built.** Closes the one gap left in the Groups feature list
(`docs/GROUPS.md`, "Not built yet"): reminders today go out by hand through the
phone's share sheet. This adds reminders that send themselves.

## The rule that shapes everything

**BillTap only emails a person who asked to be emailed, using an address they
typed in themselves.**

A group member is a name, not an account. The bookkeeper can't add someone
else's email address and start BillTap mailing them. That would be BillTap
sending collection notices to a stranger on a third party's word: a spam
complaint and a reputation hit on the same Postmark sending domain that carries
restaurant low-rating alerts, which are the paid product's headline feature.
So the bookkeeper switches reminders **on for the group**, and each person
**opts themselves in** from their own view link.

Email only. SMS waits for the same A2P 10DLC registration the restaurant alerts
are waiting on. Nothing here claims texts.

## User flow

1. **Bookkeeper** (edit link) → group settings → *Reminders*: Off (default) /
   Weekly. Day: Monday by default. Minimum amount: $5 by default.
2. **Member** opens the view link `/g/<id>`, picks who they are (existing
   "me" picker), and sees *"Get a weekly email if you owe money here"*. They
   type their email address and pass Turnstile.
3. BillTap sends **one confirmation email** ("Confirm reminders for
   'Apt 4B'"). Nothing else is ever sent to an unconfirmed address. An
   unconfirmed sign-up expires after 7 days.
4. Once confirmed: on the chosen day, if that member owes **at least the
   minimum**, they get one email. If they owe nothing, or less than the
   minimum, nothing is sent. Nobody gets a "you're all square" email.
5. Every email has a **one-click unsubscribe** (link + `List-Unsubscribe` /
   `List-Unsubscribe-Post` headers). It works without opening the app.

## The email

- From `BillTap <hello@billtap.app>`. Subject: `You owe Ana $42.10 in "Apt 4B"`
- Body: the amount owed **to each person** (from `simplifyDebts`, the same
  numbers the Balances tab shows), the pay buttons the group already offers
  (Venmo / Cash App links, Zelle handle to copy), and the **view link**.
- **Never the edit link.** An email can be forwarded; the view link can change
  nothing.
- No expense list in the email. Amounts and names only.
- Footer: why you got this ("you asked for weekly reminders in 'Apt 4B'"),
  unsubscribe link, and a physical postal address for C&H Consulting
  Services, LLC (owner to supply). No BillTap email has one today. These are
  arguably transactional, but an address costs nothing and removes the
  argument.

## Guardrails

| Risk | Guard |
| --- | --- |
| Too much mail | At most **one reminder per person per group per 6 days**, enforced by `last_sent_at` and not just the schedule. |
| Wrong amount | The balance is computed at send time from confirmed entries only. Reported-but-unconfirmed payments count as **pending** and are shown as "$20 on its way". The reminder never asks for money already sent. |
| Bookkeeper turns it off | Policy `off` → the cron skips the group. Subscriptions are kept so turning it back on doesn't make everyone opt in again. |
| Member leaves / is removed | `left: true` or member id gone → subscription deleted. |
| Group deleted / retention | `on delete cascade` from `groups`. The 18-month inactivity purge takes subscriptions with it. |
| Cost / runaway loop | New `consumeDailyBudget(env, 'group_reminders')` bucket (start at 500/day) plus an alarm when the cap is hit. |
| Abuse of the opt-in form | Turnstile + rate limit on the subscribe endpoint (per address and per group). The confirm email is the only thing a bad actor can trigger, and it goes to the address they typed. |
| Non-production | `mayContactRealPeople(env)` already blocks real sends outside production. Reuse it. |
| Restaurant alert deliverability | Send on a **separate Postmark message stream** (`group-reminders`, broadcast type) so a spam complaint here can't touch the `outbound` stream that carries rating alerts. |

## Data

Migration `0037_group_reminders.sql`:

```sql
alter table groups
  add column if not exists reminder_policy jsonb;
  -- null = off. { "every": "week", "weekday": 1, "min_cents": 500 }

create table if not exists group_reminder_subs (
  id               text primary key,
  group_id         text not null references groups(id) on delete cascade,
  member_id        text not null,
  email            text not null check (char_length(email) <= 254),
  token_hash       text not null,          -- confirm + unsubscribe token, hashed like edit keys
  confirmed_at     timestamptz,
  last_sent_at     timestamptz,
  created_date     timestamptz not null default now(),
  unique (group_id, member_id)
);
alter table group_reminder_subs enable row level security;
revoke all on table group_reminder_subs from public, anon, authenticated;
create index if not exists group_reminder_subs_due_idx
  on group_reminder_subs (group_id) where confirmed_at is not null;
```

Same posture as 0034–0036: RLS on, no policies, only `service_role` reads and
writes, through the Worker.

## API (`worker/routes/fn/groups.js`)

| Function | Who | Does |
| --- | --- | --- |
| `setGroupReminders` | edit key | Sets or clears `reminder_policy`. Validated: weekday 0–6, min 0–$1,000. |
| `subscribeGroupReminders` | view link + Turnstile | Upserts a pending sub for `(group, member)`, sends the confirm email. Re-subscribing replaces the address and resets confirmation. |
| `GET /r/confirm/<token>` | the emailed link | Sets `confirmed_at`, shows "You're set". |
| `GET\|POST /r/unsub/<token>` | the emailed link / one-click header | Deletes the sub. Shows "Unsubscribed" with an undo link. |
| `getGroup` (existing) | anyone with the link | Adds `reminders: { policy, mine: 'none' \| 'pending' \| 'on' }` for the "me" member only. **Never returns other members' emails**, not even to the edit key. |

## Cron

Add `0 16 * * *` (16:00 UTC = 8 or 9am Pacific depending on DST) to the production `crons` in
`wrangler.jsonc` and dispatch it in `worker/index.js` beside the four existing
jobs. Each run:

1. Groups where `reminder_policy` is set and `weekday` = today (UTC).
2. For each, load entries once, compute balances + `simplifyDebts`.
3. For each confirmed sub whose member owes ≥ `min_cents` and whose
   `last_sent_at` is older than 6 days: send, then set `last_sent_at`.
4. Log counts (`groups`, `considered`, `sent`, `skipped_reason`) with the
   same observability pattern as `monthly-report`. A send failure is logged
   and does not stop the run.

## Policy and copy that must change in the same release

- **Privacy page** (`src/pages/Privacy.jsx` line 32) says members "are never
  contacted by us". Change it to: members are contacted only if they give
  their own email address and confirm it, only about money they owe in that
  group, and can unsubscribe in one click. Add the reminder row to the
  retention table: kept until unsubscribe, removal from the group, or the
  group's deletion. Update `src/privacyPolicy.test.mjs` to pin the new wording.
- `docs/GROUPS.md`: move "Emailed or texted reminders" out of *Not built yet*,
  say emailed only.

## Free or Pro

**Free.** It's on the original list of things the incumbent charges for, and
a reminder that gets someone paid is the moment a group decides BillTap is
worth keeping. Pro stays what it is: history, all-time insights, export.

## Tests

- Ledger: reminder amount equals the Balances tab for the same entries,
  including pending payments, foreign-currency entries, and a member at
  0 shares.
- Cron: skips policy off, wrong weekday, below minimum, unconfirmed,
  sent < 6 days ago, member left; one failure doesn't stop the batch;
  budget cap stops sending and alarms.
- API: `getGroup` never leaks another member's email; the edit key can't
  read emails either; subscribe requires Turnstile; tokens are single-purpose
  and stored hashed.
- Email: contains the view link and never `#k=`; has `List-Unsubscribe`
  headers; uses the `group-reminders` stream.
- Privacy test updated to the new sentence.

## Owner steps before go-live

1. Create the `group-reminders` broadcast message stream in Postmark and set
   `POSTMARK_GROUP_REMINDER_STREAM`.
2. Apply migration 0037 to production (`skrqxxhoxbrvlviqrhjt`).
3. Deploy. Then turn on reminders in a real group of your own, opt yourself
   in, and confirm the first Monday email lands, since a cron-sent email
   is only proven by a received email or the Postmark log.
