-- 0032 — Daily global budget for actions that spend money at a provider.
--
-- Rate limits are per caller. A caller who rotates addresses gets a fresh
-- budget per address, so per-caller limits alone cannot bound the bill for
-- Gemini/Claude receipt scans or Twilio SMS. This table counts every such
-- action per UTC day across all callers, and consume_daily_budget() refuses
-- once the day's cap is reached. The Worker treats any failure to reach this
-- function as "refuse" (fail closed).
--
-- One row per (day, bucket). Old rows are tiny and kept for reporting; the
-- retention job may prune them later.

create table if not exists daily_budget (
  day     date    not null,
  bucket  text    not null check (bucket ~ '^[a-z_]{1,32}$'),
  used    integer not null default 0 check (used >= 0),
  primary key (day, bucket)
);

alter table daily_budget enable row level security;
-- No policies: only the service role (which bypasses RLS) touches this table.
revoke all on table daily_budget from public, anon, authenticated;

-- Atomically takes one unit from today's budget for `p_bucket`.
-- Returns true when the action may proceed, false when the cap is reached.
-- A refused call does not increment, so `used` never exceeds the cap.
create or replace function public.consume_daily_budget(p_bucket text, p_cap integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  taken integer;
begin
  if p_cap is null or p_cap < 0 then
    raise exception 'consume_daily_budget: cap must be >= 0, got %', p_cap;
  end if;
  if p_cap = 0 then
    return false;
  end if;

  insert into public.daily_budget as b (day, bucket, used)
  values ((now() at time zone 'utc')::date, p_bucket, 1)
  on conflict (day, bucket) do update
    set used = b.used + 1
    where b.used < p_cap
  returning used into taken;

  -- No row returned means the conflict branch's WHERE refused the update.
  return taken is not null;
end;
$$;

revoke all on function public.consume_daily_budget(text, integer) from public, anon, authenticated;
grant execute on function public.consume_daily_budget(text, integer) to service_role;
