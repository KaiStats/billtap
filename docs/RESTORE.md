# Restoring from the nightly backup

> **Status: not yet rehearsed.** This is the procedure to rehearse into a
> scratch Supabase project (plan step 2.7). Until someone has completed it once
> and recorded the time below, treat it as a draft, and do not use it on
> production without rehearsing first. After the first successful rehearsal,
> fix whatever was wrong here and replace the warning in
> `src/RUNBOOK.md` → Incident 3 with a link to this file.

| Rehearsal | Date | Backup used | Time to restore | Who | Notes |
|-----------|------|-------------|-----------------|-----|-------|
| 1 | | | | | |

## What a backup contains

The cron at 09:00 UTC (`worker/routes/nightly-backup.js`) writes one folder per
day to the R2 bucket `billtap-backups`:

```
billtap-backup-2026-11-15/manifest.json          plain JSON: counts, object list, complete true/false
billtap-backup-2026-11-15/Restaurant.json.enc    one object per entity, AES-256-GCM
billtap-backup-2026-11-15/Session.json.enc
...
billtap-backup-2026-11-15/AuthUser.json.enc      Supabase Auth users (no password hashes)
```

Objects end in `.json` instead of `.json.enc` if `BACKUP_ENCRYPTION_KEY` was
not set that night; the manifest's `encryption` field says which.

**Not in the backup, deliberately:** receipt images (Storage bucket
`receipts`) and finance uploads (bucket `finance-uploads`). They live only in
Supabase Storage, and Supabase's database backups do **not** cover them: those
hold the objects' metadata, not the files. So if the Storage buckets were lost,
the files would be gone.

That is accepted, for two reasons:

- **What they produced is backed up.** A receipt image exists to be read into
  line items, and a finance upload to be read into figures the owner confirms.
  The line items (`receipts`, `sessions`) and the confirmed figures are in the
  nightly backup above. Losing an original means at worst asking for a re-upload.
- **Copying them would break the retention promise.** The privacy policy says
  receipt images are deleted 30 days after a session completes and finance
  originals after 90 days. A second copy in R2, kept 60 days, would keep guest
  receipts and payroll files longer than that.

Revisit this if an original ever has to be kept as a record in its own right,
for example a document that has to be produced later.

| Entity | Table |
|--------|-------|
| AuthUser | `auth.users` (via the Auth admin API) |
| Restaurant | `restaurants` |
| Profile | `profiles` |
| Session | `sessions` |
| Receipt | `receipts` |
| GuestRating | `guest_ratings` |
| GuestContact | `guest_contacts` |
| RestaurantLead | `restaurant_leads` |
| Waitlist | `waitlist` |
| AuditLog | `audit_log` |
| FinancialUpload | `financial_uploads` |
| MonthlySnapshot | `monthly_snapshots` |
| CombinedInsight | `combined_insights` |
| Group | `groups` |
| GroupEntry | `group_entries` |
| GroupSave | `group_saves` |
| GroupReminderSub | `group_reminder_subs` |
| GroupEntryEvent | `group_entry_events` |
| GroupPushSub | `group_push_subs` |
| GuestRecoveryEvent | `guest_recovery_events` |
| SplitSave | `split_saves` |

The last three are Financial Intelligence (migration 0028). They were in the
nightly backup but missing from this table and from step 6, so a restore that
followed this file brought back every restaurant without its confirmed
figures. Corrected in the post-audit verification (November 2026).

The last seven are Groups and saved bills (migrations 0034–0038). The nightly
backup started copying them when Groups shipped, but this table and step 6 were
not updated, so a restore that followed this file brought back no group ledgers,
reminder opt-ins or saved bills. Corrected in the second post-audit check
(20 November 2026). `worker/restore-doc.test.mjs` now fails the build when an
entity in `ENTITIES` (`worker/routes/nightly-backup.js`) is missing from
step 6, so the two cannot drift apart again.

Not backed up, by design: `error_log` (operational, pruned at 90 days by
the retention job) and `daily_budget` (today's spend counters; a restore starts the
day's count from zero, and `metrics.split_funnel` loses its scan counts for
the days before the restore).

## Before an incident

1. `BACKUP_ENCRYPTION_KEY` is in the password manager, not only in Cloudflare.
2. Supabase dashboard → Database → Backups: know whether point-in-time
   recovery is on. If it is, PITR is the first choice for a production
   restore; this backup is the second line.
3. The R2 bucket has a lifecycle rule (plan step 2.6).

## 1. Pick a backup

```bash
npx wrangler r2 object get billtap-backups/billtap-backup-2026-11-15/manifest.json --remote --file manifest.json
cat manifest.json
```

Use the most recent folder whose manifest says `"complete": true`. An
incomplete one names the entities that failed in `failed`.

## 2. Download it

Keep the folder name exactly as in the bucket. The decrypt step authenticates
the object path, so a renamed folder will not decrypt (or pass `--prefix`).

```bash
DAY=billtap-backup-2026-11-15
mkdir -p "$DAY"
for obj in $(node -e "console.log(require('./manifest.json').objects.join('\n'))"); do
  npx wrangler r2 object get "billtap-backups/$obj" --remote --file "$obj"
done
cp manifest.json "$DAY/"
```

