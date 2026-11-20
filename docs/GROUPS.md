# Groups: roommates, couples and trips

A running ledger for people who share money over and over: rent every month,
groceries on Tuesday, a week-long rental house. It is BillTap's answer to
Splitwise, built around the complaints in that app's own reviews.

| Splitwise complaint (App Store reviews) | What BillTap Groups does |
| --- | --- |
| Free accounts are capped on expenses per day, with a wait between entries | No cap and no wait, free. The rate limiter (60 writes a minute per address) stops scripts, not households. |
| "Allow group splitting without requiring everyone to sign up" (14-person family trip, retired relatives) | A member is a name. One person keeps the books; everyone else gets a **view link** that needs no account or app. |
| Two newborns on the trip, so "dividing evenly across total humans doesn't make sense" | **Shares** split: any weight, including 0 and 0.5. Also equal (any subset), exact amounts, percentages, and by item. |
| "Can't itemize an existing photo" (has to photograph a photo on a second screen) | The receipt scanner opens the phone's own chooser (camera, library or files). There is no `capture` attribute. |
| Useful features paywalled; payment integrations missing | Settle-up opens **Venmo** (amount and note filled in), **Cash App** (amount filled in) or shows the **Zelle** handle to copy. Debt simplification, every split mode, repeating bills and reminders (share-sheet, and weekly email for members who opt in) are all free. |

## The seven improvements (round two)

| # | Improvement | What shipped |
| --- | --- | --- |
| 1 | Running Tab 2.0 | Groups are the ledger. A restaurant split's host can **add the bill to a group** from the bill screen (`AddToGroupSheet`, `src/lib/billToGroup.js`): exact shares, unclaimed dishes stay with the host, and diners who already paid at the table get a confirmed payment, so nobody is asked twice. |
| 2 | Smarter scanner | Groups ask for a **detailed read** (`/api/scan-receipt?detail=1`). Discounts and fees come back separately from the items and are shared in proportion, like tax. Lines the model couldn't read clearly are flagged, as are duplicates and $0.00 prices. A duplicate that exactly explains a total mismatch is marked "probably read twice" (`shared/receipt-detail.js`). A line of 3 can be **split into 3**, and a shared plate goes to everyone who had it. Restaurant scans are unchanged. |
| 3 | Settlement center | `/groups` opens on what you owe and are owed **across every group** (totals per currency), plus payments waiting to be confirmed. Payments made from a view link are **reported** ("on its way") and move no balance until the bookkeeper taps *It arrived* or *Not received*. Opening Venmo records nothing; on return the app asks *"Did your Venmo payment go through?"* Any amount can be paid, so a partial payment shows what will still be owed. Cash is a method. |
| 4 | Travel mode | Each group has a currency (145 to pick from; see `CURRENCIES` in `shared/group-ledger.js` for what is left out and why). An expense can be entered in another currency: the ECB rate is suggested and can be overwritten with the card's real rate, the Worker converts once, and both amounts are kept and shown. Trip insights show the whole trip, **cost per person** and **cost per day**. Trips get quick-adds for lodging, flights, gas, dinner and activities. |
| 5 | Household mode | One-tap **Rent, Utilities, Internet, Groceries, Subscription** (repeating monthly where it makes sense), a new Subscriptions category, and a **usual split** per group (e.g. 60/40 by income) that every new expense starts from. |
| 6 | Ask your ledger | An **Ask** tab answers "who owes me the most?", "how much did we spend eating out?", "what did the trip cost?", "who hasn't settled?", "how much did I spend this month?", and the biggest expense, with periods ("last month", "in October", "last 30 days"). It is not a language model: each question maps to an exact sum over confirmed entries (`shared/group-ask.js`), every answer says what it counted, and a question it can't work out gets suggestions, never a guess. It runs on the phone. |
| 7 | Universal guest access | **No account to join** a bill or a group, ever. **Share by QR, text or link** for bills (already there) and groups (QR, text, link, edit link). **Guests save their history only if they choose**: Your Bills offers "Keep my history", which saves each bill this phone can prove a part in (host key or participant key, checked by the Worker) with the person's own share only, including bills older than the phone's 30 days, and "Stop and remove it" deletes it (`worker/routes/fn/history.js`, migration 0036). Groups can be saved to an account too. **Invite into permanent groups**: an invitee who isn't listed taps *Add me* (`joinGroup`: adds one name, no edit rights), and adding a bill to a group ends with *Invite the table*. **No forced subscription**: a Pro creator unlocks Pro for everyone in the group. |

