-- 0031_audit_hardening.sql
--
-- Five things the November audit found by reading the live database rather
-- than the migrations. None is exploitable through the API today — every table
-- has RLS on and no policy that would let a guest role through — but each is a
-- lock that was believed to be on and was not.
--
-- Safe to run more than once.

-- ── 1. The Financial Intelligence tables kept every privilege ───────────────
--
-- 0014 and 0019 narrowed anon and authenticated to SELECT on every table that
-- existed then. 0028 created three more, and a new table in `public` inherits
-- the project's default privileges: all of them, for both guest roles. So
-- financial_uploads, monthly_snapshots and combined_insights — the most
-- sensitive rows in the product — were the only tables where anon held INSERT,
-- UPDATE, DELETE and TRUNCATE. RLS with no policy stops the first three.
-- TRUNCATE is not subject to RLS at all; only the absence of an API verb for it
-- stood in the way.
--
-- Nothing in the browser reads these tables: every finance call goes through
-- the Worker on the service role. So the guest roles get nothing here.

revoke all on table public.financial_uploads from anon, authenticated;
revoke all on table public.monthly_snapshots from anon, authenticated;
revoke all on table public.combined_insights from anon, authenticated;

-- ── 2. And so the next table does not repeat it ─────────────────────────────
--
-- The cause, not the instance. Tables and sequences created in `public` from
-- here on grant nothing to the guest roles until a migration says otherwise.
-- Existing grants are untouched.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

-- ── 3. The receipts bucket accepted any file type ───────────────────────────
--
-- The bucket is public and the upload ticket is handed to anybody
-- (createReceiptUpload is unauthenticated by design). With no type allow-list
-- that is anonymous hosting, on this project's storage domain, of whatever a
-- caller cares to upload — an HTML page included — bounded only by the rate
-- limit. Storage serves an object with the type it was uploaded as, so
-- restricting the declared type to images is what stops a page being served.
--
-- src/lib/uploadReceipt.js falls back to image/jpeg when a phone reports no
-- type, so a photo that used to arrive as application/octet-stream still does.

update storage.buckets
set allowed_mime_types = array['image/*']
where id = 'receipts';

update storage.buckets
set allowed_mime_types = array['application/pdf', 'text/csv', 'text/plain']
where id = 'finance-uploads';

-- ── 4. A restaurant was handed to an address nobody had proven ──────────────
--
-- claim_restaurants_for_new_user (0003, 0010) assigns every unowned restaurant
-- whose alert_email matches a new auth user — on INSERT, which is before that
-- user has shown they can read mail at the address. Password sign-up is open
-- to anyone holding the anon key, and the anon key is in the bundle.
--
-- Whether that was reachable depended on one switch in the dashboard
-- (Authentication → Sign In / Providers → "Confirm email"). A handover of a
-- restaurant's guests should not depend on a switch.
--
-- Now it happens when the address is confirmed: on insert if the row arrives
-- confirmed (a magic link, an OAuth identity), otherwise when
-- email_confirmed_at is first set. The Worker's findOrAdoptRestaurant applies
-- the same rule on the request path.

create or replace function public.claim_restaurants_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is null or new.email_confirmed_at is null then
    return new;
  end if;

  update restaurants
  set owner_id = new.id
  where owner_id is null
    and alert_email is not null
    and lower(alert_email) = lower(new.email);

  return new;
exception when others then
  raise warning 'claim_restaurants_for_new_user failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;

revoke execute on function public.claim_restaurants_for_new_user() from public, anon, authenticated;

drop trigger if exists claim_restaurants_on_signup on auth.users;
create trigger claim_restaurants_on_signup
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.claim_restaurants_for_new_user();

-- ── 5. Two foreign keys with no index behind them ───────────────────────────
--
-- Both point at auth.users with ON DELETE SET NULL, so deleting an account
-- scans each table. Free now, a slow account deletion later.

create index if not exists financial_uploads_created_by_idx
  on public.financial_uploads (created_by);
create index if not exists monthly_snapshots_confirmed_by_idx
  on public.monthly_snapshots (confirmed_by);
