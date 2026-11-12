# Handing BillTap to a new owner

What a buyer needs in order to run BillTap the day after closing, and what the
seller has to prepare first. Written alongside the
[November 2026 audit](./AUDIT-2026-11.md).

Everything here is taken from the repository and the production database.
Items the seller must fill in are marked **TODO**. They are facts that exist
only in the seller's accounts or paperwork.

## 1. What is being transferred

| Asset | Where it lives | Transfer method |
| --- | --- | --- |
| Source code and history | GitHub `KaiStats/billtap` (personal account) | Transfer the repository to the buyer's organization. Issues, PRs and Actions history move with it. Actions secrets do not. |
| Domain `billtap.app` | **TODO: registrar** | Registrar transfer, or move within Cloudflare if registered there |
| DNS, Worker, R2 bucket | Cloudflare account `5252bacec3a6f67c864d43db51fd27d9` | See section 3 |
| Database, auth users, file storage | Supabase project `skrqxxhoxbrvlviqrhjt` (us-west-2), in a personal organization, named "KaiStats's Project" | Supabase project transfer between organizations |
| Customers, subscriptions, payment methods | Stripe account `acct_1U0OSMRiJY0jzqFs` ("billtap.app") | Stripe account ownership change, or a Stripe-assisted data migration to the buyer's account |
| Transactional email and its sending domain | Postmark and/or Resend **TODO: which is live** | Add the buyer as owner, or re-verify the domain in the buyer's account |
| SMS number | Telnyx **TODO: number** | Telnyx number port between accounts |
| Error tracking | Sentry organization `on1on`, project `javascript-react` (shared with unrelated projects) | Move the project to its own organization and transfer that, or create a new DSN |
| Model API keys | Google AI (Gemini), Anthropic | Not transferable. The buyer creates new keys. |
| Analytics | Google Analytics `G-XEEM8Q99JG`, Meta Pixel `2102574843552117`, Google Search Console | Add the buyer as administrator, then remove the seller |
| Brand, copy, marketing images and video | In the repository under `public/` | Included with the code. See section 6 on image rights. |
| Mailboxes `hello@`, `security@billtap.app` | **TODO: mail host** | Move with the domain |

## 2. Secrets and configuration

Values are never in the repository. Each is set per environment with
`npx wrangler secret put NAME`. The buyer should rotate every one of them at
closing rather than receive the old values.

### Worker secrets (production)

| Name | Purpose | Rotate at |
| --- | --- | --- |
| `SUPABASE_URL` | Project URL | Not secret |
| `SUPABASE_SERVICE_ROLE_KEY` | Full database access. The most sensitive value in the system. | Supabase → Settings → API |
| `SUPABASE_ANON_KEY` | Public key, also in the browser bundle | Same place |
| `STRIPE_SECRET_KEY` | Billing API | Stripe → Developers → API keys |
| `STRIPE_WEBHOOK_SECRET` | Verifies `/api/stripe-webhook` | Stripe → Webhooks → endpoint → roll secret |
| `STRIPE_PRICE_ID` ($149), `STRIPE_FINANCE_PRICE_ID` ($249), `STRIPE_PLATFORM_PRICE_ID` ($349), `STRIPE_ROOM_PRICE_ID` ($99 per room), `STRIPE_PRO_PRICE_ID`, `STRIPE_PRO_ANNUAL_PRICE_ID` | Which prices checkout sells | Not secret |
| `POSTMARK_SERVER_TOKEN` and/or `RESEND_API_KEY` | Email. Postmark is tried first when both are set. | Provider dashboard |
| `TELNYX_API_KEY`, `TELNYX_FROM_NUMBER`, optional `TELNYX_MESSAGING_PROFILE_ID` | SMS alerts to restaurant owners | Telnyx Mission Control portal |
| `GEMINI_API_KEY` | Primary receipt reader | Google AI Studio |
| `ANTHROPIC_API_KEY` | Fallback receipt reader; Financial Intelligence | Anthropic console |
| `QR_SIGNING_SECRET` | Signs split QR tokens. Falls back to `BASE44_MASTER_KEY` if unset: set it. | Any new random value. Outstanding QR tokens expire within 30 minutes. |
| `ERROR_LOG_READ_KEY` | Bearer token for `GET /api/error-log` | Any new random value |
| `REPORT_WEBHOOK_SECRET` | Guards the manual monthly-report trigger | Any new random value |
| `SENTRY_DSN` | Worker error reporting | Sentry project settings |
| `DEMO_OPERATOR_EMAILS` | Comma-separated emails allowed to create sales demos | Replace with the buyer's staff |
| `LEAD_NOTIFY_TO`, `LEAD_NOTIFY_FROM` | Where leads are sent and the From address | Buyer's addresses |
| `PUBLIC_BASE_URL`, `RESTAURANT_TZ`, `FREE_PARTY_LIMIT`, `GEMINI_MODEL`, `CLAUDE_MODEL` | Optional overrides | Not secret |
| `BASE44_*` | Dead. The Base44 backend is no longer used. | Delete |

