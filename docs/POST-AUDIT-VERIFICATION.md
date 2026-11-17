# Post-audit verification, November 2026

Checked against `main` at `90228a0` (PR #84) on 2026-11-17, on branch
`claude/post-audit-verification`. **Updated the same day:** findings S2–S7, the
stale-screen issue and the Cash App fix are now fixed on this branch too (see
§3 and §6). Sources: [`AUDIT-2026-11.md`](./AUDIT-2026-11.md),
[`IMPROVEMENT-PLAN-2026-11.md`](./IMPROVEMENT-PLAN-2026-11.md),
[`RESTORE.md`](./RESTORE.md), [`PILOT.md`](./PILOT.md), [`METRICS.md`](./METRICS.md).

**How each claim was checked.** *Code* means read in this repository and, where
it says so, exercised by a test that ran here. *Config* means declared in
`wrangler.jsonc`. *Live* means read from the production system itself. Only
Stripe could be read live (read-only, active prices). Cloudflare secrets and
vars, Sentry, Supabase, R2 and the provider consoles were **not** reachable
from this session, so anything that depends on them is marked *unverified*.
No secret value was read or printed. Nothing was deployed and no dashboard
was changed.

---

## 1. Verified completed controls

### Spending and abuse (Task 1)

| Control | Code | Config | Live |
|---|---|---|---|
| Costly endpoints fail **closed** when their limiter is missing or throws (503 `metering_unavailable`); ordinary reads fail open. `RATE_LIMIT_FAIL_OPEN=true` is the only override. `worker/lib/rate-limit.js` `rateLimit()`; tests in `worker/rate-limit.test.mjs`. | ✅ | ✅ `API_RATE_LIMITER` 60/min, `API_RATE_LIMITER_COSTLY` 10/min, `API_RATE_LIMITER_ADDRESS` 600/min, `AUDIT_SAMPLER` 1/min, declared for production, staging and development | unverified |
| Costly set: rating-alert, restaurant-lead, waitlist, createSession, scan-receipt, createReceiptUpload, createDemoRestaurant, extendDemoRestaurant, uploadFinancialDocument, generateCombinedInsights, **and now sendTestAlert** (see §3). | ✅ | — | — |
| Per-participant buckets have an address-wide backstop, so rotating `X-BillTap-Participant` does not escape it. | ✅ | ✅ | unverified |
| Daily budget is **atomic**: one `INSERT … ON CONFLICT DO UPDATE … WHERE used < cap` in `consume_daily_budget` (migration 0032). A refused call does not increment. RLS on, no grants to `anon`/`authenticated`, execute for `service_role` only. | ✅ | defaults apply: `DAILY_SCAN_BUDGET` 500, `DAILY_SCAN_BACKUP_BUDGET` 200, `DAILY_SMS_BUDGET` 100 (none set in `wrangler.jsonc`) | plan says applied and verified 2026-11-15; not re-checked |
| Budget **fails closed**: a non-2xx, a throw, or any answer other than `true` refuses and raises `daily_budget_unavailable` (critical). | ✅ | — | — |
| Gemini is counted once per scan, **after** the image is validated and Turnstile passes, so a malformed upload or a failed challenge spends nothing. | ✅ (but see the retry note in §3) | — | — |
| Claude fallback is counted in `scan_backup` before each call, on both the "Gemini failed" and the "Gemini's numbers do not add up" paths. | ✅ | — | — |
| SMS from `rating-alert` is counted in `sms` before sending; when refused, the email still goes. | ✅ | — | — |
| Turnstile, when `TURNSTILE_SECRET_KEY` is set: a missing or over-long token is refused; the token is verified server-side with the secret and the caller's IP; an unreachable siteverify refuses and raises `turnstile_unavailable`. Checked before the budget on the scanner. Siteverify tokens are single-use, so a token cannot be replayed. | ✅ | not set in repo (secret) | unverified whether set |
| Alarms reach Sentry (`worker/lib/alarm.js`), de-duplicated to one per minute per alarm key. | ✅ | depends on `SENTRY_DSN` | unverified |

### Backup and recovery (Task 2)

| Control | Status |
|---|---|
| AES-256-GCM per object, random 96-bit IV, object path bound as AAD, `BTB1` header. A bad key fails the whole job rather than writing plaintext; an absent key writes plaintext and raises `backup_unencrypted`. | ✅ code. **Round-tripped here** with a throwaway key: decrypt worked; a renamed folder and a wrong key both fail. |
| Completeness: all 12 data tables plus Auth users (id, email, phone, dates, providers; no password hashes). Demo restaurants and their ratings/contacts are excluded on purpose. Every backed-up table has the column the export sorts by. | ✅ code. Not backed up, by design: `error_log`, `daily_budget`, and Storage files. |
| A partial backup is reported as a failure: the manifest records `complete: false` and lists what failed, and the cron check-in goes to Sentry as `error`. A subrequest or row cap throws rather than silently truncating. | ✅ code |
| Retention: the code never deletes old backups. Deletion relies on an R2 lifecycle rule (60 days, plan step 2.6). | 👤 unverified, owner |
| Restore order in `RESTORE.md` | ❌ **was wrong**, now fixed. See §3. |

### Payments and splitting (Task 3)

See §4.

### Billing (Task 4)

| Check | Status |
|---|---|
| Stripe webhook: HMAC-SHA256 over the raw body, constant-time compare, any `v1` signature accepted (for secret rotation), 300-second tolerance, refuses every delivery when the secret is missing. Subscription state is re-read from Stripe rather than taken from the payload. | ✅ code |
| Restaurant checkout: signed-in only, restaurant must be the caller's, price from Worker env by a closed tier list (never from the request body), rooms billed as a second line item. | ✅ code |
| Consumer Pro checkout: signed-in only, user id goes into Stripe metadata from the verified session, refuses an existing Pro user (409), one trial per person, annual refused unless `STRIPE_PRO_ANNUAL_PRICE_ID` is set. | ✅ code |
| Customer portal: signed-in only, the owner must own the restaurant, customer read from the subscription at Stripe. | ✅ code |
| Reconciliation: nightly, restaurants only, never invents `active`. | ✅ code. **Consumer Pro is not reconciled** (§3). |
| **$3.99 Pro price.** Website (`Landing.jsx` copy, FAQ and JSON-LD), README and `create-pro-checkout.js` all say $3.99/month with a 14-day trial and a 50-person limit; the Worker's `MAX_PARTY` is 50. **Stripe (live, read-only):** exactly one active $3.99 recurring monthly price, `price_1U5QolRiJY0jzqFsd4nNzEKS` (tax-inclusive). No active annual price, so the $29/yr toggle correctly stays hidden. | ✅ site, code and Stripe agree. **Not verified:** that the deployed Worker's `STRIPE_PRO_PRICE_ID` is that id (it is a Cloudflare variable). |

---

## 2. Remaining configuration tasks (owner)

None of these can be done or checked from the repository.

| # | Task | Where | Plan ref |
|---|---|---|---|
| C1 | Hard spend caps at Google AI (Gemini), Anthropic and Twilio. Every in-code control below assumes these exist as the backstop. | Provider consoles | 1.1 |
| C2 | Confirm `STRIPE_PRO_PRICE_ID` in the production Worker is `price_1U5QolRiJY0jzqFsd4nNzEKS`. | Cloudflare → Worker → Settings | 1.8 |
| C3 | Archive the stray Stripe prices still **active** as of today: `price_1U5R8h…` ("DO NOT SELL – one-time $29"), the $0 prices `price_1USi8C…` (created 2026-10-20) and `price_1U0UUU…` ("14 day trial"), and one of the two $149 prices (`price_1U4qlp…` and `price_1U0U4c…`; keep the one `STRIPE_PRICE_ID` points at). Only one "DO NOT SELL" price is still active, not two. **Archive only; do not edit prices.** | Stripe dashboard | 1.7 |
| C4 | Create the Turnstile widget, then set `TURNSTILE_SECRET_KEY` (Worker) **and** `VITE_TURNSTILE_SITE_KEY` (build) together. Setting only the secret makes every scan and lead submission fail, with no alarm (§3, S5). | Cloudflare | 1.5 |
| C5 | `BACKUP_ENCRYPTION_KEY` as a Worker secret **and** in the password manager. | Cloudflare + password manager | 2.9 |
| C6 | R2 lifecycle rule: delete `billtap-backups` objects after 60 days. | Cloudflare R2 | 2.6 |
| C7 | Sentry: alert rule on `alarm:*` issues (now including `turnstile_site_key_missing`, `stripe_webhook_not_configured` and `rate_limiter_costly_binding_missing`); confirm the four cron monitors (`nightly-backup`, `retention`, `reconcile-billing`, `monthly-report`) exist and alert. Without `SENTRY_DSN` every alarm is a log line only. | Sentry | 1.10, 2.2 |
| C8 | Rehearse a restore into a scratch project (checklist in §2a). | Supabase scratch project | 2.7 |
| C9 | Protect `main` and require CI. | GitHub | 2.8 |
| C10 | Supabase leaked-password protection (needs Pro plan). | Supabase | 1.6 |
| C11 | Confirm the Gemini key is on a paid tier, or change the privacy policy's "not used for training" sentence. | Google AI Studio | D.2 |

### 2a. Restore rehearsal checklist

Into a **scratch** Supabase project only. Never production. Follow
[`RESTORE.md`](./RESTORE.md), which was corrected in this pass.

- [ ] Start a timer. Note who is doing it and the date.
- [ ] Pick the newest manifest with `"complete": true`. Note its date and `entities` counts.
- [ ] Download every object in `objects`, keeping the folder name exactly as it is in R2.
- [ ] `node scripts/decrypt-backup.mjs <folder>`: every object prints `ok`. (A `FAIL` means a wrong key or a renamed folder.)
- [ ] Create the scratch project, then `supabase link` + `supabase db push`; all 33 migrations apply cleanly.
- [ ] Restore Auth users. **Check the restored users kept their original ids**; if not, record it and remap `owner_id` / `user_id` / `created_by_id` by email.
- [ ] Restore tables in the order in `RESTORE.md` step 6: Restaurant twice (first pass with `parent_restaurant_id` empty), then Profile, Session, Receipt, GuestRating, GuestContact, RestaurantLead, Waitlist, AuditLog, FinancialUpload, MonthlySnapshot, CombinedInsight.
- [ ] Row counts for all 12 tables plus Auth users match the manifest.
- [ ] A local build pointed at the scratch project: an owner signs in by magic link and sees ratings, settings, billing state and (for a Finance restaurant) confirmed months.
- [ ] A restored `/claim?id=` link opens.
- [ ] Stop the timer. Fill in the table at the top of `RESTORE.md`, and fix anything in it that was wrong.
- [ ] Clean up: delete the decrypted files, `unset` the keys, pause or delete the scratch project.

---

## 3. Security issues discovered

| ID | Severity | Finding | Status |
|---|---|---|---|
| **S1** | **High** | **"Send test alert" was an uncapped SMS relay.** `sendTestAlert` texted the restaurant's `alert_phone` without drawing on the daily `sms` budget, and sat in the ordinary limiter (60/min per address, fails open). Any signed-up account gets a restaurant on trial, can set `alert_phone` to any number, and could press the button in a loop, from rotating addresses without limit. | **Fixed here.** It now takes one unit from the `sms` budget (fails closed, email still goes, the dashboard says "today's text limit is reached"), and is in the costly limiter set (10/min, fails closed). Tests: `worker/onboarding-tools.test.mjs` (2 new), `worker/rate-limit.test.mjs`. |
| **S2** | Medium | **Finance AI has no global daily cap.** `uploadFinancialDocument` (an 8 MB PDF or CSV to Claude) and `generateCombinedInsights` are metered only per address (costly, 10/min). Any new account is on a trial and can switch Finance on with `startFinanceTrial`, so the total is bounded only by the Anthropic console cap (C1). | **Fixed.** Both calls take one unit from a new `finance_ai` daily budget first (default **100 a day across all restaurants**, override with the Worker var `DAILY_FINANCE_AI_BUDGET`). Fails closed with "Document reading has reached today's limit. Your figures are safe; try again tomorrow." Checked before the upload is stored, and not taken when no Claude key is set. Tests in `worker/finance.test.mjs` and `worker/budget.test.mjs`. |
| **S3** | Low | **Gemini retries are counted once.** A stalled first attempt is retried inside one `scan` unit, so the 500/day cap can admit up to about 1,000 Gemini calls in the worst case. | **Fixed.** The retry takes its own unit; with none left the diner gets the usual "busy" (and the even-split fallback) instead of a second Gemini call. Tests in `worker/budget.test.mjs`. |
| **S4** | Low | **A missing `STRIPE_WEBHOOK_SECRET` is a log line, not an alarm.** Every delivery is refused (correctly) but nothing reaches Sentry; Stripe's own failure emails are the only signal. | **Fixed.** Raises `stripe_webhook_not_configured` (critical). Test in `worker/stripe-webhook.test.mjs`. |
| **S5** | Low | **The Turnstile secret without the site key fails silently.** Every scan and lead returns 403 `missing_token`, which is not alarmed, so the scanner just falls back to "split evenly". | **Fixed.** A build with no site key now sends `X-Turnstile-Status: no-site-key`; when the Worker holds the secret it raises `turnstile_site_key_missing` (critical) and still refuses. A forged header can only raise that alarm (once a minute), never admit a request. Tests in `worker/turnstile.test.mjs`. |
| **S6** | Low | **A missing `API_RATE_LIMITER_COSTLY` is silent.** `limiterFor` falls back to the standard 60/min bucket and raises nothing, so money paths would share the read bucket. | **Fixed.** Raises `rate_limiter_costly_binding_missing` (warning) per path; the request is still metered by the standard limiter. Tests in `worker/rate-limit.test.mjs`. |
| **S7** | Low | **Consumer Pro has no reconciliation pass.** `reconcile-billing.js` walks restaurants only; Pro is enforced by the `plan_expires_at` clock (`session-model.js`), so a dropped *cancellation* still lapses at period end, but a dropped *renewal* lapses a paying subscriber to the free 10-person limit, and nothing re-reads Stripe to repair it. Its header also still says "This app has no Stripe webhook", which is no longer true. | **Fixed.** `reconcile-billing.js` now also walks profiles with a subscription, re-reads each from Stripe through the webhook's own `readSubscription`, and writes through its `applySubscription`, with the Pro rule shared in one function (`proPlanFor`). It only applies when the subscription's `metadata.user_id` is that profile; otherwise it reports `user_mismatch`. A 404 is reported as `not_found` and left alone. Rows that already match are not rewritten. The stale header is corrected. Tests in `worker/reconcile-billing.test.mjs` (7 new). |
| **S8** | Info | **Turnstile covers 2 of the 11 costly paths** (scanner, lead form). `rating-alert`, `waitlist`, `createSession` and `createReceiptUpload` rely on the limiter, the budgets and application caps. | Accepted as designed; noted. |
| D1 | — | **`RESTORE.md` lost all Finance data.** The backup includes FinancialUpload, MonthlySnapshot and CombinedInsight, but the entity table and step 6 never restored them. Rooms (migration 0030) can also fail the restaurant self-reference when the newest-first order puts a room before its parent across batches. | **Fixed here**: three tables added; a two-pass restaurant restore. The restore function from the doc was **dry-run against a local stub** to confirm the payloads. |
| D2 | — | **A stale restore comment** in `nightly-backup.js` said Pro could be rebuilt from "the $0.99 price"; no such price is active (Stripe read above). | **Fixed here** (comment only). One more historical "99-cent tier" phrase remains in a comment in `worker/routes/fn/session-model.js`; it is harmless and was left alone. |

---

## 4. Payment and splitting test results

All results are from the automated suites run here (phone viewport, headless
Chromium). Real-device runs with real Venmo and Cash App are still the owner's
(plan 3.1).

| Scenario | Result | Evidence (test names, abbreviated) |
|---|---|---|
| Receipt scan and correction | ✅ | "a scanned receipt lands on the review screen", "a corrected price is reflected in the total immediately", "an item the scan missed can be added by hand", "a low-confidence scan opens the editor by itself", "a failed scan creates no split" |
| Several people claiming items | ✅ | "a second diner claiming does not erase the first diner claim", "a guest joining an item someone else holds splits it", "a settled diner cannot go back and claim more" |
| Tax and tip allocation | ✅ | "a shared item carries its share of tax and tip, and the bill still balances", "a tip preset adds the right amount", "an absurd tax or tip is refused" |
| Simultaneous joins | ✅ | "five diners joining and claiming at the same instant all survive", "a join that never lands is reported as busy, not as joined" |
| Venmo / Cash App / Zelle handoffs | ✅ on this branch (Cash App fixed, see the note below) | "tapping Pay hands off to Venmo and asks how it went", "the question survives the tab being reloaded while Venmo was open" |
| Failed and abandoned payments | ✅ | "back from Venmo, 'No, I didn't pay' puts the Pay button back", "a stale handoff is dropped rather than asked about hours later", "a share that changed since Venmo was opened is pointed out" |
| Host confirmation and undo | ✅ | "a confirmed diner turns into an undo, and the tally moves", "a diner cannot undo the host confirmation by tapping 'I paid' again", "confirming twice is a no-op" |
| Refresh / reopen | ✅ | "the question survives the tab being reloaded", "a diner arriving shows up on the host screen without a refresh" |
| Session completion | ✅ | "a split completes only when the host has confirmed every diner", "a diner saying 'I paid' can never complete the session on their own", "a late joiner does not reopen a completed session" |

**Cash App on `main`.** The Pay button builds an undocumented
`cashapp://cash.app/$tag/amount` link whose web fallback (`cash.app/$tag`)
drops the amount. Cash App cannot carry the memo either, so hosts cannot tell
Cash App payers apart. The server also accepts any handle shape for any app.
**Fixed on this branch** by cherry-picking `8267ade` from
`claude/peaceful-cori-owntl5`: Cash App opens `https://cash.app/$tag/amount`
with the amount filled in, shows and copies the memo first, and the server
checks each handle against its app. Browser tests cover Cash App and Zelle.

**Fixed: stale screen after undo.** `src/hooks/useLiveSplit.js` used to stop
polling once a split was `completed`, so a host undo (which reopens the split)
did not reach a diner's open screen until they reloaded. It now checks a
finished split every 30 seconds instead of never. New browser test: "a host
undo after the split finished reaches the diner's open screen"; the old
"polling stops" test became "polling slows right down".

---

## 5. The zero-join investigation

**What `METRICS.md` reported:** 50 splits since 14 September, all even, none joined.

**What "joined" means in the view.** `metrics.split_funnel` counts a split as
joined when `status in ('claiming','completed')`. A split leaves `waiting` when
**anyone** joins (`joinSession`) **or** the host taps "Claim My Items"
(`updateSplitSettings`). So `waiting` means the host never went on and nobody
ever joined.

**The candidate in `METRICS.md` is ruled out by date.** The even-split
name-gate regression and its test ("an even split still asks") date from
**16 August** (`3a54890`), a month before the drop. No commit near 14 September
touches joining: that day's seven commits are landing-page CSS, fonts and touch
targets.

**A code-level cause that matches the data.** `src/pages/TableEntry.jsx`
`startRating()` creates a session for every one-tap rating from a table tent:

- a real restaurant: `split_mode: "even"`, `kind: "rating_only"`, so it is **excluded** from the funnel;
- a **demo** restaurant (door-to-door sales): `split_mode: "even"`, total $62.40, **no `kind`**, so it is stored as `kind = 'split'` and **counted as an even split that by design nobody joins**.

When a demo expires, retention deletes the restaurant but keeps its sessions
(`restaurant_id` is set to null), and redaction keeps the title and total. So
every demo shown to a prospect adds one permanent "even split, never joined".
If organic diner use stopped around mid-September while demos continued, this
gives exactly the observed shape: all even, zero joins.

**Not proven from here.** There is no database access in this session. Run this
read-only query in the Supabase SQL editor:

```sql
select date_trunc('week', created_date)::date                         as week,
       count(*)                                                        as even_splits,
       count(*) filter (where title like '% — demo table')             as demo_title,
       count(*) filter (where total_amount = 62.4)                     as demo_total,
       count(*) filter (where restaurant_id is null)                   as restaurant_gone,
       count(*) filter (where created_by_id is not null)               as signed_in_host,
       count(*) filter (where jsonb_array_length(participants) = 0)    as nobody_in
from public.sessions
where coalesce(kind, 'split') = 'split'
  and split_mode = 'even'
  and created_date >= '2026-09-14'
group by 1
order by 1;
```

- If `demo_title` ≈ `even_splits`, the drop is demos plus no organic use, not a broken join. The product question becomes acquisition, and the metric needs the fix below.
- If many rows are **not** demos, with a real total and `nobody_in` = all of them, then real hosts are creating even splits and stopping before sharing the QR. Run the real-phone journey (plan 3.1) on the "Split evenly" path first.

**Proposed fix (not applied; it changes the sales demo path):**

1. `src/pages/TableEntry.jsx` `startRating()`: send `kind: "rating_only"` for demo tables too. They already are not bills. This also moves them to the 600/hour rating-only cap from the 100/hour split cap.
2. A new migration (owner applies it) that excludes `title like '% — demo table'` from `split_funnel`, or one-off backfills those rows to `kind = 'rating_only'`, so past weeks read correctly.

---

## 6. Exact files changed, and files proposed for change

**Changed on this branch:**

| File | Change |
|---|---|
| `worker/routes/fn/restaurants.js` | `sendTestAlert` draws on the daily `sms` budget (S1) |
| `worker/lib/rate-limit.js` | `/api/fn/sendTestAlert` added to `COSTLY` (S1) |
| `src/pages/RestaurantDashboard.jsx` | Shows the `daily_budget` reason in plain words (S1) |
| `worker/onboarding-tools.test.mjs`, `worker/rate-limit.test.mjs` | Tests for S1 |
| `docs/RESTORE.md` | Finance tables, two-pass restaurant restore, what is not backed up (D1) |
| `worker/routes/nightly-backup.js` | Comment only: the stale "$0.99 price" (D2) |
| `docs/POST-AUDIT-VERIFICATION.md` | This report |
| `worker/routes/finance.js`, `worker/lib/budget.js` | S2: `finance_ai` daily budget |
| `worker/routes/scan-receipt.js` | S3: the Gemini retry takes its own unit |
| `worker/routes/stripe-webhook.js` | S4 alarm; `readSubscription`, `applySubscription` exported and `proPlanFor` extracted for S7 (behaviour unchanged) |
| `worker/lib/turnstile.js`, `src/lib/turnstile.js` | S5: `X-Turnstile-Status` header and `turnstile_site_key_missing` alarm |
| `worker/lib/rate-limit.js` | S6: `rate_limiter_costly_binding_missing` alarm |
| `worker/routes/reconcile-billing.js` | S7: `reconcilePro`, header corrected |
| `src/hooks/useLiveSplit.js` | Finished splits polled every 30 s instead of never |
| `worker/routes/retention.js` | Same fix for the retention job: `failed` is now the total across every step (orphan sweep, demo sweep, finance-file purge, error-log prune, including a prune the database refused), so any of them failing makes the cron check-in `error`. The session-only count is kept as `sessions_failed`. Four tests in `worker/retention.test.mjs`. |
| `worker/routes/reconcile-billing.js` (again) | Summary now carries `failed: <count>`, which the Sentry cron check reads, so a night with any failure (a subscription Stripe no longer knows, a broken read, a Pro mismatch) checks in as `error` instead of healthy. Two tests in `worker/reconcile-billing.test.mjs`. |
| `shared/payment-apps.js`, `src/pages/Claim.jsx`, `src/pages/SessionHost.jsx`, `src/lib/paymentHandoff.js`, `worker/routes/fn/splits.js` (+ tests) | Cash App, Zelle and per-app handles (cherry-picked `8267ade`) |
| `worker/finance.test.mjs`, `worker/budget.test.mjs`, `worker/turnstile.test.mjs`, `worker/stripe-webhook.test.mjs`, `worker/rate-limit.test.mjs`, `worker/reconcile-billing.test.mjs`, `scripts/ui.browser.mjs` | Tests for the above |

**Proposed, not changed:**

| File | For |
|---|---|
| `src/pages/TableEntry.jsx`; new `supabase/migrations/0034_*.sql` | Zero-join metric (§5) |
| — | Nothing outstanding from the code review; the zero-join metric fix above is the only proposed change left. |

---

## 7. Prioritised next actions

1. **Owner: C1 provider spend caps.** It is the only control that cannot be bypassed, and S2 and S3 lean on it.
2. **Deploy this branch** (S1–S7, the stale-screen fix, Cash App), after review. No migration is needed: `finance_ai` is a new row in the existing `daily_budget` table.
3. **Owner: run the §5 SQL.** It decides whether the zero-join problem is a metric bug or a product problem.
4. **Real-phone run** (plan 3.1) with Venmo, Cash App and Zelle. The Cash App fix is on this branch; `claude/peaceful-cori-owntl5` no longer needs merging separately.
5. **Owner: C5 + C6 + C8.** Set the backup key, add the lifecycle rule, rehearse the restore.
6. **Owner: C7.** Sentry alert rules, so S1–S6-style alarms reach a person.
7. **Owner: C2 + C3.** Confirm the Pro price id; archive the stray prices.
8. Confirm or change the Finance AI cap (default 100 a day; `DAILY_FINANCE_AI_BUDGET`). Expect `reconcile-billing` and `retention` cron alerts now on nights with any failure.
9. **Owner: C4** Turnstile, both keys together.

---

## 8. Production changes requiring owner approval

Nothing below has been done.

- Deploying this branch to the production Worker.
- Any new migration (the §5 metric fix), applied to production Supabase.
- Running the §5 query (read-only, but it is the production database).
- Archiving Stripe prices (C3). **No live price is to be edited.**
- Setting Worker secrets and vars: `TURNSTILE_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY`, any `DAILY_*` override (including the new `DAILY_FINANCE_AI_BUDGET`), and confirming `STRIPE_PRO_PRICE_ID`.
- R2 lifecycle rule, Sentry alert rules, GitHub branch protection, provider spend caps, Supabase Pro / leaked-password protection.
- A restore into anything other than a scratch project.

## Test runs (2026-11-17, this branch, after the S2–S7 fixes)

| Command | Result |
|---|---|
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm run test:unit` | 1,324 tests: 1,322 pass, 0 fail, 2 skipped (the live-DB smoke tests, which need production DB credentials). Re-run after the reconcile and retention cron-status fixes, with lint, typecheck, boundaries (62/62) and E2E (11/11); the UI suite was not re-run for those Worker-only changes. |
| `npm run test:boundaries` | 62 / 62 pass |
| `npm run test:ui` | 156 / 156 pass; prerender 16/16 routes |
| `npm run test:e2e` | 11 / 11 pass |

The first typecheck run after the S7 change failed (two errors in
`stripe-webhook.js`: the Pro patch object's inferred type no longer allowed
the Stripe id fields). Fixed with a JSDoc type annotation; typecheck, lint and
the unit suite were re-run green afterwards. The browser suites ran before
that annotation, which is a type-only comment in Worker code.

`test:ui` and `test:e2e` need Chromium. In this container they ran only with
`PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium`; without it the prerender
step fails because Playwright looks for a different browser build. That is an
environment issue, not a code failure.
