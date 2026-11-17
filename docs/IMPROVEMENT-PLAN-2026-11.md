# BillTap improvement plan, November 2026

This plan comes from the independent audit (November 2026) and the repository's
own [`AUDIT-2026-11.md`](./AUDIT-2026-11.md). The rule throughout: **keep the
architecture and harden what is there.** No rewrites. Each step lists who does
it: **Code** means a change in this repository, **Owner** means a dashboard or
account change only the account holder can make.

Status key: ✅ done on branch `claude/blissful-bohr-2d1y7c` (not live until merged and deployed) · 🟡 partly done · ⬜ not started · 👤 owner action

Phases 1–2 were deployed to production on 2026-11-16 (Cloudflare version `07b19256`, PR #80). Phase 3 was deployed the same day (version `d3f4b7fc`, PR #81). Phase 4 is in the Week 4 pull request.

**Deploy order for the Phase 1–2 code:** migration `0032_daily_budget.sql` is **applied to production** (2026-11-15), so the branch is safe to deploy.

---

## Phase 1 (week 1): protect the endpoints that cost money

| # | Step | Who | Status |
|---|------|-----|--------|
| 1.1 | Set hard monthly spend caps: Google AI Studio / Cloud billing budget on the Gemini key, Anthropic console spend limit, Twilio usage trigger that suspends at a fixed amount. This is the only control that cannot be bypassed. | Owner | 👤 |
| 1.2 | Rate limiter **fails closed** on endpoints that spend money (scan, SMS alert, lead email, uploads, demos, finance AI) when the limiter binding is missing or errors. Ordinary reads still fail open so diners are never locked out. | Code | ✅ |
| 1.3 | Per-participant limits key on **IP + participant id**, so rotating the `X-BillTap-Participant` header no longer resets the limit. | Code | ✅ |
| 1.4 | **Daily global budget** for AI scans, the Claude fallback, and SMS alerts, counted atomically in Postgres (migration `0032_daily_budget.sql`). Fails closed. Caps set by `DAILY_SCAN_BUDGET` and `DAILY_SMS_BUDGET` (defaults 500 and 100). Diners see "split evenly instead", never an error page. | Code | ✅ |
| 1.5 | **Cloudflare Turnstile** on the receipt scanner and the restaurant lead form, verified by the Worker. Off until `TURNSTILE_SECRET_KEY` and `VITE_TURNSTILE_SITE_KEY` are set, so it can be deployed safely before the widget exists. | Code + Owner | ✅ code · 👤 create the widget |
| 1.6 | Supabase Auth hardening (SEC-001, SEC-015): "Confirm email" on; minimum password length 12 with letters, digits and symbols; security notification emails on for password, email address and sign-in method changes; CAPTCHA left off (it would break magic-link sign-in). **Leaked-password protection is still off** per the Supabase advisor because it requires the Pro plan. | Owner | ✅ done 2026-11-15 · 👤 leaked-password protection after upgrading to Pro |
| 1.7 | Archive the stray Stripe prices: the two "DO NOT SELL" one-time prices, the three $0 prices, the duplicate $149 price (SEC-025). | Owner | 👤 |
| 1.8 | **Reconcile diner Pro pricing.** Live Stripe has one active diner price, $3.99/mo (`price_1U5Qol…`), and no $0.99 price: the $0.99 was a stale code comment, now fixed. Site and README already said $3.99. Owner: confirm `STRIPE_PRO_PRICE_ID` in the Worker is that price id. No yearly price exists, so the $29/yr toggle stays hidden (correctly) until one is created. | Code + Owner | ✅ code · 👤 confirm env var |
| 1.9 | Apply migration `0032_daily_budget.sql` to production, then deploy. | Owner | ✅ migration applied 2026-11-15 and verified (RLS on, no guest grants, service-role-only execute, cap enforced) · 👤 deploy |
| 1.10 | **Alarms reach a person.** The protection alarms (limiter missing or failing, budget unavailable or exhausted, Turnstile down, backup unencrypted, paid subscription matching no account) were log lines only. `worker/lib/alarm.js` now also sends each to Sentry, at most once a minute per alarm, grouped into one issue each. Add a Sentry alert rule on `alarm:*` issues (or the default high-priority rule covers the critical ones). | Code + Owner | ✅ code · 👤 alert rule |

## Phase 2 (week 2): make operations dependable

| # | Step | Who | Status |
|---|------|-----|--------|
| 2.1 | **Cron check-ins to Sentry** for all four scheduled jobs (backup, retention, reconcile, monthly report). A job that fails *or never runs* raises an alert. Uses the existing `SENTRY_DSN`; no new secret. | Code | ✅ |
| 2.2 | In Sentry: confirm the four cron monitors appear after the first run and set alert rules on them. Uptime monitor on `/api/health` already exists. | Owner | 👤 |
| 2.3 | **Encrypt backups** with AES-256-GCM before they reach R2, keyed by `BACKUP_ENCRYPTION_KEY`. Without the key the job still runs but logs a `backup_unencrypted` alarm. | Code | ✅ |
| 2.4 | **Complete backup coverage:** add Supabase Auth users (id, email, confirmation and sign-in dates only; no password hashes) to the nightly export. Receipt images and finance uploads remain in Supabase Storage; see 2.6. | Code | ✅ |
| 2.5 | `scripts/decrypt-backup.mjs` to decrypt a backup locally, and a written restore procedure in [`RESTORE.md`](./RESTORE.md). | Code | ✅ |
| 2.6 | R2 lifecycle rule on `billtap-backups` (delete after 60 days). Supabase plan confirmed as **Free**: no point-in-time recovery, so the nightly R2 backup is the main recovery copy until an upgrade to Pro. **Storage objects: recommended no second copy.** Supabase's database backups do not include Storage files (RESTORE.md had said they did; corrected). Receipt images and finance originals are inputs whose results (line items, confirmed figures) are already in the nightly backup, and copying them would keep guest receipts and payroll files past the 30/90 days the privacy policy promises. Reasoning in [`RESTORE.md`](./RESTORE.md). | Owner | 👤 lifecycle rule · ✅ Storage decision written down (owner to confirm) |
| 2.7 | **Rehearse a restore** into a scratch Supabase project using `RESTORE.md`. Record how long it took. A backup that has never been restored is not a recovery plan. | Owner | 👤 |
| 2.8 | Protect `main` in GitHub and require CI to pass. | Owner | 👤 |
| 2.9 | Generate and store `BACKUP_ENCRYPTION_KEY` (`openssl rand -base64 32`) as a Worker secret **and** in a password manager. Losing it makes every encrypted backup unreadable. | Owner | 👤 |

## Phase 3 (week 3): verify the customer journey

| # | Step | Who | Status |
|---|------|-----|--------|
| 3.1 | End-to-end test: scan receipt → claim items → pay → host confirms. On a real phone, iOS Safari and Android Chrome. The automated browser suite (152 tests, phone viewport) covers each step; a real-device run with real Venmo/Cash App is still needed. | Owner | 👤 |
| 3.2 | Failed and abandoned payments. **Found:** after tapping Pay, Venmo/Cash App payers came back to the same Pay button (a second tap reopened the app with the same amount) and had no way to say they had paid. **Fixed:** the hand-off is remembered and the diner is asked "Did your Venmo payment go through?" (Yes / No / Open again), surviving a discarded tab. Host undo of a confirmation already existed. | Code | ✅ |
| 3.3 | Concurrency. **Found:** five diners joining at the same instant lost two of them while every phone was told "joined". **Fixed:** 10 retries with jittered backoff; a write that still cannot land returns 503 "try again" instead of a false 200; two "did my write land" checks that could never pass were corrected. Tests: five simultaneous joiners all survive. | Code | ✅ |
| 3.4 | Scanner never silently trusts the AI total. **Fixed:** the bill is checked against the printed total live on every edit (a tip added at the table does not count), and an itemized bill that does not match cannot be shared until the host taps "Fix the prices" or "Use $X anyway". | Code | ✅ |
| 3.5 | Payment status unmistakable on the host screens. **Fixed:** one shared money summary (back to you / sent, check it / not paid / nobody has claimed) on both host screens; unclaimed dishes are called out in dollars ("that $31.38 stays with you"); plain status words. | Code | ✅ |
| 3.6 | Mobile usability pass on the guest path. New screens were checked at phone size in the browser suite; a full pass on real devices goes with 3.1. | Owner + Code | 🟡 |

## Phase 4 (week 4): prepare for growth

| # | Step | Who | Status |
|---|------|-----|--------|
| 4.1 | Split `worker/routes/functions.js` by domain, API contracts unchanged. **Done:** 4,122 lines became a 158-line router plus eight modules in `worker/routes/fn/` (shared, session-model, restaurant-model, demo-model; splits, restaurants, demos, rooms). Moved verbatim in four commits with the full suite green after each; imports computed by ESLint's scope analyser; every previous export still exported; the same 34 functions served. | Code | ✅ |
| 4.1b | Split `src/pages/Restaurants.jsx` (the audit's second large file). **Done:** 2,681 lines became a 136-line page (form state and submit) plus ten files in `src/pages/restaurants/`: `content.js` (copy and data), `widgets.jsx` (calculators, demo loop, flywheel, image), and eight section components. Moved verbatim by script; a check confirmed every original line is present and the only additions are wrappers and props. The prerendered `/restaurants` HTML is identical before and after, apart from one lazy image's load timing. The copy guards in `src/csp.test.mjs` now read the whole folder, and were checked to still fail on a claim planted in a section file. | Code | ✅ |
| 4.2 | Restaurant reporting. **Done:** a "Last 30 days" section on the dashboard, computed on the server from a 60-day window (`getRestaurantReport`, `shared/restaurant-report.js`): ratings and average with change, complaints with trend and a *recurring* flag, low ratings by shift as a rate, time to pick up an alert, recovery rate vs last month. Counts only, no guest rows. | Code | ✅ |
| 4.3 | Conversion and retention metrics. **Done:** five private SQL views in the `metrics` schema (migration 0033, applied and verified): split funnel by week and split mode, host retention, restaurant funnel, Pro funnel, restaurant activity. See [`METRICS.md`](./METRICS.md), including the first reading: itemized splits settle ~8× as often as even ones, and **no split since 14 September has been joined**. | Code + Owner | ✅ code · 👤 investigate the join drop |
| 4.4 | Controlled restaurant pilot: 3 to 5 venues, weekly check-in, success criteria written down first. Checklist, criteria table and check-in log in [`PILOT.md`](./PILOT.md). | Owner | 👤 |

## Documentation clean-up

| # | Step | Who | Status |
|---|------|-----|--------|
| D.1 | `AUDIT-2026-11.md`: SEC-014 marked fixed in its own section; SEC-010, 011, 012 annotated with what is done and what is still the owner's. | Code | ✅ |
| D.2 | Privacy policy: confirm the Gemini key is on a **paid** tier (Google does not train on paid-tier API data). If it is not, remove the "not used for training" sentence or move to a paid key. State retention: receipt images 30 days, finance uploads per `retention.js`. | Owner | 👤 |
| D.3 | Privacy policy matches the code: Global Privacy Control (neither analytics tag loads) and Cloudflare Turnstile are now disclosed; a test ties each disclosure, and every provider the Worker sends data to, to the code that does it. | Code | ✅ |
| D.4 | **Do Not Sell or Share.** The policy said "we do not sell, no opt-out is required", but marketing pages send page views to Meta, which the CCPA can treat as *sharing*, and only GPC browsers could opt out. **Done:** a "Your privacy choices" control on `/privacy` (opt out / opt back in, remembered per browser, revokes consent in tags already running on the page); `public/analytics.js` loads neither tag after an opt-out, as with GPC; the CCPA paragraph now says *Opt-Out of Sale or Sharing*; a "Your Privacy Choices" link is in every public footer. Tests run the real `analytics.js` with an opt-out stored, and tie the storage key, policy wording and footer links together. Checked in a browser: no tag requests after opting out. | Code | ✅ |

## Deliberately not now

- **Native app store builds.** Decide on a wrapper (Capacitor) versus PWA only after Phase 3 is green, and check the store's in-app purchase rules for the diner Pro subscription before submitting.
- **Household expense tracking.** ~~Stays out of scope.~~ Brought into scope after Phase 4 as **Groups** (roommates, couples, trips): see [`GROUPS.md`](./GROUPS.md).
- **Repeat groups and shared tabs.** Built as Groups, after Phase 4 — see [`GROUPS.md`](./GROUPS.md).

## New configuration introduced by this plan

| Name | Kind | Required | Purpose |
|------|------|----------|---------|
| `DAILY_SCAN_BUDGET` | var | no (default 500) | Max AI receipt scans per UTC day, all callers |
| `DAILY_SMS_BUDGET` | var | no (default 100) | Max SMS alerts per UTC day, all restaurants |
| `DAILY_FINANCE_AI_BUDGET` | var | no (default 100) | Max Claude finance reads (document uploads and combined insights) per UTC day, all restaurants. Added by the post-audit verification. |
| `TURNSTILE_SECRET_KEY` | secret | no | Enables Turnstile verification in the Worker |
| `VITE_TURNSTILE_SITE_KEY` | build var | no | Renders the Turnstile widget in the browser |
| `BACKUP_ENCRYPTION_KEY` | secret | strongly recommended | 32-byte base64 key for AES-256-GCM backups |
| `DAILY_SCAN_BACKUP_BUDGET` | var | no (default 200) | Max Claude fallback reads per UTC day |
| `RATE_LIMIT_FAIL_OPEN` | var | no | Emergency only: `true` lets costly paths run unmetered if the limiter is down |
| `API_RATE_LIMITER_ADDRESS` | binding | in `wrangler.jsonc` | Address-wide backstop, 600/min |