### GitHub Actions secrets (deploy workflow, `production` environment)

`CLOUDFLARE_API_TOKEN`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
`VITE_SENTRY_DSN`. These do not survive a repository transfer. The buyer
creates a Cloudflare token with Workers edit permission scoped to the one
account.

### Hard-coded values to change if the accounts change

| Value | File |
| --- | --- |
| Cloudflare `account_id`, routes, R2 bucket name | `wrangler.jsonc` |
| `PRODUCTION_SUPABASE_URL` (three places) | `wrangler.jsonc` |
| GA and Meta Pixel ids | `public/analytics.js` |
| Support phone number `(702) 844-0938` | `worker/routes/restaurant-lead.js`, marketing pages |
| `hello@billtap.app`, `security@billtap.app` | Worker routes, `public/.well-known/security.txt`, legal pages |

## 3. Cutover order

Done in this order, nothing is offline and no step depends on a later one.

1. **Before closing.** Seller completes section 5. Buyer creates accounts at
   each vendor.
2. **Code.** Transfer the GitHub repository. Buyer adds the Actions secrets and
   protects `main`.
3. **Database.** Transfer the Supabase project to the buyer's organization.
   The project ref and URL do not change, so nothing needs redeploying. Buyer
   rotates the service-role key and updates the Worker secret immediately
   after.
4. **Cloudflare.** Either add the buyer as Super Administrator on the existing
   account and remove the seller, or move the zone to the buyer's account and
   deploy the Worker there. The second needs a new `account_id` in
   `wrangler.jsonc`, the R2 bucket recreated, and every secret set again.
5. **Stripe.** Change the account owner, or migrate customers with Stripe's
   help. If the account changes, subscription ids change and
   `restaurants.stripe_subscription_id` and
   `profiles.stripe_subscription_id` must be remapped. Recreate the webhook
   endpoint for `https://billtap.app/api/stripe-webhook` with the events
   `checkout.session.completed`, `customer.subscription.*`, `invoice.paid` and
   `invoice.payment_failed`.
6. **Email and SMS.** Re-verify the sending domain (SPF, DKIM, DMARC records)
   in the buyer's account before switching the token. Send a test alert from
   the restaurant dashboard to confirm.
7. **Rotate everything** in section 2 and remove the seller's access at each
   vendor.
8. **Verify.** `GET https://billtap.app/api/health?deep=1` answers 200; a test
   split works end to end; a test checkout in Stripe test mode on staging
   activates a plan; the next morning's backup and retention jobs log success.

## 4. Running it

| Task | Where to look |
| --- | --- |
| Local setup, environments, deploying | `README.md`, `docs/DEPLOY.md` |
| Incidents | `src/RUNBOOK.md` |
| Database schema and its history | `supabase/migrations/` |
| Rooms and multi-location billing | `docs/ROOMS.md` |
| Financial Intelligence | `docs/FINANCIAL-INTELLIGENCE.md` |
| Known issues and their priority | `docs/AUDIT-2026-11.md` |
| Sales-tax exposure by state | `scripts/nexus-report.mjs`, `compliance/` |

