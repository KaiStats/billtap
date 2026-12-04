-- 0042 — Guest Recovery: the manager's notes, and what happened when.
--
-- 0027 gave a low rating one status column, overwritten on every tap. That
-- answers "where does it stand" and nothing else: who picked it up, what they
-- offered, that it went to "follow-up needed" on Friday and "recovered" on
-- Monday. A manager covering the next shift has to ask whoever was on.
--
-- One row per thing that happened to a low rating, appended and never edited:
--
--   kind 'status'  the status the manager set (the same values 0027 allows on
--                  guest_ratings.recovery_status). guest_ratings keeps the
--                  current one, so nothing that reads it changes.
--   kind 'note'    what the manager wrote: "comped dessert, guest happy".
--
-- The Worker writes these from updateGuestRecovery, owner-only, and the
-- restaurant comes from the signed-in user, never the request. Nothing else
-- writes here. Notes can name a guest, so like every guest table this one has
-- no policies: only the service role (the Worker) reads or writes it.
--
-- actor_user_id is the signed-in account that did it. Today that is always the
-- owner; it is recorded now so staff accounts, when they come, have a history
-- that already says who.
--
-- No backfill. Ratings handled before this migration keep their current
-- status and pick-up time on guest_ratings, as before; their history starts
-- with the next change. Inventing earlier steps from two timestamps would be
-- a history nobody wrote.
--
-- Retention: as long as the rating. Rows cascade with the rating and with the
-- restaurant (account deletion).
--
-- Idempotent, like every migration here: safe to paste twice.

create table if not exists guest_recovery_events (
  id             text primary key default billtap_id(),
  restaurant_id  text not null references restaurants(id) on delete cascade,
  rating_id      text not null references guest_ratings(id) on delete cascade,
  kind           text not null check (kind in ('status', 'note')),
  status         text check (status is null or status in
                   ('handling', 'recovered', 'partial', 'not_recovered', 'guest_left', 'follow_up')),
  note           text check (note is null or char_length(note) between 1 and 1000),
  actor_user_id  text check (actor_user_id is null or char_length(actor_user_id) <= 64),
  created_at     bigint not null,
  -- Every table here has created_date; the paged reads order by it.
  created_date   timestamptz not null default now(),
  constraint guest_recovery_events_status_shape check ((kind = 'status') = (status is not null)),
  constraint guest_recovery_events_note_shape check ((kind = 'note') = (note is not null))
);

alter table guest_recovery_events enable row level security;
revoke all on table guest_recovery_events from public, anon, authenticated;

create index if not exists guest_recovery_events_rating_idx
  on guest_recovery_events (rating_id, created_at);
create index if not exists guest_recovery_events_restaurant_idx
  on guest_recovery_events (restaurant_id, created_at desc);
