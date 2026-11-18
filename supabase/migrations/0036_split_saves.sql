-- 0036 — Bill history a guest chooses to keep in an account.
--
-- A diner's list of past splits lives on their phone (src/lib/splitHistory.js)
-- because asking for an account in the ninety seconds someone is paying for
-- dinner is the wrong trade. That stays the default. This table is the opt-in:
-- a signed-in person who taps "Keep my bill history" gets a row per split, so
-- the list survives a new phone and outlives the split's own 30-day life.
--
-- ── What is kept, and what is not ───────────────────────────────────────────
--
-- A snapshot of the person's OWN view: the bill's title and total, how many
-- people were on it, their own share if they were a diner, and whether they
-- hosted. Nobody else's name or share is copied here. The Worker takes the
-- snapshot from the split itself after checking the caller's host key or
-- participant key, so a client cannot write a history it was not part of.
--
-- Deleted with the account (on delete cascade), or one by one, or all at once
-- with "Stop keeping my history".
--
-- Idempotent, like every migration here: safe to paste twice.

create table if not exists split_saves (
  -- "<user_id>:<session_id>", so the Worker's id-based reads and writes reach
  -- it and one person keeps one row per split.
  id           text primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  session_id   text not null,
  role         text not null default 'guest' check (role in ('host', 'guest')),
  title        text check (title is null or char_length(title) <= 120),
  total        numeric(12, 2),
  my_share     numeric(12, 2),
  people       integer,
  status       text,
  split_date   timestamptz,
  created_date timestamptz not null default now(),
  updated_date timestamptz not null default now(),
  constraint split_saves_id_matches check (id = user_id::text || ':' || session_id)
);

alter table split_saves enable row level security;
revoke all on table split_saves from public, anon, authenticated;

create index if not exists split_saves_user_id_idx on split_saves (user_id, split_date desc);
