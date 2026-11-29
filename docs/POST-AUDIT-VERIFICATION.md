# Post-audit verification, November 2026

**Second pass: 20 November 2026**, against `main` at `8c4e9af` (PR #95), on
branch `claude/post-audit-reverify-2026-11-20`. The first pass (17 November,
PR #85, merged as `de7ba22`) found and fixed S1–S7; its full text is in git
history at that commit. This version replaces it: everything below was checked
again on today's code, and this time against the live systems too.

Sources: [`AUDIT-2026-11.md`](./AUDIT-2026-11.md),
[`IMPROVEMENT-PLAN-2026-11.md`](./IMPROVEMENT-PLAN-2026-11.md),
[`RESTORE.md`](./RESTORE.md), [`PILOT.md`](./PILOT.md), [`METRICS.md`](./METRICS.md).

**How each claim was checked.**

- **Code:** read on `main` and, where it says so, exercised by a test that ran in this pass.
- **Config:** declared in `wrangler.jsonc` or `.github/workflows/deploy.yml`.
- **Live:** read from the production system itself, **read-only**:
  - Supabase: `SELECT` queries, catalog reads and the security advisor.
  - Stripe: prices and subscriptions (GET).
  - Sentry: issues, cron monitors and alert rules.
  - Cloudflare: Worker metadata and the deployed Worker source.

The first pass could reach only Stripe. No secret value was read or printed.
Nothing was deployed, no migration was applied, nothing in production was
written, and no dashboard was changed. Worker secrets and vars cannot be listed
by any tool in this session, so anything that depends on one is marked
*unverified* unless its effect could be observed live.

**What is deployed.** The production Worker was last deployed at
2026-11-20 19:06:58 UTC by the Deploy workflow (run 44798891247) from
`8c4e9af`, which is the `main` this pass checked. So *code* below is also what
runs in production.

---

## 1. Verified completed controls

### Spending and abuse (Task 1)

| Control | Code | Config | Live |
|---|---|---|---|
| Costly endpoints fail **closed** when their limiter binding is missing or throws (503 `metering_unavailable`); ordinary reads fail open. Only `RATE_LIMIT_FAIL_OPEN=true` overrides. A missing `API_RATE_LIMITER_COSTLY` raises `rate_limiter_costly_binding_missing` (S6). `worker/lib/rate-limit.js`; `worker/rate-limit.test.mjs` passed. | ✅ | ✅ `API_RATE_LIMITER` 60/min, `_COSTLY` 10/min, `_ADDRESS` 600/min, `AUDIT_SAMPLER` 1/min | Bindings: unverified (not listable). Deployed code: ✅ |
| **Every call to a paid provider is metered.** Mapped all outbound calls in `worker/` against `COSTLY` and the daily budgets (table below). Since 17 November, 27 new paths (Groups, saved bills, reminders) were added to the per-caller limiter. The three that send email, store a file or mint an edit key (`createGroup`, `subscribeGroupReminders`, `attachGroupReceipt`) are also in `COSTLY`, which now holds 14 paths. | ✅ | — | — |
| Daily budget is **atomic**: one `INSERT … ON CONFLICT DO UPDATE … WHERE used < cap`, so a refused call does not increment. **Fails closed** on a non-2xx, a throw, or any answer but `true`, raising `daily_budget_unavailable`. | ✅ | defaults in code, no `DAILY_*` var committed | ✅ Live: `consume_daily_budget(text,integer)` exists, is `SECURITY DEFINER`, contains the upsert and the `used <` cap, and is executable by `service_role` only (`anon`/`authenticated`: false). RLS on `daily_budget`; `anon` cannot select it. |
| Gemini: one `scan` unit per attempt, taken **after** image validation and Turnstile, and again for the retry (S3). Claude fallback: one `scan_backup` unit before each call, on both fallback paths. SMS: one `sms` unit before each text from `rating-alert` and `sendTestAlert` (S1); refused → the email still goes. Finance AI: one `finance_ai` unit per document or insight (S2). Push: `push` (5,000/day). Group reminder emails: `group_reminders` (500/day). | ✅ | — | **Not observable.** `daily_budget` has 0 rows, because no split has been created in production since 5 November (§5). The counting path has not run live since the table was made. |
| Turnstile, when `TURNSTILE_SECRET_KEY` is set: a missing or over-long token is refused. The token is verified server-side with the secret and the caller's IP. An unreachable siteverify refuses and raises `turnstile_unavailable`. A build with no site key sends `X-Turnstile-Status: no-site-key`, which raises `turnstile_site_key_missing` and is still refused (S5). Checked before the budget on the scanner. | ✅ `worker/turnstile.test.mjs` passed | Site key comes from GitHub `vars.VITE_TURNSTILE_SITE_KEY` in `deploy.yml` | **Unverified** whether either key is set. No Turnstile alarm in Sentry in 90 days, but there were also no scans, so that proves nothing. |
| Alarms reach Sentry (`worker/lib/alarm.js`), one per minute per alarm key. | ✅ | — | ✅ **Live:** `backup_unencrypted` reached Sentry on 18, 19 and 20 November (issue JAVASCRIPT-REACT-6). **But no person was notified** (§3, N2). |

**Paid-provider map** (every outbound call in `worker/`, excluding tests):

| Provider | Called from | Metered by |
|---|---|---|
| Gemini | `scan-receipt.js` | `COSTLY` + `scan` budget + Turnstile |
| Anthropic (scanner fallback) | `scan-receipt.js` | `COSTLY` + `scan_backup` budget |
| Anthropic (finance) | `finance.js` via `lib/claude.js` | `COSTLY` + `finance_ai` budget |
| Twilio SMS | `rating-alert.js`, `fn/restaurants.js` `sendTestAlert` | `COSTLY` + `sms` budget |
| Postmark email | `rating-alert`, `restaurant-lead`, `waitlist`, `fn/restaurants` (test alert), `fn/group-reminders`, `monthly-report` (cron) | `COSTLY` on every caller-triggered path; `group_reminders` budget on reminders; `restaurant-lead` also behind Turnstile |
| Web push | `fn/group-push.js` (fan-out from group writes) | Group writes counted per caller; `push` budget |
| Frankfurter FX (free, no key) | `fn/groups.js` `getFxRate` | Counted per caller; in-memory cache |
| Stripe | checkout, portal, webhook, reconcile, `pro-annual-price` | Signed-in or signed (webhook); no per-call cost |
| Cloudflare Turnstile | `lib/turnstile.js` | Free |

No expensive public endpoint was found outside these controls. S8 from the
first pass still stands, as designed: Turnstile covers only the scanner and the
lead form.

### Backup and recovery (Task 2)

| Control | Status |
|---|---|
| AES-256-GCM per object, random 96-bit IV, object path bound as AAD, `BTB1` header. A bad key fails the whole job rather than writing plaintext. An absent key writes plaintext and raises `backup_unencrypted`. | ✅ code; `worker/backup-encryption.test.mjs` (round trip, wrong key, renamed folder) passed. **Live: production backups are not encrypted** (§3, N1). |
| Completeness: 19 tables plus Auth users. Restaurant, Session, Receipt, GuestRating, GuestContact, Profile, RestaurantLead, Waitlist, AuditLog, the three Finance tables, and the seven Groups and saved-bill tables added on 18–20 November. Auth users carry no password hashes; demo restaurants and their rows are excluded on purpose. | ✅ code (`ENTITIES` in `worker/routes/nightly-backup.js`) |
| A partial backup is a failure: the manifest records `complete: false`, and the cron check-in is `error`. A subrequest or row cap throws rather than truncating. | ✅ code. ✅ **Live:** Sentry monitor `nightly-backup` is active, and its check-ins on 17, 18, 19 and 20 November are all `ok` (10–47 s). |
| Retention: the code never deletes. Deletion relies on an R2 lifecycle rule (60 days). | **Unverified.** The `billtap-backups` bucket exists (created 2026-08-04, WNAM), but no tool here can read its lifecycle rules. |
| Restore order in `RESTORE.md` | ❌ **was missing all seven Groups tables**. Fixed on this branch, with a test (§3, D3). |

### Payments and splitting (Task 3)

See §4.

### Billing (Task 4)

| Check | Status |
|---|---|
| **Stripe webhook:** HMAC-SHA256 over the raw body, constant-time compare, any `v1` signature (for rotation), 300 s tolerance. It refuses every delivery and raises `stripe_webhook_not_configured` when the secret is missing (S4). State is re-read from Stripe, not taken from the payload. | ✅ code; `worker/stripe-webhook.test.mjs` passed. ✅ **Live, end to end:** Stripe ended the only restaurant subscription (`sub_1USiUs…`, a 30-day trial with no card) at 2026-11-19 19:14:54 UTC. The restaurant row is `plan = cancelled`, with audit action `billing.reconciled` at 19:15:33. That time is not a cron time, so the signed webhook wrote it. |
| **Restaurant checkout:** signed-in only, the restaurant must be the caller's, the price comes from Worker env by a closed tier list (never from the body), rooms are a second line item. | ✅ code |
| **Consumer Pro checkout:** signed-in only, user id from the verified session into Stripe metadata, 409 for an existing Pro user, one trial per person. **Yearly** (added in PR #87, after the first pass) is sold only when `verifyAnnualPrice` reads the configured price from Stripe and finds an active $29.99 every year. Otherwise it is refused (503) and alarmed as `pro_annual_price_invalid`. | ✅ code |
| **Customer portal:** signed-in only, the owner must own the restaurant, the customer is read from the subscription at Stripe. | ✅ code |
| **Reconciliation:** nightly, restaurants **and** consumer Pro (S7). Never invents `active`; a night with any failure checks in as `error`. | ✅ code; `worker/reconcile-billing.test.mjs` passed. Cron health is unverified, because its Sentry monitor is **disabled** (§3, N2). |
| **$3.99 Pro price** | **Site:** `Landing.jsx` copy, FAQ, JSON-LD and pricing card say $3.99/mo with a 14-day trial, and $29.99/yr as "$2.50/mo, billed yearly". **Stripe (live, read-only, active prices):** exactly one $3.99 monthly price, `price_1U5QolRiJY0jzqFsd4nNzEKS` (tax-inclusive), and exactly one $29.99 yearly price, `price_1UcxM8RiJY0jzqFsODyTVThI`. ✅ site, code and Stripe agree. **Not verified:** that the Worker's `STRIPE_PRO_PRICE_ID` and `STRIPE_PRO_ANNUAL_PRICE_ID` name those ids (secrets). Yearly has a live self-check; monthly does not. |
| **Live subscription state** | Stripe holds 3 subscriptions, **all cancelled**: two retired $0.99 Pro test subscriptions from August, and the restaurant trial above. Supabase: 1 profile, 0 on Pro; 2 restaurants (one `cancelled`, one `trial`). No one is paying today. |

---

## 2. Remaining configuration tasks (owner)

Updated from the first pass with what could be seen live today.

| # | Task | Where | Status today |
|---|---|---|---|
| **C5** | **Set `BACKUP_ENCRYPTION_KEY`** as a Worker secret **and** in the password manager. | Cloudflare + password manager | ❌ **Confirmed not set.** Backups on 18–20 November raised `backup_unencrypted`. |
| **C7** | **Sentry:** (a) re-enable the `retention`, `reconcile-billing` and `group-reminders` cron monitors, which are disabled with no check-ins; (b) add one for `monthly-report` (none exists); (c) add an alert rule that notifies on `alarm:*` issues at **warning** level and above. The existing rules cover "high priority" only, and `backup_unencrypted` is a warning: none of the four rules has fired since 27 October. If the monitors are disabled because of the plan's monitor limit, that is the decision to make. | Sentry | ❌ live |
| C1 | Hard spend caps at Google AI (Gemini), Anthropic and Twilio. Every in-code control assumes this backstop. | Provider consoles | Unverified |
| C2 | Confirm `STRIPE_PRO_PRICE_ID` = `price_1U5QolRiJY0jzqFsd4nNzEKS` and `STRIPE_PRO_ANNUAL_PRICE_ID` = `price_1UcxM8RiJY0jzqFsODyTVThI`. | Cloudflare → Worker → Settings | Unverified (secrets) |
| C3 | Archive the stray **active** Stripe prices: the $0 `price_1USi8C…` (Oct 20), the $0 "14 day trial" `price_1U0UUU…`, and the duplicate $149 `price_1U0U4c…`. **Keep** `price_1U4qlp…`: the only real restaurant checkout (20 October) used it, so it is very likely `STRIPE_PRICE_ID`; confirm before archiving the other. The "DO NOT SELL" $29 one-time price is no longer active. Archive only; never edit a price. | Stripe | 🟡 partly done |
| C4 | Turnstile: create the widget, then set `TURNSTILE_SECRET_KEY` (Worker secret) **and** the GitHub variable `VITE_TURNSTILE_SITE_KEY` together, then redeploy. | Cloudflare + GitHub | Unverified |
| C6 | R2 lifecycle rule: delete `billtap-backups` objects after 60 days. | Cloudflare R2 | Unverified |
| C8 | Rehearse a restore into a scratch project (checklist below). | Supabase scratch project | Not done |
| C9 | Protect `main`, and require CI before merge. | GitHub | Not checked (the Actions and settings APIs are blocked here) |
| C10 | Leaked-password protection (needs Supabase Pro). | Supabase | ❌ Live: the security advisor still flags it. All other advisor findings are informational ("RLS enabled, no policy" on 22 server-only tables, which is the intended deny-all). |
| C11 | Confirm the Gemini key is on a paid tier, or change the privacy policy's "not used for training" sentence. | Google AI Studio | Unverified |
| C12 | **New:** migration `0026_service_style.sql` is not in production's migration history, although its column exists. It was applied outside the CLI. Record it (`supabase migration repair --status applied 0026`) so a future `db push` does not try it again. | Supabase | ❌ live |

### 2a. Restore rehearsal checklist

Into a **scratch** Supabase project only, never production. Follow
[`RESTORE.md`](./RESTORE.md), corrected again in this pass.

- [ ] Start a timer. Note who is doing it and the date.
- [ ] **Encryption:** if C5 is done, use a backup taken after it. Backups written without the key (every night through at least 20 November) are plain `<Entity>.json` objects. For those, skip the decrypt step: `decrypt-backup.mjs` stops with "No .json.enc files", and the restore reads the `.json` files directly.
- [ ] Pick the newest manifest with `"complete": true`. Note its date and `entities` counts (19 tables plus Auth users).
- [ ] Download every object in `objects`, keeping the folder name exactly as it is in R2.
- [ ] For an encrypted backup: `node scripts/decrypt-backup.mjs <folder>`, and every object prints `ok`. A `FAIL` means a wrong key or a renamed folder.
- [ ] Create the scratch project, then `supabase link` + `supabase db push`. All 40 migrations apply cleanly.
- [ ] Restore Auth users. **Check the restored users kept their original ids**; if not, record it and remap `owner_id` / `user_id` / `created_by_id` by email.
- [ ] Restore the tables in the order in `RESTORE.md` step 6: Restaurant twice, then Profile through CombinedInsight, then Group, GroupEntry, GroupSave, GroupReminderSub, GroupEntryEvent, GroupPushSub, SplitSave.
- [ ] Row counts for all 19 tables plus Auth users match the manifest.
- [ ] Point a local build at the scratch project:
  - an owner signs in by magic link and sees ratings, settings, billing state and (for a Finance restaurant) confirmed months;
  - a restored `/claim?id=` link opens;
  - a restored group opens from its view link with its entries and balances.
- [ ] Stop the timer. Fill in the table at the top of `RESTORE.md`, and fix anything in it that was wrong.
- [ ] Clean up: delete the decrypted files, `unset` the keys, and pause or delete the scratch project.

---

## 3. Security issues discovered

### New in this pass

| ID | Severity | Finding | Status |
|---|---|---|---|
| **N1** | **High** | **Production backups are written unencrypted.** `BACKUP_ENCRYPTION_KEY` is not set. The backups hold guest emails and phone numbers, restaurant alert contacts, Auth user emails, and Finance figures, and every night since at least 18 November they have been stored in R2 as plaintext. The code behaves as designed (an unencrypted backup beats no backup, and it alarms), but the alarm reached no person (N2). | **Owner: C5.** Live evidence: Sentry JAVASCRIPT-REACT-6, 3 events, last 2026-11-20 09:00:58 UTC. After setting the key, consider deleting the plaintext objects or letting the 60-day rule (C6) age them out. |
| **N2** | **Medium** | **Alarms and cron failures reach Sentry but notify no one.** Three of the four cron monitors are disabled, and `monthly-report` has none, so a retention, billing-reconcile, reminder or report job could stop or fail silently. Only `nightly-backup` is watched. The alert rules fire on "high priority" issues, and none has fired since 27 October, so warning-level alarms (`backup_unencrypted`, `rate_limiter_costly_binding_missing`) go unseen. Every protective alarm S1–S6 added depends on this. | **Owner: C7.** No code change needed. |
| **D3** | — | **`RESTORE.md` lost all Groups data.** Groups (18–20 November) added seven tables to the nightly backup (Group, GroupEntry, GroupSave, GroupReminderSub, GroupEntryEvent, GroupPushSub, SplitSave), but `RESTORE.md` was not updated. A restore that followed it would have brought back no group ledgers, reminder opt-ins or saved bills. It is the same class of defect as D1 in the first pass. | **Fixed on this branch:** the seven tables are added to the entity table and step 6, after Auth users and in foreign-key order. **New test** `worker/restore-doc.test.mjs` fails the build when an entity in `ENTITIES` is missing from step 6, or when step 6 restores a table before one it references (read from the migrations). It was checked to fail on the old document. |
| N3 | Info | Migration history drift: `0026_service_style` was applied outside the CLI (C12). | Owner |
| N4 | Info | One probe in `error_log` (2026-10-18): `POST /api/fn/constructor` answered `404 unknown_function`. The handler lookup did not resolve `Object.prototype.constructor`; the guard works. | No action |

### From the first pass, re-checked on today's `main`

| ID | Finding | Status today |
|---|---|---|
| S1 | "Send test alert" was an uncapped SMS relay | ✅ still fixed: `sms` budget and `COSTLY` |
| S2 | Finance AI had no global daily cap | ✅ still fixed: `finance_ai` budget |
| S3 | A Gemini retry was counted once | ✅ still fixed: the retry takes its own unit |
| S4 | Missing webhook secret was silent | ✅ still fixed: `stripe_webhook_not_configured` |
| S5 | Turnstile secret without a site key failed silently | ✅ still fixed: `turnstile_site_key_missing` |
| S6 | Missing costly limiter was silent | ✅ still fixed: `rate_limiter_costly_binding_missing` |
| S7 | Consumer Pro was never reconciled | ✅ still fixed: `reconcilePro` |
| S8 | Turnstile covers 2 of the costly paths | Accepted as designed |
| D1, D2 | Finance tables missing from RESTORE.md; a stale price comment | ✅ still fixed |

---

## 4. Payment and splitting test results

All results are from suites that ran in this pass (phone viewport, headless
Chrome; see Test runs). Real-device runs with real Venmo, Cash App and Zelle
are still the owner's (plan 3.1). No real split has been created in production
since August, so none of this has been exercised by a customer in the
current code.

| Scenario | Result | Evidence (test, file) |
|---|---|---|
| Receipt scan and correction | ✅ | "a scanned receipt lands on the review screen", "a corrected price is reflected in the total immediately", "a failed scan creates no split, so nobody pays against a receipt we could not read" (`scripts/ui.browser.mjs`) |
| Several people claiming items | ✅ | "a second diner claiming does not erase the first diner claim" (`worker/functions.test.mjs`) |
| Tax and tip allocation | ✅ | "a shared item carries its share of tax and tip, and the bill still balances" (`worker/api.test.mjs`) |
| Simultaneous joins | ✅ | "five diners joining and claiming at the same instant all survive", "a join that never lands is reported as busy, not as joined" (`worker/functions.test.mjs`) |
| Venmo, Cash App and Zelle handoffs | ✅ | "tapping Pay hands off to Venmo and asks how it went…", "Cash App shows the memo, then opens on the cashtag with the amount, then asks how it went", "Zelle shows who to send it to, the amount and the memo…" (`scripts/ui.browser.mjs`) |
| Failed and abandoned payments | ✅ | "back from Venmo, 'No, I didn't pay' puts the Pay button back", "a share that changed since Venmo was opened is pointed out" (UI); "a stale handoff is dropped rather than asked about hours later" (`src/paymentHandoff.test.mjs`) |
| Host confirmation and undo | ✅ | "a confirmed diner turns into an undo, and the tally moves", "a host undo after the split finished reaches the diner's open screen" (UI) |
| Refreshing or reopening | ✅ | "the question survives the tab being reloaded while Venmo was open" (UI) |
| Session completion | ✅ | "a split completes only when the host has confirmed every diner" (`worker/confirm-payment.test.mjs`), "a late joiner does not reopen a completed session" (`worker/api.test.mjs`) |
| Even split still asks for a name | ✅ | "an even split still asks, because there is nothing to tap" (UI) |

---

## 5. The zero-join investigation: resolved

**`METRICS.md` reported** 50 splits since 14 September, all even, and none
joined. The first pass found a likely cause in code but had no database access.
This pass ran its diagnostic query, read-only, on production.

**Result: every one of the 50 is a sales-demo tap, not a real split.**

| Week | Even splits | Demo title | $62.40 total | Restaurant deleted | Anyone joined |
|---|---|---|---|---|---|
| 2026-09-14 | 31 | 31 | 31 | 31 | 0 |
| 2026-09-21 | 9 | 9 | 9 | 9 | 0 |
| 2026-09-28 | 2 | 2 | 2 | 2 | 0 |
| 2026-10-26 | 3 | 3 | 3 | 3 | 0 |
| 2026-11-02 | 5 | 5 | 5 | 5 | 0 |

Real and demo sessions by month:

| Month | Real splits | Real splits joined | Demo taps | Rating-only |
|---|---|---|---|---|
| August | 73 | 66 (90%) | 16 | 0 |
| September | **0** | 0 | 40 | 1 |
| October | **0** | 0 | 3 | 0 |
| November | **0** | 0 | 7 | 0 |

**Conclusions, stated plainly:**

1. **Joining is not broken.** In August, when real splits were made, 90% were
   joined. Since 1 September nobody has created a real split, so there was
   nothing to join. The newest session of any kind is from 5 November.
2. **The zero-join number is a metric artifact.** `src/pages/TableEntry.jsx`
   `startRating()` stores each demo tap as an even `kind = 'split'` with a
   $62.40 total. When the demo restaurant expires, its sessions survive with
   `restaurant_id` null, and `metrics.split_funnel` counts them as even splits
   nobody joined.
3. **Not a silent failure to create splits either.** The Worker's error log holds
   one row in total, from 18 October (a probe, N4). None of the unresolved
   Sentry issues from the last 90 days involves creating a split.
   `funnel_counts` (live since today's migration 0040) has no rows yet. Nothing points at a broken create path. The evidence says the
   consumer product has had no organic use since August.
4. **What that means for this audit:** the budgets, Turnstile and the split
   flow have not been exercised by a real customer on the current code. The
   suites in §4 are the only evidence that they work end to end.

> **Update 29 Nov 2026: done, as option B.** Migration `0041_metrics_exclude_demo_taps` (PR #99) was applied to production on 21 Nov with Kai's approval. After applying it, `metrics.split_funnel` showed only the real August weeks, and the grants were unchanged. Option A was not needed.

**Proposed fix, not applied (it changes the sales demo):**

- **Option A (code):** in `src/pages/TableEntry.jsx` `startRating()`, send
  `kind: "rating_only"` for demo tables too. Check first that the alert email
  the demo triggers still reads like a real bill. The demo sends $62.40 on
  purpose so that it does (comment at line ~104), and this also moves demos to
  the 600/hour rating-only cap.
- **Option B (data, owner applies):** a migration that excludes
  `title like '% — demo table'` from `metrics.split_funnel`, or backfills those
  50 rows to `kind = 'rating_only'`.

Either one makes the funnel read zero real splits for September to November,
which is the true number.

---

## 6. Exact files changed, and files proposed for change

**Changed on this branch:**

| File | Change |
|---|---|
| `docs/RESTORE.md` | The seven Groups tables in the entity table and step 6, in foreign-key order; "nineteen tables" in the verify step; a check that a restored group opens (D3) |
| `worker/restore-doc.test.mjs` | New: every backed-up entity is restored, and in an order the foreign keys allow |
| `docs/POST-AUDIT-VERIFICATION.md` | This report |

**Proposed, not changed (each needs the owner's decision):**

| File | For |
|---|---|
| `src/pages/TableEntry.jsx` | Zero-join metric, option A (§5) |
| new `supabase/migrations/0041_*.sql` | Zero-join metric, option B (§5). **Done 21 Nov (PR #99, applied to production).** |
| `worker/routes/create-pro-checkout.js` | Optional: check the monthly price live like yearly, so a wrong `STRIPE_PRO_PRICE_ID` is caught (C2) |

---

## 7. Prioritised next actions

1. **Owner: C5, today.** Set `BACKUP_ENCRYPTION_KEY` (Worker secret and password manager). Production backups of personal data are being written in plaintext every night (N1).
2. **Owner: C7.** Re-enable the three cron monitors, add `monthly-report`, and add an alert rule for warning-level `alarm:*` issues. Until then, every alarm in this report reaches Sentry and stops there (N2).
3. **Owner: C1.** Provider spend caps (Gemini, Anthropic, Twilio): the one control that cannot be bypassed.
4. **Review and merge this branch.** Documentation and a test only; nothing to deploy for it to take effect.
5. ~~**Owner: decide the zero-join fix**~~ Done 21 Nov: option B, migration 0041 (§5).
6. **Owner: C6 + C8.** Add the R2 lifecycle rule; rehearse a restore with the corrected `RESTORE.md`.
7. **Owner: C2 + C3.** Confirm both Pro price ids; archive the three stray prices, keeping `price_1U4qlp…`.
8. **Owner: C4, C9, C10, C11, C12** as time allows.
9. **Product, outside this audit:** no real split since August. The real-phone run (plan 3.1) and the pilot (`PILOT.md`) are what produce the first live evidence for everything above.

---

## 8. Production changes requiring owner approval

Nothing below has been done.

- Setting Worker secrets and vars: `BACKUP_ENCRYPTION_KEY`, `TURNSTILE_SECRET_KEY`, any `DAILY_*` override; confirming both Pro price ids.
- Setting the GitHub variable `VITE_TURNSTILE_SITE_KEY` and redeploying.
- Sentry: re-enabling cron monitors, adding the `monthly-report` monitor, and alert rules.
- Archiving Stripe prices (C3). **No live price is to be edited.**
- Any migration on production Supabase (zero-join option B: since applied, 21 Nov, with approval), and `supabase migration repair` for 0026 (C12).
- Deleting plaintext backup objects from R2 after C5.
- R2 lifecycle rule, GitHub branch protection, provider spend caps, Supabase Pro and leaked-password protection.
- A restore into anything other than a scratch project.
- Deploying any future code change. This branch needs no deploy.

---

## Test runs (2026-11-20, this branch)

| Command | Result |
|---|---|
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm run test:unit` | 1,501 tests: 1,499 pass, 0 fail, 2 skipped. The two skipped are the live-DB smoke tests, which need production credentials. This count includes the 3 new tests in `worker/restore-doc.test.mjs`. |
| `npm run test:boundaries` | 62 / 62 pass |
| `npm run test:ui` | 168 / 168 pass; prerender 16 / 16 routes |
| `npm run test:e2e` | 11 / 11 pass |

**Environment notes.**

- The browser suites ran with `PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/google-chrome`, the system Chrome, because this container cannot download Playwright's own browser build.
- During `test:ui`, requests to Google Tag Manager and Meta were refused by the sandbox's network proxy. No test depends on them, and none failed.
- `lint`, `typecheck`, `test:boundaries`, `test:ui` and `test:e2e` ran before `worker/restore-doc.test.mjs` existed. After adding it, `test:unit`, `lint` and `typecheck` were re-run green. The new file is a Node test, outside the boundary and browser suites.
