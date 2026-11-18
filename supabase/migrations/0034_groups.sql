-- 0034 — Groups: a running ledger for roommates, couples and trips.
--
-- A split (sessions) is one bill on one evening and is redacted after thirty
-- days. A group is the other half of shared money: rent every month, groceries
-- on Tuesday, a week-long rental house, one person paying another back. It
-- lives as long as the group is used.
--
-- ── Members are names, not accounts ─────────────────────────────────────────
--
-- `groups.members` is a jsonb list of { id, name } and nothing else is needed
-- to be counted. The most-cited reason people abandon the incumbent is having
-- to get every grandparent on a family trip to sign up before their share can
-- be worked out; here one person can keep the books for fourteen and share a
-- read-only link with the rest.
--
-- ── Who may change a group ──────────────────────────────────────────────────
--
-- Same model as a split's host key (sessions.host_key_hash): createGroup mints
-- an edit key, returns it once, and stores only its SHA-256. Anyone holding the
-- key may add and change entries; anyone holding only the group id may read.
-- The id is 128 random bits, the same strength as a split link. A signed-in
-- creator is also stamped in created_by_id and may edit from any device.
--
-- ── Entries are rows, not a jsonb array ─────────────────────────────────────
--
-- A household adds an expense a day for years. Holding them in one jsonb
-- column would make every addition a read-modify-write of the whole history
-- and every concurrent addition a race. As rows, two roommates adding
-- groceries at the same moment are two inserts and cannot collide.
--
-- `paid` and `owed` are { member_id: cents } maps computed by the Worker
-- (shared/group-ledger.js) from `split`, which is kept so an entry can be
-- edited the way it was entered. Amounts are integer cents.
--
-- ── Access ─────────────────────────────────────────────────────────────────
--
-- RLS on and no policies, like every table since 0001: the browser's anon key
-- reads and writes nothing here. All access is through the Worker as
-- service_role, which checks the edit key or the creator itself.
--
-- Idempotent, like every migration here: safe to paste twice.

create table if not exists groups (
  id               text primary key,
  name             text not null check (char_length(name) between 1 and 60),
  kind             text not null default 'other' check (kind in ('home', 'trip', 'couple', 'other')),
  currency         text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  -- [{ id, name, payment?: { method, handle }, left?: bool }]
  members          jsonb not null default '[]'::jsonb check (jsonb_typeof(members) = 'array'),
  -- [{ id, every, start_on, until?, last_on?, template: { ...entry input } }]
  recurring        jsonb not null default '[]'::jsonb check (jsonb_typeof(recurring) = 'array'),
  edit_key_hash    text not null,
  created_by_id    uuid references auth.users(id) on delete set null,
  version          integer not null default 0,
  last_activity_at timestamptz not null default now(),
  created_date     timestamptz not null default now(),
  updated_date     timestamptz not null default now()
);

alter table groups enable row level security;
revoke all on table groups from public, anon, authenticated;

create index if not exists groups_created_by_id_idx
  on groups (created_by_id) where created_by_id is not null;

-- The retention job looks for groups nobody has touched in a long time.
create index if not exists groups_last_activity_at_idx
  on groups (last_activity_at);

create table if not exists group_entries (
  id            text primary key,
  group_id      text not null references groups(id) on delete cascade,
  type          text not null check (type in ('expense', 'payment')),
  description   text not null check (char_length(description) between 1 and 120),
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  paid          jsonb not null check (jsonb_typeof(paid) = 'object'),
  owed          jsonb not null check (jsonb_typeof(owed) = 'object'),
  split         jsonb,
  category      text,
  method        text,
  note          text check (note is null or char_length(note) <= 280),
  occurred_on   date not null default ((now() at time zone 'utc')::date),
  -- Set on entries a recurring rule created, so the rule can be found from them.
  recurring_id  text,
  -- Soft delete, so "Undo" works and a mistaken delete can be recovered by hand.
  deleted_at    timestamptz,
  created_date  timestamptz not null default now(),
  updated_date  timestamptz not null default now()
);

alter table group_entries enable row level security;
revoke all on table group_entries from public, anon, authenticated;

-- Every read of a group is "its entries, newest first".
create index if not exists group_entries_group_occurred_idx
  on group_entries (group_id, occurred_on desc, created_date desc);
