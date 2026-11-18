-- 0035 — Groups, round two: payment confirmation, foreign currency, default
-- splits, and groups saved to an account.
--
-- ── A payment someone says they made is not a payment someone received ─────
--
-- `group_entries.status`. An entry recorded by whoever keeps the books (the
-- edit key) is 'confirmed', as before. A payment reported from a view-only
-- link — "I sent Daniela $534 on Venmo" — is 'reported': it shows as on its
-- way and does not move anybody's balance until someone with the edit key
-- confirms it, or marks it 'rejected'. Opening Venmo is not paying, and the
-- ledger says so.
--
-- ── Foreign currency ────────────────────────────────────────────────────────
--
-- `amount_cents` stays in the group's currency, so every balance is still one
-- sum in one currency and nothing downstream changes. An expense paid in
-- another currency also keeps what was printed (`orig_currency`,
-- `orig_amount_cents`) and the rate used (`fx_rate`), so the conversion can be
-- seen and checked rather than trusted.
--
-- ── Saved groups ────────────────────────────────────────────────────────────
--
-- `group_saves`: a signed-in person keeping a group they did not create in
-- their list, on every device, with which member they are. Saving grants no
-- edit rights; it is a bookmark that survives a lost phone.
--
-- Idempotent, like every migration here: safe to paste twice.

alter table group_entries add column if not exists status text not null default 'confirmed';
alter table group_entries add column if not exists orig_currency text;
alter table group_entries add column if not exists orig_amount_cents bigint;
alter table group_entries add column if not exists fx_rate numeric(18, 8);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'group_entries_status_check') then
    alter table group_entries add constraint group_entries_status_check
      check (status in ('confirmed', 'reported', 'rejected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'group_entries_orig_currency_check') then
    alter table group_entries add constraint group_entries_orig_currency_check
      check (orig_currency is null or orig_currency ~ '^[A-Z]{3}$');
  end if;
end $$;

-- How a new expense is split unless somebody changes it: { mode, percents | shares }.
alter table groups add column if not exists default_split jsonb;

create table if not exists group_saves (
  -- "<user_id>:<group_id>", so the Worker's id-based reads and writes reach it
  -- and one person can save one group once.
  id           text primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  group_id     text not null references groups(id) on delete cascade,
  member_id    text,
  created_date timestamptz not null default now(),
  constraint group_saves_id_matches check (id = user_id::text || ':' || group_id)
);

alter table group_saves enable row level security;
revoke all on table group_saves from public, anon, authenticated;

create index if not exists group_saves_group_id_idx on group_saves (group_id);
create index if not exists group_saves_user_id_idx on group_saves (user_id);
