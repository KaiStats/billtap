-- 0043 — Locked expenses (BillTap world-class spec, 11 Dec 2026).
--
-- The spec's answer to "anyone can edit or delete anything": whoever keeps a
-- group's books (the edit link's holders and the signed-in creator, the same
-- people requireEditor already lets change a group) can lock an expense. A
-- locked expense refuses edits and deletes from everyone, those same people
-- included, until one of them unlocks it. Kai chose this first (11 Dec), with
-- per-person roles to follow.
--
--   group_entries.locked   true while locked. Default false, so every
--                          existing entry stays exactly as editable as today.
--   group_entry_events     two more kinds, 'locked' and 'unlocked', so every
--                          lock and unlock is in the expense's history (the
--                          spec's audit log for admin actions).
--
-- Additive only: one column with a default, and a wider check. Nothing is
-- rewritten, nothing is dropped but the old check, which is replaced in the
-- same transaction. Idempotent, like every migration here: safe to paste twice.
--
-- Apply only with Kai's approval (master spec: no migrations without it).
-- Until it is applied, lockGroupEntry fails and nothing else changes: no
-- existing read or write touches the new column.

begin;

alter table group_entries
  add column if not exists locked boolean not null default false;

alter table group_entry_events
  drop constraint if exists group_entry_events_kind_check;

alter table group_entry_events
  add constraint group_entry_events_kind_check check (kind in (
    'created', 'edited', 'deleted', 'restored',
    'payment_reported', 'payment_confirmed', 'payment_rejected',
    'receipt_added', 'receipt_removed', 'comment',
    'locked', 'unlocked'));

commit;
