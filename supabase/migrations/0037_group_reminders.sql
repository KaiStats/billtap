-- 0037 — Weekly email reminders for groups (docs/GROUP-REMINDERS.md).
--
-- ── The rule this table exists to enforce ───────────────────────────────────
--
-- BillTap only emails a person who asked to be emailed, at an address they
-- typed in themselves. A group member is a name, not an account, so the
-- bookkeeper cannot hand BillTap someone else's address: they switch
-- reminders on for the group (groups.reminder_policy), and each member opts in
-- from their own view link, then confirms from the email. Nothing but that one
-- confirmation email is ever sent to an address whose confirmed_at is null.
--
-- ── The two tokens ──────────────────────────────────────────────────────────
--
-- confirm_token_hash  SHA-256 of the token in the confirmation email. Hashed
--                     like a group's edit key: it turns reminders on for an
--                     address, so a leaked table must not let anyone do that.
-- unsub_token         The token in every reminder's unsubscribe link and
--                     List-Unsubscribe header. Kept as written, because every
--                     reminder has to carry the same one and a hash cannot be
--                     turned back into it. All it can ever do is delete this
--                     row, which is what its holder is asking for anyway.
--
-- Deleted with the group (on delete cascade), on unsubscribe, when the member
-- is removed from the group, or after 7 days if never confirmed.
--
-- Idempotent, like every migration here: safe to paste twice.

alter table groups
  add column if not exists reminder_policy jsonb
    check (reminder_policy is null or jsonb_typeof(reminder_policy) = 'object');

create table if not exists group_reminder_subs (
  -- "<group_id>:<member_id>": one subscription per person per group, and the
  -- Worker's id-based reads and writes reach it.
  id                  text primary key,
  group_id            text not null references groups(id) on delete cascade,
  member_id           text not null check (char_length(member_id) <= 32),
  email               text not null check (char_length(email) between 3 and 254),
  confirm_token_hash  text not null,
  unsub_token         text not null,
  confirmed_at        timestamptz,
  last_sent_at        timestamptz,
  created_date        timestamptz not null default now(),
  updated_date        timestamptz not null default now(),
  constraint group_reminder_subs_id_matches check (id = group_id || ':' || member_id)
);

alter table group_reminder_subs enable row level security;
revoke all on table group_reminder_subs from public, anon, authenticated;

create unique index if not exists group_reminder_subs_confirm_idx on group_reminder_subs (confirm_token_hash);
create unique index if not exists group_reminder_subs_unsub_idx on group_reminder_subs (unsub_token);
create index if not exists group_reminder_subs_confirmed_idx
  on group_reminder_subs (group_id) where confirmed_at is not null;
