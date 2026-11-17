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
| Useful features paywalled; payment integrations missing | Settle-up opens **Venmo** (amount and note filled in), **Cash App** (amount filled in) or shows the **Zelle** handle to copy. Debt simplification, every split mode, repeating bills and reminders are all free. |

## Pricing

- **Free:** unlimited groups, people (up to 50 per group), expenses, every
  split mode, receipt scanning, repeating expenses, debt simplification,
  settle-up links, reminders, this-month and last-month insights.
- **Pro, $3.99/month or $29.99/year:** everything already in Pro for splits,
  plus all-time group insights, a month-by-month trend and spreadsheet (CSV)
  export. The gate is on the Insights tab only.

The pricing page shows the yearly option only once `STRIPE_PRO_ANNUAL_PRICE_ID`
is set (see "Owner actions").

## How it works

| Piece | Where |
| --- | --- |
| Money math (split, balances, simplify, recurring dates, categories) | `shared/group-ledger.js`, shared by the Worker and the screen |
| API: `createGroup`, `getGroup`, `listMyGroups`, `updateGroup`, `addGroupEntry`, `updateGroupEntry`, `deleteGroupEntry`, `stopRecurring`, `deleteGroup` | `worker/routes/fn/groups.js` |
| Tables `groups` and `group_entries` | `supabase/migrations/0034_groups.sql` |
| Screens `/groups` and `/g/<id>` | `src/pages/Groups.jsx`, `src/pages/Group.jsx`, `src/components/groups/` |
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

## Owner actions before this is live

1. **Apply `supabase/migrations/0034_groups.sql`** in the production Supabase SQL
   editor, then deploy. Until the migration is applied, every group call
   returns a database error. The rest of the app is unaffected.
2. **Create the yearly Pro price in Stripe:** $29.99/year, recurring, on the
   same product as the $3.99/month price. Then run
   `npx wrangler secret put STRIPE_PRO_ANNUAL_PRICE_ID` (or set it as a var)
   with the new price id. The yearly toggle appears on `/split-bills#pricing`
   by itself once that is set.
3. Optional: add a Sentry alert on `retention` failures with `step: groups`.

## Not built yet

- Emailed or texted reminders on a schedule. Reminders today go through the
  phone's share sheet, so they need no member contact details and no consent
  flow. Scheduled reminders would need both.
- Multiple currencies. The `currency` column exists, but everything is USD.
- Paying through BillTap (Stripe Connect). Settle-up hands off to Venmo, Cash
  App and Zelle, and records the payment when someone says it went through.
- Bank connections.
- Native iPad split screen. The web app already works in iPad Split View and
  Slide Over, because it is a web page.