Scheduled jobs run daily in UTC: backup 09:00, retention 09:30, billing
reconciliation 10:00, and the monthly report on the 1st at 10:15.

Skills needed to maintain it: JavaScript, React, Cloudflare Workers, Postgres
and Stripe Billing. One engineer part-time is enough at the current size.

## 5. What the seller should finish first

In priority order. The first four change what a buyer's diligence will find.

1. **Close the audit's immediate items**: apply migration 0031, check "Confirm
   email", set spend caps, correct the privacy policy.
2. **Move out of personal accounts.** The repository, Supabase project and
   Cloudflare account are all under one person. Create an organization at each
   vendor now. A buyer cannot take over a personal account, and transfers are
   slower under deadline.
3. **Separate what is not BillTap, and clear what is not for sale.** The
   Sentry project sits in an organization with unrelated projects. In Stripe,
   archive the two "DO NOT SELL" one-time prices, the $0 prices and the
   duplicate $149 price. The production database holds two tables
   from another product (`dnc_registry_cache`, `internal_dnc_list`). Remove
   them or document them. Check each vendor account for other projects sharing
   it.
4. **Legal entity and IP.** `compliance/registrations.json` has an empty
   `legal_name`. A buyer needs to know which entity owns the code, the domain
   and the customer contracts, and that every contributor assigned their work
   to it. **TODO: entity name, state, formation date, IP assignment.**
5. **Add a license notice.** There is no `LICENSE` file. Add a proprietary
   notice and set `"license": "UNLICENSED"` in `package.json` so the
   repository says what it is.
6. **Prove a restore.** Restore last night's backup into a scratch project and
   record the steps and the time taken in the runbook.
7. **Turn on monitoring**: uptime check, cron failure alerts, branch
   protection.
8. **Prepare the numbers from the source systems**: Stripe for revenue, churn
   and customer count; the Supabase tables for restaurants, ratings and splits;
   the vendor invoices for monthly cost. Do not quote figures from memory.

## 6. Questions a buyer will ask

| Question | Answer or where to get it |
| --- | --- |
| Who owns the code? | **TODO** (section 5, item 4). Commits come from one owner's accounts and an AI coding assistant. |
| Are there open-source license obligations? | None beyond attribution. All 102 production packages in `package-lock.json` are MIT, ISC, Apache-2.0, BSD-3-Clause, 0BSD or Unlicense; there is no copyleft code. Fonts are under the SIL Open Font License (`public/fonts/OFL.txt`). |
| Who owns the marketing images and video? | They were generated with an AI image service (`scripts/fetch-art.mjs`). **TODO: confirm the plan's commercial-use terms.** AI-generated images may not be protectable by copyright. |
| What personal data is held? | Guest emails and comments where a guest chose to leave them, restaurant owner contacts, receipt images, billing addresses. Guest names and receipt images are redacted or deleted after 30 days. Card numbers are held only by Stripe. |
| Which third parties receive personal data? | Supabase, Cloudflare, Stripe, Postmark or Resend, Telnyx, Google (Gemini), Anthropic, Sentry, Google Analytics, Meta. **TODO: confirm a data processing agreement is accepted with each.** |
| Has there been a security incident? | **TODO.** The audit found no evidence of one in the audit log or error log. |
| Is there a penetration test? | No external test. The November 2026 audit is a code and configuration review. |
| What is owed in sales tax? | Stripe Managed Payments and automatic tax are enabled, with Stripe as the liable party on invoices. `compliance/registrations.json` lists no registrations. Have an accountant confirm what, if anything, remains for the business to file. |
| What are the contracts with restaurants? | The online Terms (`src/pages/Terms.jsx`). **TODO: any signed agreements, and whether they allow assignment.** |
| What breaks if the founder disappears? | Nothing technical, once section 5 items 2 and 7 are done. Until then, every account recovery path leads to one person. |
