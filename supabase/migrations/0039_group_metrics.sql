-- 0039 — Is anyone using groups? (docs/blueprint/BILLTAP-VS-SPLITWISE.md, Epic 0.2)
--
-- One read-only view in the closed `metrics` schema (see 0033 for why it is
-- closed), counts only:
--
--   select * from metrics.group_funnel order by week desc;
--
-- week                  week the group was created
-- groups_created        groups made that week
-- with_two_entries      ... that have at least 2 live entries (real use)
-- with_payment          ... that have at least one confirmed payment (settling)
-- came_back             ... with an entry dated after the week it was made
-- saved_to_account      ... created by, or saved to, a signed-in account
-- with_history          ... with at least one comment (needs 0038)
-- with_receipt_photo    ... with at least one receipt photo kept (needs 0038)
-- with_push             ... with at least one phone subscribed (needs 0038)
--
-- Apply after 0038. Idempotent.

create or replace view metrics.group_funnel as
select
  date_trunc('week', g.created_date)::date as week,
  count(*) as groups_created,
  count(*) filter (where (select count(*) from public.group_entries e where e.group_id = g.id and e.deleted_at is null) >= 2) as with_two_entries,
  count(*) filter (where exists (select 1 from public.group_entries e where e.group_id = g.id and e.deleted_at is null and e.type = 'payment' and e.status = 'confirmed')) as with_payment,
  count(*) filter (where exists (select 1 from public.group_entries e where e.group_id = g.id and e.deleted_at is null and e.created_date >= date_trunc('week', g.created_date) + interval '7 days')) as came_back,
  count(*) filter (where g.created_by_id is not null or exists (select 1 from public.group_saves s where s.group_id = g.id)) as saved_to_account,
  count(*) filter (where exists (select 1 from public.group_entry_events v where v.group_id = g.id and v.kind = 'comment')) as with_history,
  count(*) filter (where exists (select 1 from public.group_entries e where e.group_id = g.id and e.receipt_path is not null)) as with_receipt_photo,
  count(*) filter (where exists (select 1 from public.group_push_subs p where p.group_id = g.id)) as with_push
from public.groups g
group by 1;

revoke all on metrics.group_funnel from public, anon, authenticated;
grant select on metrics.group_funnel to postgres, service_role;
