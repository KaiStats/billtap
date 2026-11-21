-- Keep the owner's demo taps out of the diner metrics.
--
-- ── What was wrong ──────────────────────────────────────────────────────────
--
-- The sales demo is the owner standing at a prospect's counter, tapping the
-- rating button on a page carrying the prospect's own name. TableEntry's
-- startRating() makes a session for that tap titled "<name> — demo table",
-- kind 'split', total $62.40 and nobody in it. Nobody ever joins it, because
-- nobody is meant to.
--
-- metrics.split_funnel counted every one of them as a split a diner started.
-- On 20 Nov 2026 the view read 50 splits since 14 Sep with a join rate of
-- zero, which looks like the product had stopped working. All 50 were demo
-- taps; there had been no real split since 23 Aug. host_retention had the
-- same problem from the other side: the owner was signed in while demoing,
-- so all 66 demo taps made him a "host" who kept coming back.
--
-- ── Why the title and not the restaurant ────────────────────────────────────
--
-- The restaurant views in 0033 already skip demos by joining restaurants.demo.
-- That cannot work for sessions: the nightly sweep hard-deletes an expired
-- demo restaurant, sessions.restaurant_id is `on delete set null`, and every
-- one of the 66 demo taps on record had already lost its pointer when this was
-- written. The title is the only marker that survives, and retention does not
-- redact it.
--
-- Matching on the title also keeps real splits a diner happened to make at a
-- demo restaurant (a receipt photographed during the pitch) in the count —
-- those are titled from the receipt, not "— demo table" — which is what
-- retention.js says they are: the diner's, not the demo's.
--
-- src/demoTapMetrics.test.mjs pins the suffix to the one TableEntry writes, so
-- the two cannot drift apart silently.
--
-- ── What did not change ─────────────────────────────────────────────────────
--
-- Columns, names and grants. `create or replace view` keeps the grants 0033
-- set, and the column lists below are identical to 0033's.

create or replace view metrics.split_funnel as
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
    and coalesce(title, '') not like '% — demo table'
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

create or replace view metrics.host_retention as
with firsts as (
  select created_by_id, min(created_date) as first_at
  from public.sessions
  where created_by_id is not null
    and coalesce(kind, 'split') = 'split'
    and coalesce(title, '') not like '% — demo table'
  group by 1
)
select date_trunc('week', f.first_at)::date as cohort_week,
       count(*)                              as new_hosts,
       count(*) filter (where exists (
         select 1 from public.sessions s
         where s.created_by_id = f.created_by_id
           and coalesce(s.kind, 'split') = 'split'
           and coalesce(s.title, '') not like '% — demo table'
           and s.created_date >  f.first_at + interval '1 hour'
           and s.created_date <= f.first_at + interval '30 days'
       ))                                    as returned_30d,
       round(count(*) filter (where exists (
         select 1 from public.sessions s
         where s.created_by_id = f.created_by_id
           and coalesce(s.kind, 'split') = 'split'
           and coalesce(s.title, '') not like '% — demo table'
           and s.created_date >  f.first_at + interval '1 hour'
           and s.created_date <= f.first_at + interval '30 days'
       ))::numeric / nullif(count(*), 0), 3) as return_rate
from firsts f
group by 1;
