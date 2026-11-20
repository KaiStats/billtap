-- 0038 — What happened to each expense, the conversation about it, and its
-- receipt photo (docs/blueprint/BILLTAP-VS-SPLITWISE.md, Epic 1.4 and 1.5).
--
-- ── group_entry_events ──────────────────────────────────────────────────────
--
-- One row per thing that happened to an entry: created, edited (with what
-- changed, before and after), deleted, restored, a payment reported,
-- confirmed or rejected, a receipt photo attached or removed, and comments.
-- The Worker writes these inside the same handlers that change the entry;
-- nothing else writes here.
--
-- `actor_member_id` is the member the writing phone says it is ("which one are
-- you?"), checked against the group's member list. It is a label for people
-- reading the history, not an identity: a group member is a name, not an
-- account, and the edit key is shared. It is never used to grant anything.
--
-- Comments can be written from any link to the group, view-only included,
-- like reporting a payment; whoever keeps the books can delete one.
--
-- ── group_entries.receipt_path ──────────────────────────────────────────────
--
-- The key of the receipt photo in the private `group-receipts` bucket:
-- "<group_id>/<entry_id>.<jpg|webp|png>". Read through a short-lived signed URL
-- minted by the Worker for anyone who can read the group. Deleted with the
-- entry 30 days after the entry is deleted (the undo window) and with the
-- group (worker/routes/retention.js sweepGroupReceipts).
--
-- ── group_entries.client_id ─────────────────────────────────────────────────
--
-- An id the phone makes up when an expense or payment is entered, so an entry
-- saved with no signal and sent again when the phone is back online is stored
-- once, however many times it is sent. Unique per group.
--
-- Retention of all of the above: as long as the group (18 months after last activity,
-- worker/routes/retention.js sweepIdleGroups); rows cascade with the group.
--
-- Idempotent, like every migration here: safe to paste twice.

create table if not exists group_entry_events (
  id               text primary key check (id ~ '^ev_[A-Za-z0-9_-]{8,32}$'),
  group_id         text not null references groups(id) on delete cascade,
  entry_id         text not null references group_entries(id) on delete cascade,
  kind             text not null check (kind in (
                     'created', 'edited', 'deleted', 'restored',
                     'payment_reported', 'payment_confirmed', 'payment_rejected',
                     'receipt_added', 'receipt_removed', 'comment')),
  actor_member_id  text check (actor_member_id is null or char_length(actor_member_id) <= 32),
  body             text check (body is null or char_length(body) between 1 and 500),
  diff             jsonb check (diff is null or jsonb_typeof(diff) = 'object'),
  created_date     timestamptz not null default now(),
  constraint group_entry_events_comment_has_body check ((kind = 'comment') = (body is not null))
);

alter table group_entry_events enable row level security;
revoke all on table group_entry_events from public, anon, authenticated;

create index if not exists group_entry_events_entry_idx on group_entry_events (entry_id, created_date);
create index if not exists group_entry_events_group_idx on group_entry_events (group_id, created_date desc);

alter table group_entries
  add column if not exists receipt_path text
    check (receipt_path is null or receipt_path ~ '^g_[A-Za-z0-9_-]+/(e|r)_[A-Za-z0-9_-]+\.(jpg|webp|png)$');

-- Private: no policies, so only the service role (the Worker) can read or
-- write. 2 MB per photo; the app compresses to well under that.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-receipts', 'group-receipts', false, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table group_entries
  add column if not exists client_id text
    check (client_id is null or client_id ~ '^c_[A-Za-z0-9_-]{8,40}$');
create unique index if not exists group_entries_client_id_idx
  on group_entries (group_id, client_id) where client_id is not null;

-- ── group_entries.split_id ──────────────────────────────────────────────────
--
-- The restaurant split an expense was kept from ("Add the bill to a group",
-- "Keep tracking with this table"), so a person's spending counts that meal
-- once rather than as a split and again as a group expense. Not a foreign key:
-- splits are deleted after 30 days and the expense must outlive them.

alter table group_entries
  add column if not exists split_id text
    check (split_id is null or split_id ~ '^[A-Za-z0-9_-]{6,64}$');

-- ── group_push_subs ─────────────────────────────────────────────────────────
--
-- A phone that asked to be notified about a group, as the member it said it
-- is. Opt-in from the group screen only; nothing is sent to a phone that did
-- not subscribe. `endpoint` is a push service URL (Google, Mozilla, Apple,
-- Microsoft only; checked by the Worker), and p256dh/auth are the phone's
-- public encryption key and secret: messages are encrypted to them (RFC 8291),
-- so the push service cannot read them.
--
-- Deleted with the group, when the phone turns notifications off, when the
-- member is removed, or when the push service says the subscription is gone.

create table if not exists group_push_subs (
  -- "<group_id>:<sha256(endpoint) hex, first 32>": one row per phone per group.
  id            text primary key,
  group_id      text not null references groups(id) on delete cascade,
  member_id     text not null check (char_length(member_id) <= 32),
  endpoint      text not null check (char_length(endpoint) between 20 and 1000 and endpoint like 'https://%'),
  p256dh        text not null check (char_length(p256dh) between 80 and 100),
  auth          text not null check (char_length(auth) between 16 and 32),
  created_date  timestamptz not null default now(),
  updated_date  timestamptz not null default now()
);

alter table group_push_subs enable row level security;
revoke all on table group_push_subs from public, anon, authenticated;
create index if not exists group_push_subs_group_idx on group_push_subs (group_id, member_id);