## Pricing

- **Free:** unlimited groups, people (up to 50 per group), expenses, every
  split mode, receipt scanning, repeating expenses, debt simplification,
  settle-up links, reminders, this-month and last-month insights, several payers on one
  expense, spreadsheet (CSV) export of every group, search, receipt photos,
  comments and history on every expense, People (balances per person across
  groups), and your spending this month and last (`/spending`).
- **Pro, $3.99/month or $29.99/year:** everything already in Pro for splits,
  plus all-time group insights and a month-by-month trend, and on `/spending`
  12 months and all time, monthly budgets per category and a JSON download of
  everything. The gate is on the Insights tab only, and a trip's whole-trip cost is
  free. **Group premium:** when the person who made a group has Pro, everyone in
  that group gets the Pro features there, with no subscription of their own.

The pricing page shows the yearly option only once `STRIPE_PRO_ANNUAL_PRICE_ID`
is set (see "Going live").

## How it works

| Piece | Where |
| --- | --- |
| Money math (split, balances, simplify, recurring dates, categories) | `shared/group-ledger.js`, shared by the Worker and the screen |
| API: `createGroup`, `getGroup`, `listMyGroups`, `updateGroup`, `addGroupEntry`, `updateGroupEntry`, `deleteGroupEntry`, `stopRecurring`, `deleteGroup` | `worker/routes/fn/groups.js` |
| Tables `groups` and `group_entries` | `supabase/migrations/0034_groups.sql` |
| Payment status, foreign amounts, default split, `group_saves` | `supabase/migrations/0035_groups_settlement_travel.sql` |
| More API: `reportGroupPayment` (any link), `confirmGroupPayment`, `saveGroup`, `unsaveGroup`, `getFxRate` | `worker/routes/fn/groups.js` |
| Ask, scan detail, bill to group | `shared/group-ask.js`, `shared/receipt-detail.js`, `src/lib/billToGroup.js` |
| Expense history, comments, receipt photos | `shared/group-events.js`, `worker/routes/fn/group-history.js`, `src/components/groups/EntrySheet.jsx`, migration `0038_group_history_receipts.sql` (table `group_entry_events`, column `group_entries.receipt_path`, private bucket `group-receipts`) |
| Search | `shared/search.js` (in a group's Activity tab and across groups on Home, on the phone) |
| People, Spending | `shared/people.js`, `shared/spending.js`, `src/pages/People.jsx`, `src/pages/Spending.jsx` |
| Offline entry | `src/lib/outbox.js`, `client_id` on `addGroupEntry` / `reportGroupPayment` (unique per group, migration 0038), group snapshot in `src/pages/Group.jsx`, app shell fallback in `public/service-worker.js` |
| Push notifications | `worker/lib/webpush.js` (RFC 8291 encryption, checked against the RFC's example; RFC 8292 VAPID), `worker/routes/fn/group-push.js`, table `group_push_subs` (migration 0038), `src/components/groups/NotifyCard.jsx`, `push` / `notificationclick` in `public/service-worker.js` |
| Screens: Home (`/home`, which `/groups` now redirects to), `/add`, `/g/<id>` | `src/pages/Home.jsx`, `src/pages/AddExpense.jsx`, `src/pages/Group.jsx`, `src/components/groups/` |
| Where you stand across groups (Home, settlement center) | `shared/standing.js`, `src/lib/useGroupsOverview.js`, `src/lib/useMyGroups.js` |
| What this phone knows (edit key, which member is "me") | `src/lib/groupStore.js` |

**Access.** This uses the same model as a split's host key. Anyone with the
group id (128 random bits) can read. Changes need the **edit key**, which
`createGroup` returns once and the database keeps only as a SHA-256, or the
signed-in user who created the group. An edit link carries the key in the URL
fragment (`/g/<id>#k=…`). Browsers never send the fragment to a server, and the
page removes it from the address bar as soon as it has been read.

**Amounts are integer cents.** Every split uses largest-remainder rounding, so
shares always add up to the expense exactly. The Worker recomputes every share
from the amount, the payer and the split. It never trusts the browser's numbers.

**Payments are entries.** A payment from A to B is stored as "A paid, B owed".
So a balance is one sum over every entry, and settling up has no separate code
path.

**Repeating expenses** run without a cron job. When anyone opens the group,
`getGroup` adds whatever has come due. Each entry's id comes from the rule and
the date, so two phones opening the group at once cannot double the rent: the
primary key refuses the second insert. Catch-up is capped at 24 entries per
rule.

**Retention.** The nightly retention job deletes a group after 18 months with no
activity. Opening a group counts as activity. Deleting a group in the app
removes it and its entries at once. The privacy policy states both. Both tables
are in the nightly backup.

## Going live

| # | Step | Status |
| --- | --- | --- |
| 1 | Apply migrations `0034_groups`, `0035_groups_settlement_travel` and `0036_split_saves` to production | ✅ Applied 2026-11-18 to `skrqxxhoxbrvlviqrhjt`, in that order. Verified: RLS on, no policies, `anon` and `authenticated` have no access, `service_role` can read and write. A smoke test inserted a group, an expense in euros, a reported payment and a default split, checked that an unknown status is refused and that deleting a group cascades, then rolled everything back. All four tables are empty. |
| 2 | Yearly Pro price and secret | ✅ `price_1UcxM8RiJY0jzqFsODyTVThI`: $29.99, recurring yearly, active, on the "Pro Annual" product (the webhook keys off checkout metadata, not the product, so that is fine). Three earlier attempts are archived: $29.99 *monthly*, $29.99 *one-time*, and the old $29 one-time. `STRIPE_PRO_ANNUAL_PRICE_ID` is set. **Safety check** (`worker/lib/pro-annual-price.js`): the yearly toggle is shown, and yearly is sold, only when Stripe confirms the configured price is active, recurring, every one year, USD and exactly $29.99. Otherwise yearly is hidden, monthly is untouched, and an `alarm:pro_annual_price_invalid` goes to Sentry. |
| 3 | Merge and deploy | ✅ PR #86 merged and deployed 2026-11-18 (Deploy run #33). |
| 3b | Deactivate the Stripe payment link `plink_1UcxNlRiJY0jzqFsyXU1yb05` (`buy.stripe.com/eVq4gB4XW8ZX9cZb7U0Fi08`) | ✅ Confirmed 2026-11-18 via the Stripe API: `active: false`, zero Checkout Sessions ever created through it (so nobody was charged without getting Pro), and the live account has no active payment links at all. (Purchases through a payment link carry no `user_id`, so they would be charged and never get Pro — `billing.unmatched`. BillTap's own Yearly button does not use it.) |
| 4 | Optional: a Sentry alert on `retention` failures with `step: groups`. | 👤 Owner |
| 5 | Apply migration `0038_group_history_receipts.sql` to production **before** deploying the code that uses it. It adds a table, a nullable column and a private bucket, so the code live before it is unaffected. Until it is applied, adding an expense still works (a failed history write is logged, never fatal) but receipt photos and comments return errors. | 👤 Owner |
| 6 | Push notifications: run `node scripts/generate-vapid-keys.mjs` on your own machine and follow what it prints: both values go in as **Worker secrets** (a dashboard var would be erased by the next deploy, because `wrangler.jsonc` has a `vars` block). Keep both in the password manager. Until both are set, push is off and the card is hidden. Optional: `DAILY_PUSH_BUDGET` (default 5000). | 👤 Owner |

The migrations only add tables, plus columns on those new tables, so the code
live before this deploy is unaffected by them. If the deploy is rolled back
(`npm run rollback`), the new tables simply sit unused.

## Not built yet

- Texted reminders. Weekly **email** reminders are built (opt-in by the
  member, see `docs/GROUP-REMINDERS.md`); SMS waits on A2P 10DLC registration.
- Per-person home currencies. A group has one currency for balances; other
  currencies are converted at entry. Zero-decimal currencies (yen, won) are
  stored in hundredths and shown rounded.
- Pay links in other currencies. Venmo and Cash App take dollars, so a group
  kept in euros shows the handle to copy instead.
- Paying through BillTap (Stripe Connect). Settle-up hands off to Venmo, Cash
  App and Zelle, and records the payment when someone says it went through.
- Bank connections.
- Native iPad split screen. The web app already works in iPad Split View and
  Slide Over, because it is a web page.
