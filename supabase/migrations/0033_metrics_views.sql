-- 0033 — Conversion and retention metrics (plan step 4.3).
--
-- Read-only views in their own schema, `metrics`, for the owner to query from
-- the Supabase SQL editor:
--
--   select * from metrics.split_funnel order by week desc;
--   select * from metrics.host_retention order by cohort_week desc;
--   select * from metrics.restaurant_funnel order by signup_month desc;
--   select * from metrics.pro_funnel order by month desc;
--   select * from metrics.restaurant_activity;
--
-- Counts only: no names, emails, amounts per person or ids leave these views.
--
-- Not exposed to the app. PostgREST serves the `public` schema only, and usage
-- on `metrics` is revoked from anon and authenticated, so neither the anon key
-- in the browser nor a signed-in user can read them. They run with the
-- privileges of their owner, which is why the schema itself is closed.
--
-- Caveats, also in docs/METRICS.md:
-- * "scans" comes from daily_budget, which only exists from migration 0032 on.
-- * A trialing restaurant is stored as plan = 'active' (audit SEC-026), so
--   "active" here means active or trialing. Paid versus trialing is Stripe's to
--   say; reconcile with the Stripe dashboard before quoting revenue.
-- * Splits older than 30 days are redacted by the retention job (names and
--   claims removed) but keep their status, which is all these views use.

create schema if not exists metrics;
revoke all on schema metrics from public, anon, authenticated;
grant usage on schema metrics to postgres, service_role;

-- ── Diner funnel: scan → split → someone joined → everyone settled ─────────
-- By split mode, because that survives the 30-day retention job: image_url and
-- items are cleared on old splits, so "made from a photo" cannot be counted
-- after a month. Itemized means the diners claim their own lines (from a scan
-- or typed in); even means one typed total divided by heads.
drop view if exists metrics.split_funnel;
create view metrics.split_funnel as
with weeks as (
  select date_trunc('week', created_date)::date as week,
         count(*)                                                                        as splits_created,
         count(*) filter (where split_mode = 'itemized')                                 as itemized,
         count(*) filter (where status in ('claiming', 'completed'))                     as joined,
         count(*) filter (where status = 'completed')                                    as settled,
         count(*) filter (where split_mode = 'itemized' and status = 'completed')        as itemized_settled,
         count(*) filter (where coalesce(split_mode, 'even') <> 'itemized' and status = 'completed') as other_settled
  from public.sessions
  where coalesce(kind, 'split') = 'split'
  group by 1
),
scans as (
  select date_trunc('week', day)::date as week, sum(used)::bigint as scans
  from public.daily_budget
  where bucket = 'scan'
  group by 1
)
select coalesce(w.week, s.week)                                                  as week,
       s.scans,
       coalesce(w.splits_created, 0)                                             as splits_created,
       coalesce(w.itemized, 0)                                                   as itemized,
       coalesce(w.joined, 0)                                                     as joined,
       coalesce(w.settled, 0)                                                    as settled,
       round(w.joined::numeric  / nullif(w.splits_created, 0), 3)                as join_rate,
       round(w.settled::numeric / nullif(w.joined, 0), 3)                        as settle_rate,
       round(w.itemized_settled::numeric / nullif(w.itemized, 0), 3)             as itemized_settle_rate,
       round(w.other_settled::numeric / nullif(w.splits_created - w.itemized, 0), 3) as even_settle_rate,
       round(w.itemized::numeric / nullif(s.scans, 0), 3)                        as scan_to_split_rate
from weeks w
full join scans s on s.week = w.week;

-- ── Host retention: did a signed-in host start another split within 30 days? ─
create or replace view metrics.host_retention as
with firsts as (
  select created_by_id, min(created_date) as first_at
  from public.sessions
  where created_by_id is not null and coalesce(kind, 'split') = 'split'
  group by 1
)
select date_trunc('week', f.first_at)::date as cohort_week,
       count(*)                              as new_hosts,
       count(*) filter (where exists (
         select 1 from public.sessions s
         where s.created_by_id = f.created_by_id
           and coalesce(s.kind, 'split') = 'split'
           and s.created_date >  f.first_at + interval '1 hour'
           and s.created_date <= f.first_at + interval '30 days'
       ))                                    as returned_30d,
       round(count(*) filter (where exists (
         select 1 from public.sessions s
         where s.created_by_id = f.created_by_id
           and coalesce(s.kind, 'split') = 'split'
           and s.created_date >  f.first_at + interval '1 hour'
           and s.created_date <= f.first_at + interval '30 days'
       ))::numeric / nullif(count(*), 0), 3) as return_rate
from firsts f
group by 1;

-- ── Restaurant funnel: signed up → subscription started → active now ────────
create or replace view metrics.restaurant_funnel as
select date_trunc('month', created_date)::date                         as signup_month,
       count(*)                                                        as signed_up,
       count(*) filter (where stripe_subscription_id is not null)      as subscription_started,
       count(*) filter (where plan in ('active', 'past_due'))          as active_or_trialing_now,
       count(*) filter (where plan = 'past_due')                       as past_due_now,
       round(count(*) filter (where stripe_subscription_id is not null)::numeric
             / nullif(count(*), 0), 3)                                 as subscription_rate
from public.restaurants
where not coalesce(demo, false)
  and not coalesce(reference_account, false)
  and parent_restaurant_id is null
group by 1;

-- ── Diner Pro funnel: accounts → Pro ───────────────────────────────────────
create or replace view metrics.pro_funnel as
select date_trunc('month', created_date)::date                      as month,
       count(*)                                                     as accounts,
       count(*) filter (where plan = 'pro')                         as pro_now,
       count(*) filter (where stripe_subscription_id is not null)   as pro_subscription_started,
       round(count(*) filter (where plan = 'pro')::numeric / nullif(count(*), 0), 3) as pro_rate
from public.profiles
group by 1;

-- ── Restaurant activity: who is actually using it ──────────────────────────
create or replace view metrics.restaurant_activity as
select count(*)                                                     as restaurants,
       count(*) filter (where exists (
         select 1 from public.guest_ratings g
         where g.restaurant_id = r.id
           -- created_at is epoch milliseconds; the window is computed as a
           -- timestamp first, because 30 * 86400000 overflows a 32-bit integer.
           and g.created_at > extract(epoch from now() - interval '30 days') * 1000
       ))                                                           as rated_last_30d,
       count(*) filter (where exists (
         select 1 from public.sessions s
         where s.restaurant_id = r.id
           and s.created_date > now() - interval '30 days'
       ))                                                           as split_last_30d
from public.restaurants r
where not coalesce(r.demo, false)
  and not coalesce(r.reference_account, false);

revoke all on all tables in schema metrics from public, anon, authenticated;
grant select on all tables in schema metrics to postgres, service_role;
