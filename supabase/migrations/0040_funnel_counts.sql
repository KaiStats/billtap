-- 0040 — Can a guest get into a split? (docs/blueprint/BILLTAP-VS-SPLITWISE.md, Epic 0.1)
--
-- From the week of 14 September 2026 no split was joined by anyone, and there
-- was no record of whether guests reached a split and failed, or never came.
-- This counts each step of a guest joining, one number per step per UTC day
-- (the steps are listed in shared/funnel.js; the check below must match it,
-- and src/funnel.test.mjs fails if it does not).
--
-- Nothing personal is stored: no split, no name, no participant, no address.
--
--   select * from metrics.join_funnel order by day desc;
--
-- Idempotent.

create table if not exists funnel_counts (
  day    date   not null,
  step   text   not null check (step in (
           'guest_opened', 'guest_not_found', 'guest_load_failed',
           'join_asked', 'join_sent', 'join_ok', 'join_full', 'join_failed',
           'paid_reported')),
  count  bigint not null default 0 check (count >= 0),
  primary key (day, step)
);

alter table funnel_counts enable row level security;
revoke all on table funnel_counts from public, anon, authenticated;

-- One atomic increment. Security definer so the Worker's service role can call
-- it through PostgREST; nobody else can execute it.
create or replace function public.count_funnel_step(p_step text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.funnel_counts as f (day, step, count)
  values ((now() at time zone 'utc')::date, p_step, 1)
  on conflict (day, step) do update set count = f.count + 1;
end;
$$;

revoke all on function public.count_funnel_step(text) from public, anon, authenticated;
grant execute on function public.count_funnel_step(text) to service_role;

-- One row per day, one column per step, with the two rates worth watching.
create or replace view metrics.join_funnel as
select
  day,
  coalesce(sum(count) filter (where step = 'guest_opened'), 0)      as guest_opened,
  coalesce(sum(count) filter (where step = 'guest_not_found'), 0)   as guest_not_found,
  coalesce(sum(count) filter (where step = 'guest_load_failed'), 0) as guest_load_failed,
  coalesce(sum(count) filter (where step = 'join_asked'), 0)        as join_asked,
  coalesce(sum(count) filter (where step = 'join_sent'), 0)         as join_sent,
  coalesce(sum(count) filter (where step = 'join_ok'), 0)           as join_ok,
  coalesce(sum(count) filter (where step = 'join_full'), 0)         as join_full,
  coalesce(sum(count) filter (where step = 'join_failed'), 0)       as join_failed,
  coalesce(sum(count) filter (where step = 'paid_reported'), 0)     as paid_reported,
  round(coalesce(sum(count) filter (where step = 'join_ok'), 0)::numeric
        / nullif(sum(count) filter (where step = 'guest_opened'), 0), 3) as join_rate
from public.funnel_counts
group by day;

revoke all on metrics.join_funnel from public, anon, authenticated;
grant select on metrics.join_funnel to postgres, service_role;