## 3. Decrypt it

```bash
read -rs BACKUP_ENCRYPTION_KEY && export BACKUP_ENCRYPTION_KEY
node scripts/decrypt-backup.mjs "$DAY"
```

Each `<Entity>.json.enc` becomes `<Entity>.json` with `{ entity, count, records }`.
The plain files contain guest email addresses: keep them on an encrypted disk
and delete them when finished.

## 4. Prepare the target project

For a rehearsal, create a new Supabase project. Then apply every migration:

```bash
npx supabase link --project-ref <scratch-ref>
npx supabase db push
```

Use the scratch project's URL and **service role** key below. Never point
these steps at production during a rehearsal.

```bash
export SUPABASE_URL=https://<scratch-ref>.supabase.co
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
```

## 5. Restore auth users first

Every `owner_id` / `user_id` references `auth.users`, so users go in before
anything that points at them. Each is created with its original id and a
confirmed email, and no password: owners sign in by magic link as usual.

```bash
node -e '
const { records } = require("./'"$DAY"'/AuthUser.json");
(async () => {
  for (const u of records) {
    const res = await fetch(process.env.SUPABASE_URL + "/auth/v1/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
                 Authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY },
      body: JSON.stringify({ id: u.id, email: u.email, phone: u.phone || undefined, email_confirm: Boolean(u.email_confirmed_at) }),
    });
    console.log(res.status, u.email);
  }
})();'
```

Rehearsal check: confirm in the dashboard that the created users kept their
original ids. If the Auth API ignored `id`, note it in the table above; the
fallback is to remap `owner_id` / `user_id` by email before step 6.

## 6. Restore the tables

In this order, so foreign keys resolve: Restaurant, Profile, Session, Receipt,
GuestRating, GuestContact, RestaurantLead, Waitlist, AuditLog, FinancialUpload,
MonthlySnapshot, CombinedInsight, Group, GroupEntry, GroupSave,
GroupReminderSub, GroupEntryEvent, GroupPushSub, GuestRecoveryEvent, SplitSave.
Upserts on the primary key, so a failed run can be repeated.

GuestRecoveryEvent (migration 0042) points at Restaurant and GuestRating, so
it goes after both.

The Groups tables come after Auth users (step 5), because `groups.created_by_id`,
`group_saves.user_id` and `split_saves.user_id` point at them. Group goes before
everything that points at it, and GroupEntry before GroupEntryEvent, which
points at both.

Restaurant goes in twice. A room (migration 0030) points at its parent through
`parent_restaurant_id`, and the backup is ordered newest first, so with more
than 100 restaurants a room can land in an earlier batch than its parent and
fail the foreign key. The first pass writes every restaurant with that column
empty; the second puts it back.

```bash
restore() {  # restore <Entity> <table> [column to write as null]
  node -e '
  const [entity, table, blank] = process.argv.slice(1);
  const { records: all } = require("./'"$DAY"'/" + entity + ".json");
  const records = blank ? all.map((r) => ({ ...r, [blank]: null })) : all;
  (async () => {
    for (let i = 0; i < records.length; i += 100) {
      const res = await fetch(process.env.SUPABASE_URL + "/rest/v1/" + table, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
                   Authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY,
                   Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(records.slice(i, i + 100)),
      });
      if (!res.ok) { console.error(entity, i, res.status, await res.text()); process.exit(1); }
    }
    console.log("ok", entity, records.length);
  })();' "$1" "$2" "$3"
}
restore Restaurant restaurants parent_restaurant_id
restore Restaurant restaurants
restore Profile profiles
restore Session sessions
restore Receipt receipts
restore GuestRating guest_ratings
restore GuestContact guest_contacts
restore RestaurantLead restaurant_leads
restore Waitlist waitlist
restore AuditLog audit_log
restore FinancialUpload financial_uploads
restore MonthlySnapshot monthly_snapshots
restore CombinedInsight combined_insights
restore Group groups
restore GroupEntry group_entries
restore GroupSave group_saves
restore GroupReminderSub group_reminder_subs
restore GroupEntryEvent group_entry_events
restore GroupPushSub group_push_subs
restore GuestRecoveryEvent guest_recovery_events
restore SplitSave split_saves
```

`financial_uploads.storage_key` will point at files that are not in the
scratch project's Storage (originals are not backed up; see above). The rows
and the confirmed figures still restore; the dashboard just has no original to
download.

## 7. Verify

- Row counts in the scratch project match the manifest's `entities` counts,
  all nineteen tables plus Auth users.
- A restored group opens from its view link with its entries and balances.
- A restaurant with Finance switched on shows its confirmed months.
- Point a local build at the scratch project (`VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`), sign in as a restored owner, and open the
  restaurant dashboard: ratings, settings and billing state appear.
- Open a restored split's `/claim?id=` link: it loads.

Record the date, the backup used and the total time in the table at the top.

## 8. Clean up

Delete the decrypted folder, unset the keys (`unset BACKUP_ENCRYPTION_KEY
SUPABASE_SERVICE_ROLE_KEY`), and pause or delete the scratch project.
