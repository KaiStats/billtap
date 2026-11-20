# BillTap vs Splitwise: audit and build blueprint

Written 2026-11-19 against `main` at `e456983` (after PR #90) and the production
Supabase project `skrqxxhoxbrvlviqrhjt`. This document has two jobs:

1. **Audit**: what BillTap actually does today, read from the code and the
   database, compared with what Splitwise actually ships.
2. **Blueprint**: the work, in order, that makes BillTap a real Splitwise
   competitor without touching the restaurant business. Every epic has files,
   data changes, acceptance criteria and tests, so Claude Code can pick one up
   and build it.

Labels used throughout:

- **Observed**: read in the code, returned by a query, or seen in a source.
- **Deduced**: follows from what was observed, but was not run or seen.
- **Owner**: needs Kai (an account, a real phone, a decision).

## Build status (2026-11-20, branch `claude/one-app`)

| Item | State | Where |
| --- | --- | --- |
| 0.1 Join steps counted | ✅ built, tested | `shared/funnel.js`, `worker/routes/fn/funnel.js`, migration 0040, `metrics.join_funnel` |
| 0.1 Real-phone join run | 👤 Owner | two phones, one even and one itemized split |
| 0.2 Group funnel view | ✅ built | migration 0039, `metrics.group_funnel` |
| 0.3 Positioning on `/split-bills` | ✅ built, claims tied to code | `src/pages/Landing.jsx`, `src/consumerClaims.test.mjs` |
| 1.1 One consumer app | ✅ | `/groups` → `/home`; nav Home · People · Add · Spending · Profile; `shared/standing.js` |
| 1.2 Several payers | ✅ | `payerInput`, `ExpenseSheet` |
| 1.3 CSV free | ✅ | `InsightsTab` |
| 1.4 Receipt photo kept | ✅ | `worker/routes/fn/group-history.js`, bucket `group-receipts` (0038) |
| 1.5 Comments and history | ✅ | `group_entry_events` (0038), `EntrySheet` |
| 1.6 Search | ✅ | `shared/search.js`, in a group and on Home |
| 2.1–2.4 People | ✅ with a change, below | `shared/people.js`, `/people` |
| 3.1 Spending | ✅ | `shared/spending.js`, `/spending` |
| 4.1 Push | ✅ off until VAPID keys are set | `worker/lib/webpush.js`, `group-push.js` |
| 4.2 Offline entry | ✅ | `src/lib/outbox.js`, `client_id` (0038) |
| 4.3 PayPal | ✅ format from PayPal's help pages | `shared/payment-apps.js` |
| 4.4 Spanish | ✅ PR on branch `claude/spanish`: every consumer screen, Ask reads Spanish questions, dates by language, switch on Home, Profile and the guest screen; the dictionary loads only on Spanish phones | `shared/i18n.js`, `shared/i18n-es.js`, `src/i18n.test.mjs` |
| 4.5 Currencies | ✅ 145, whole-unit currencies exact | `shared/group-ledger.js` |
| 5 Diners keep a bill in a group | ✅ | `AddToGroupSheet` guest mode on `/claim` |

**Changed from the plan:** People (2.1–2.2) matches people by name across
groups, with separate and merge on the phone, instead of a server table
linking members to accounts. Nothing new about anyone is stored or shared,
and a signed-in person's "which one are you" already travels with their
account, so balances follow them to a new phone. A server link can still be
added if two different people with one name become a real problem.

**Migrations:** 0038, 0039 and 0040 applied to production on 2026-11-20, in
that order, and verified (RLS on, no policies, no client grants, bucket
`group-receipts` private at 2 MB, `count_funnel_step` service-role only). A
smoke test inside a rolled-back transaction confirmed: a repeated client id is
refused, a comment needs a body, a receipt path outside the group's folder is
refused, an unknown join step is refused, both views read, and deleting a
group removes its history. The code may now be deployed.

---

## Part 1. Positioning

**Line:** *The easier way to split, track, and settle shared expenses.*

Splitwise is a ledger: it records who owes whom. BillTap can own the whole life
of a shared expense. Here is each step and where BillTap stands on it today.

| Step | What it means | BillTap today (observed) | Status |
| --- | --- | --- | --- |
| 1. Capture the bill | Photo, screenshot or typed amount | Scanner accepts camera, library or files (no `capture` attribute). Typed expenses in groups. | ✅ Strong |
| 2. Understand the receipt | Items, tax, tip, fees, discounts, checked against the printed total | Gemini read with Claude backup on failure or mismatch; `validateReceiptParse`, `reconcileReceipt`; group scans flag unclear lines, duplicates, $0.00 prices (`shared/receipt-detail.js`) | ✅ Ahead of Splitwise |
| 3. Divide the expense | Equal, exact, percent, shares, by item | Splits: itemized, even, custom. Groups: equal (any subset), exact, percent, shares (0 and 0.5 allowed), by item. Multiple payers in the ledger, **not in the UI**. | 🟡 One gap |
| 4. Track payments | Who said they paid, who confirmed | Splits: `unpaid → pending_verification → paid`. Groups: `reported → confirmed / rejected`. Partial payments allowed. | ✅ Ahead |
| 5. Settle the balance | Fewest payments, hand off to a payment app | `simplifyDebts` (at most n−1 payments). Venmo and Cash App links with amount, Zelle handle to copy. No PayPal. No money moves through BillTap. | 🟡 Add PayPal |
| 6. Remember the transaction | The record, the photo, the conversation | Entries kept 18 months after last activity. Receipt photos are **not** kept with group expenses; restaurant receipt images are deleted after 30 days. No comments, no edit history. Undo delete exists. | 🔴 Weakest step |
| 7. Understand spending over time | My share by category and month, across everything | Per-group insights (this month and last month free; all-time, trend and CSV are Pro). Deterministic Ask tab. **No view across groups and splits.** | 🔴 Missing as a product |

The pitch only holds once steps 6 and 7 exist. That is the center of this
blueprint.

---

## Part 2. The numbers that change the plan (observed in production, 2026-11-19)

| Measure | Value |
| --- | --- |
| Groups ever created | **0** (Groups went live 2026-11-18) |
| Group entries | 0 |
| Splits created in the last 30 days | 8 (last one 2026-11-05) |
| Receipts scanned in the last 30 days | 0 |
| Accounts (`profiles`) | 1 |
| Splits joined by anyone since the week of 2026-09-14 | **0 of 50** (August: 69–89% were joined) |
| Non-demo restaurants | 2, of which 1 has a Stripe subscription id |

What this means (deduced): BillTap does not have a consumer audience yet, and
the one flow that did have one (a diner joining a split) has shown zero joins
for two months. `docs/METRICS.md` already flags this. A regression on even
splits where a guest was never asked to join is described in
`scripts/ui.browser.mjs` ("an even split still asks"); the test was added on
2026-09-14, the same week joins went to zero. Whether production still fails,
or those 50 splits were tests nobody shared, cannot be told from the data.

**So the first epic is not a Splitwise feature. It is proving, on two real
phones, that a stranger can join a split and that a group gets used.** Parity
features on top of a broken join are wasted.

---

## Part 3. Splitwise today (from its App Store listing and reporting, Nov 2026)

**Free (Splitwise's own description, US App Store, version 26.11.1, Nov 8):**
cross-platform apps and web, debt simplification, categories, group totals,
CSV export, comments on expenses, equal/unequal/percent/shares/exact splits,
IOUs, recurring bills (weekly, fortnightly, monthly, yearly), multiple payers
on one expense, total balance with a person across groups, avatars and group
cover photos, activity feed and push notifications, edit history, restore of
deleted groups and bills, Venmo and PayPal payments (US), 100+ currencies,
7+ languages, offline entry.

**Pro (same listing):** 10 GB of receipt storage, OCR scanning and itemizing,
JSON backups, currency conversion, spending-by-category charts, search of the
full history.

**Free-tier limits:** Splitwise's own developer reply says free accounts can
add **four expenses a day**. Reviews and press also report a 10-second wait
between entries and ads. These limits are the most common complaint in its
reviews.

**Price:** varies by country and by store tier. The US App Store lists Pro
purchases at $2.99, $3.99 and $4.99 (monthly tiers) and $29.99 and $39.99
(yearly). Third-party write-ups in 2026 most often quote $4.99 a month or
$39.99 a year; some quote $49.99 a year.

**Known weak spots (from reviews):** cannot itemize from an existing photo;
everyone must sign up; Venmo/PayPal payments assume the same email as the
Splitwise account.

Sources are at the end.

---

## Part 4. Audit of BillTap

### 4.1 Screens and journeys (observed: `src/App.jsx`, `src/components/BottomNav.jsx`)

**Consumer (light theme):**

| Route | Screen | Journey |
| --- | --- | --- |
| `/split-bills` | Consumer landing | Hero is "Scan. Split. Settled." Restaurant-meal framing. |
| `/home` | Home | Scan button, "Your Tab" (open splits, counts only), "Recent Splits". **Does not show any group balance.** |
| `/new-receipt` | Scan or type a bill | Host flow, start of a split |
| `/session-host`, `/receipt-detail` | Host screens | Share QR/link, see who paid, confirm payments, add the bill to a group |
| `/claim` | Guest screen | Join, claim items, pay through Venmo / Cash App / Zelle, report paid |
| `/dashboard` | Bills | Past splits on this phone (30 days), optional "Keep my history" |
| `/groups` | Groups and settlement center | Totals owed and owed to you across groups (per currency), pending payments |
| `/g/:id` | One group | Activity, Balances, Insights, Ask tabs; add expense, settle, people, share, reminders |
| `/reminders` | Email reminder confirm and unsubscribe | |
| `/profile` | Account, Pro | |

Bottom nav: Home, Groups, New Split, Bills, Profile.

**Restaurant (dark theme, separate funnel):** `/` (owner landing), `/restaurants`,
`/new-restaurants`, `/restaurant-dashboard`, `/r/:slug` and `/r/:slug/rate`
(table entry and rating), `/tent/:slug`, `/f/:slug`, `/flyer`, `/new` (demo),
`/guest-recovery-audit`, plus blog, legal and changelog pages.

**Findings:**

- **Two consumer products share one app without a shared home.** A meal split
  (`sessions` table) and a group (`groups` + `group_entries`) are different
  ledgers. Home shows only splits; Groups shows only groups. A person who uses
  both has no single answer to "where do I stand?" (observed).
- The only bridge is the host's *Add the bill to a group* (`AddToGroupSheet`,
  `src/lib/billToGroup.js`). Diners cannot do it (observed).
- `index.html` title and description say "Split Bills in 30 Seconds… restaurant
  bills" (observed). Nothing on the consumer side says "track" or "settle over
  time".

### 4.2 Receipt scanning and calculation (observed: `worker/routes/scan-receipt.js`, `shared/receipt-math.js`, `shared/receipt-detail.js`)

- Model: `GEMINI_MODEL` (default `gemini-2.5-flash`). If Gemini fails, or its
  numbers do not add up (`validateReceiptParse`), one retry on Claude
  (`CLAUDE_MODEL`, default `claude-sonnet-5-5`), counted against its own daily
  budget `scan_backup`.
- Guards: 8 MB cap, Turnstile, daily scan budget (default 500/day), rate limiter
  fails closed on this endpoint.
- Group scans ask for `?detail=1`: discounts and fees separate from items and
  shared in proportion like tax; lines flagged; a duplicate that exactly
  explains a mismatch is called out; a line of 3 can be split into 3.
- Money is integer cents; every split uses largest-remainder rounding so shares
  add up exactly; the Worker recomputes every share and never trusts the
  browser.
- An itemized split that does not match the printed total cannot be shared until
  the host fixes it or accepts the difference.

**Verdict: leave alone.** This is BillTap's strongest technology and is already
better than Splitwise's Pro OCR (which cannot read an existing photo). Only
change: keep the photo with the expense (Epic 1.4).

### 4.3 Running tab and group architecture (observed)

- **Running tab** (`src/lib/runningTab.js`): built from `splitHistory` on the
  phone. It deliberately stores only totals and counts, so it says "2 of 5 paid
  · $84.20" and never invents "you are owed $40.12". Honest, but thin.
- **Groups** (`shared/group-ledger.js`, `worker/routes/fn/groups.js`):
  - `groups.members` is jsonb `[{ id, name }]`. **A member is a name. There is
    no link between a member and an account, or between "Sam" in two groups.**
  - Which member is "me" is stored on the phone (`src/lib/groupStore.js`). The
    settlement center can only count groups where this phone knows who you are.
  - Read access: anyone with the group id (128 random bits). Write access: edit
    key (stored as SHA-256) or the signed-in creator.
  - Payments are entries ("A paid, B owed"), so a balance is one sum.
  - Repeating expenses (`week`, `2weeks`, `month`, `year`) are added when the
    group is opened or by the reminder cron; ids are derived from rule + date so
    two phones cannot double them.
  - Kinds: `home`, `trip`, `couple`, `other`. 37 currencies, ECB rate suggested.
  - New entry ids are made by the Worker (`e_…`), not the client.
  - Delete is a soft delete with undo (`deleted_at`).

**The structural gap (deduced from the above):** Splitwise's "total balance
with a person across groups", its 1:1 friend expenses and its cross-group
activity feed all need a person identity. BillTap has none. That is Epic 2,
and it is the largest change in this plan.

### 4.4 Payments and settlement states (observed: `shared/payment-apps.js`, `worker/routes/fn/groups.js`, session model)

| Flow | States | Who moves it |
| --- | --- | --- |
| Meal split | `unpaid → pending_verification → paid` | Diner reports, host confirms |
| Group | `reported → confirmed` or `rejected` | Anyone with the view link reports; the bookkeeper confirms |

Handoffs: Venmo (amount and note filled), Cash App (amount filled), Zelle
(handle to copy). Opening Venmo records nothing; on return the app asks whether
it went through. Cash is a method. Email reminders (opt-in, weekly) built and
dormant until Postmark stream and `MAIL_POSTAL_ADDRESS` are set.

**Verdict:** the state model is better than Splitwise's (which records a payment
the moment you choose it). Keep it. Add PayPal as a fourth handoff. Do not move
money (see "Leave alone").

### 4.5 Gap matrix

| Splitwise has | Splitwise tier | BillTap | Action |
| --- | --- | --- | --- |
| No daily cap… (it has a 4/day cap) | — | No cap, no wait | **Keep. Lead with it.** |
| Receipt OCR and itemizing | Pro | Free, better, works on existing photos | Keep free |
| Members without accounts | ✗ (everyone signs up) | Names, view links | Keep |
| Multiple payers on one expense | Free | Ledger yes, UI no | **Build (1.2)** |
| Comments on expenses | Free | ✗ | **Build (1.5)** |
| Edit history | Free | ✗ (undo delete only) | **Build (1.5)** |
| Receipt photo stored with expense | Pro (10 GB) | ✗ | **Build (1.4)** |
| CSV export | Free | Pro | **Make free (1.3)** |
| Search full history | Pro | ✗ | **Build free (1.6)** |
| Balance with a person across groups | Free | ✗ (no identity) | **Build (2.1–2.2)** |
| 1:1 expenses with a friend | Free | ✗ | **Build (2.3)** |
| Activity feed across groups | Free | Per group only | **Build (2.4)** |
| Spending by category charts | Pro | Per group, 2 months free | **Build cross-everything (3.1)** |
| Push notifications | Free | ✗ (email reminders only) | **Build (4.1)** |
| Offline entry | Free | ✗ (service worker caches assets only) | **Build (4.2)** |
| PayPal | Free (US) | ✗ | **Build (4.3)** |
| 100+ currencies, conversion | Free list / Pro conversion | 37, ECB rate free | Later (4.5) |
| 7+ languages | Free | English only | Spanish first, later (4.4) |
| JSON backup | Pro | ✗ | Pro, later |
| Native iOS/Android apps | Yes | PWA | **Leave for now** |
| Avatars, cover photos | Free | Colored initials, kind tiles | Leave |

### 4.6 What to improve, build, or leave alone

**Improve:** the join flow (prove it), Home (one place for everything), the
consumer landing and meta copy (the new positioning), CSV moved to free.

**Build:** steps 6 and 7 of the lifecycle (receipt kept, comments, history,
search, personal spending), person identity and friend balances, push, offline,
PayPal.

**Leave alone:**
- The scanner and money math.
- Moving money (no wallet, no stored value, no money-transmitter exposure).
- Bank or card sync.
- Turning Ask into a chatbot. It is exact sums on purpose.
- Native app rewrites. The PWA is fine until there are users asking.
- The restaurant product (`/`, `/restaurants`, `/restaurant-dashboard`,
  `/r/:slug`, finance, guest recovery). Only Epic 5 touches it, and only to
  add a link.
- Any daily cap, wait, or ad. That is the wedge.

---

## Part 5. Blueprint for Claude Code

### 5.0 House rules (read before any epic)

These come from the repo and are not optional.

1. **Read neighboring code first.** Do not guess conventions. Check whether a
   file exists (`git ls-files <path>`) before creating it. Never overwrite a
   file wholesale with a heredoc.
2. **Money:** integer cents, largest-remainder rounding, the Worker recomputes
   every share from inputs. Shared math lives in `shared/` and is imported by
   both the Worker and `src/`.
3. **API:** a new function is a handler in `worker/routes/fn/<domain>.js`,
   exported and registered in `worker/routes/functions.js` (`HANDLERS`). Throw
   `AppError` for user-facing errors. Any endpoint that writes goes in
   `LIMITED` in `worker/lib/rate-limit.js`; anything that costs money also in
   `COSTLY` plus a budget in `worker/lib/budget.js`.
4. **Database:** next migration is `0038_…`. Every new table: RLS on, no
   policies, `revoke all … from public, anon, authenticated`, service role only
   through the Worker. Add it to the entity map in `worker/lib/db.js` and to
   `ENTITIES` in `worker/routes/nightly-backup.js` (`db.test` fails otherwise).
   Add retention to `worker/routes/retention.js` and state it in
   `src/pages/Privacy.jsx` (`src/privacyPolicy.test.mjs` checks).
   **Do not apply migrations to production.** The owner does, after review.
5. **Theme:** consumer pages are bright. Use tokens (`bg-background`,
   `text-foreground`, `var(--card-fill)`, `var(--money-owed)`,
   `var(--money-owe)`, `var(--notice-text)`), never raw hex. QR codes stay on
   `bg-white`. A new consumer route is added to `BRIGHT_EXACT` or
   `BRIGHT_PREFIXES` in `shared/theme.js`. See `docs/THEME.md`.
6. **Copy:** plain words. Never claim a feature that is not live (no SMS
   alerts, no push until 4.1 ships). Contact address is `hello@billtap.app`.
7. **Tests that must pass before a PR:** `npm run test:unit`,
   `npm run test:boundaries`, `npm run typecheck`, `npx eslint . --quiet`,
   `npm run build`, `npm run test:ui` and `node scripts/groups.browser.mjs`
   (here: `PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/google-chrome`). Add tests for
   every new branch of logic; browser tests for every new screen.
8. **Shipping:** one PR per epic item, squash merge. Merging does not deploy;
   deploy is the manual workflow in `.github/workflows/deploy.yml`.
   Restaurant tests must stay green with no edits to them.

### Epic 0. Prove the loop (week 1) — do this first

**0.1 Real-phone join check (Owner + Code).**
- Owner: start one even split and one itemized split on phone A; join each from
  phone B (iOS Safari and Android Chrome); pay with Venmo; confirm on phone A.
  Record pass/fail per step in `docs/PILOT.md` or a new run log.
- Code: if any step fails, reproduce in `scripts/ui.browser.mjs`, fix, ship.
- Code: add a client log event at each step of the guest path (`join_shown`,
  `join_submitted`, `join_ok`, `join_failed` with reason) through the existing
  `src/lib/clientLog.js`, so the next drop is visible in a day, not two months.
- **Done when:** both splits show as joined and settled in
  `metrics.split_funnel`, and the four events appear in the log.

**0.2 Group funnel view.**
- Migration `0038_group_metrics.sql`: view `metrics.group_funnel` by week —
  groups created, groups with ≥2 entries, with ≥1 payment, with an entry on a
  day after creation (came back), saved to an account.
- Update `docs/METRICS.md`.
- **Done when:** the view returns rows on the fake DB in tests and the doc says
  how to read it.

**0.3 New positioning on the consumer surface only.**
- `src/pages/Landing.jsx` (`/split-bills`): hero becomes the new line; a
  seven-step section (Capture → Understand → Divide → Track → Settle →
  Remember → Understand over time), each step one sentence and only claiming
  what is live. A comparison block with Splitwise limited to facts in Part 3,
  dated, with source links.
- Per-route meta for `/split-bills` (title/description) via the existing route
  meta mechanism (see the comment under `<title>` in `index.html`).
- Do **not** change `/` or `/restaurants`.
- Add the claims to the copy guards in `src/csp.test.mjs` so a claim about an
  unbuilt feature fails the build.
- **Done when:** prerendered `/split-bills` shows the new copy; `/` and
  `/restaurants` HTML unchanged.

### Epic 1. One home and the free fundamentals (weeks 2–3)

**1.1 One consumer Home.**
- Extract the cross-group totals from `src/components/groups/SettlementCenter.jsx`
  into a pure `src/lib/standing.js` (`standingFrom(groups, meByGroup)` →
  `{ owedToYou: {USD: cents}, youOwe: {...}, pending: [...] }`).
- `src/pages/Home.jsx`: top card "You're owed $X · You owe $Y" (money tokens),
  then open splits (existing running tab), then recent activity from groups,
  then three actions: *Scan a bill*, *Add an expense*, *New group*.
- Settlement center keeps using the same function, so the numbers cannot
  disagree.
- **Tests:** unit tests for `standing.js` (multi-currency, unknown "me",
  pending payments). Browser: a group with a debt shows on Home.

**1.2 Multiple payers in the expense sheet.**
- The ledger already accepts `paid_amounts` and checks they add up
  (`shared/group-ledger.js` ~line 540). Only `src/components/groups/ExpenseSheet.jsx`
  needs a "Paid by: several people" mode with per-person amounts and a live
  "$X left to assign".
- Check `worker/routes/fn/groups.js` passes `paid_amounts` through for add and
  update (it does for recurring templates).
- **Tests:** browser test that two payers produce the right balances; unit test
  that a mismatch is refused server-side.

**1.3 CSV export is free.**
- `src/components/groups/InsightsTab.jsx`: move the export button out of the Pro
  gate. Trend and all-time stay Pro.
- Update the pricing lists in `src/pages/Landing.jsx` and `docs/GROUPS.md`.
- **Tests:** existing insights tests updated; a free user can download.

**1.4 Keep the receipt with the expense.**
- Storage: Supabase Storage bucket `group-receipts` (private). Column
  `group_entries.receipt_path text null` (migration `0039`).
- Upload: after a scan in `ExpenseSheet`, the compressed image
  (`src/lib/compressImage.js`, target ≤ 1 MB) goes to a new Worker handler
  `attachGroupReceipt` (editor only, `LIMITED`, size and type checked by bytes,
  not by header). Read: `getGroupReceiptUrl` returns a short-lived signed URL to
  anyone who can read the group.
- Retention: the photo lives as long as the entry; deleted with the entry
  (hard delete after the soft-delete undo window, e.g. 30 days) and with the
  group. **This differs from the 30-day rule for restaurant receipts**, so the
  privacy policy needs a new row. Owner approves the wording.
- **Tests:** unit (path ownership, size limit), boundary (cannot read another
  group's photo), browser (scan, save, reopen, see photo).

**1.5 Comments and edit history.**
- Migration `0040_group_entry_events.sql`: table `group_entry_events`
  (`id`, `group_id` FK cascade, `entry_id`, `kind` in
  `created|edited|deleted|restored|comment|payment_reported|payment_confirmed|payment_rejected`,
  `actor_member_id` null, `body` ≤ 500 chars for comments, `diff jsonb` for
  edits with before/after of amount, description, split, payer; `created_date`).
- The Worker writes an event inside every existing mutation in
  `worker/routes/fn/groups.js`. One helper, `recordEvent(svc, …)`.
- New handler `commentOnGroupEntry`: allowed from a view link (like
  `reportGroupPayment`), `LIMITED`, member chosen from the list.
- UI: tapping an entry opens a detail sheet with the receipt photo, the split,
  and a timeline of events and comments with a comment box.
- Retention: same as the group. Backup: add the entity.
- **Tests:** each mutation writes exactly one event; comments are length-capped
  and escaped; history shows old and new amounts.

**1.6 Search.**
- In a group: a search box on the Activity tab filtering loaded entries by
  description, note, amount, person and category. Client-side; free.
- On Home (signed in): search across saved groups via a Worker handler
  `searchMyGroups` using `ilike` on description and note, limited to groups the
  user saved or created, 50 results.
- **Tests:** unit for the matcher; boundary test that search never returns a
  group the user has not saved.

### Epic 2. People (weeks 4–6) — the structural gap

**2.1 "This is me" links a member to an account.**
- Migration: table `group_member_links` (`group_id`, `member_id`, `user_id`,
  `created_date`; unique `(group_id, member_id)` and `(group_id, user_id)`).
- Handler `claimGroupMember` (signed in, anyone who can read the group). A
  member already linked cannot be claimed by someone else; the bookkeeper can
  unlink.
- Once linked, "me" for that account comes from the server, not the phone, so
  the settlement center works on any device.
- Others do not see the account's email. They may see a small "joined" mark.
- **Tests:** boundary tests for double-claim, unlink by editor only, and that
  links are not exposed in `getGroup` beyond a boolean.

**2.2 People view: balance with a person across groups.**
- Two members are the same person when both are linked to the same account. For
  people without accounts, the signed-in user can merge them by hand
  ("Sam in *Flat* is Sam in *Vegas trip*"): table `person_aliases`
  (`user_id`, `label`, `members jsonb` of `{group_id, member_id}`), private to
  that user.
- New route `/people` (bright) and a People section on Home: each person with
  net balance per currency and a *Settle up* that opens the right group's
  settle sheet (or a chooser when several groups are involved; simplify within
  each group, never across groups, because each group has its own bookkeeper).
- Pure function `shared/person-balances.js`.
- **Tests:** unit for merges and currencies; browser for a person in two groups.

**2.3 Expenses with one person.**
- A 1:1 expense creates or reuses a 2-member group with `kind = 'pair'`
  (migration adds `'pair'` to the `kind` check). Pair groups are hidden from
  the Groups list and shown under People.
- **Tests:** creating twice with the same person reuses one pair group.

**2.4 Activity across groups (signed in).**
- Handler `listMyActivity` reads `group_entry_events` for the user's saved and
  linked groups, newest first, paged.
- Home shows the latest 10; a full list on `/people` or `/activity`.

### Epic 3. Understand spending over time (weeks 7–8)

**3.1 Your spending.**
- Pure `shared/spending.js`: from group entries (your share of each expense, by
  the linked or chosen member) and saved split history (your own share, already
  stored by `worker/routes/fn/history.js`), produce totals by month, category,
  group and place.
- Route `/spending` (bright), linked from Home and Profile. Charts follow the
  existing Insights style and theme tokens.
- **Free:** this month and last month. **Pro:** all time, month-by-month trend,
  per-category budgets with a gentle over-budget note, year in review, JSON
  backup of everything the account can see.
- Ask tab gains "how much did I spend on groceries this year?" across groups
  (still exact sums, still says what it counted).
- **Tests:** unit tests for shares with multiple payers, payments excluded,
  foreign currency kept separate; browser for free vs Pro gate.

### Epic 4. Reach and retention (weeks 9–10)

**4.1 Push notifications.** Web Push (VAPID keys as Worker secrets), table
`push_subscriptions`, a push handler in `public/service-worker.js`. Events: you
were added to a group, a payment to you was reported, your payment was
confirmed or rejected, an expense you are in was added. Off by default; asked
for after the first useful moment, never on load. iOS only delivers to a
home-screen-installed PWA (deduced from Apple's web push rules; verify on a
device). Copy must not claim push until this ships.

**4.2 Offline entry.** An outbox in IndexedDB for new group expenses and
payments. Needs a client idempotency key: accept an optional `client_id` on
`addGroupEntry` and reject duplicates (unique index on `(group_id, client_id)`),
because entry ids are made by the Worker today.

**4.3 PayPal handoff.** Add `'paypal'` to `PAYMENT_METHODS` in
`shared/payment-apps.js` with a PayPal.me link. Confirm the exact URL format
against PayPal's current documentation before shipping; do not guess it. Update
the reminder email and privacy text if handles are stored.

**4.4 Spanish.** Consumer screens only, after Epic 3. Choose an i18n approach
after reading how copy is held today; do not translate restaurant pages.

**4.5 More currencies.** Allow any ISO code with a typed rate; suggested rates
only where the ECB source has one.

### Epic 5. The restaurant bridge (any time after Epic 1)

The restaurant business is a separate sale: owners pay $149, $249 or $349 a
month (`src/pages/restaurants/content.js`). It needs its own funnel, its own
pages and its own pitch, and none of the epics above touch it.

The one link worth building: after a table split at a BillTap restaurant, every
diner (not only the host) sees *"Keep tracking with this table"*, which adds
their share to a new or existing group (reusing `src/lib/billToGroup.js`). Each
paying restaurant then hands BillTap a stream of consumer sign-ups it did not
pay to acquire.

- **Done when:** a diner can turn a restaurant split into a group from
  `/claim` after paying, with no account, and the restaurant pages and tests are
  unchanged.

### Pricing after this plan

| | Free | Pro ($3.99/mo or $29.99/yr) |
| --- | --- | --- |
| Expenses, groups, people | Unlimited, no wait, no ads | Same |
| Receipt scan and itemize | ✅ | ✅ |
| Receipt photo kept with expense | ✅ | ✅ |
| Comments, history, search, CSV | ✅ | ✅ |
| Balances by person, 1:1 expenses | ✅ | ✅ |
| Spending: this month and last | ✅ | ✅ |
| Spending: all time, trends, budgets, year in review | — | ✅ |
| JSON backup | — | ✅ |
| Group premium (creator's Pro covers the group) | — | ✅ |

Splitwise's yearly Pro is $39.99 or more in the US; BillTap's is $29.99 and
gives away what Splitwise charges for (scanning, search, receipts).

### Order and size (estimates, deduced)

| Epic | Size | Depends on |
| --- | --- | --- |
| 0 Prove the loop | S | Owner's two phones |
| 1 Home and fundamentals | M (6 PRs) | 0 |
| 2 People | L | 1.5 (events) |
| 3 Spending | M | 2.1 (who is me) |
| 4 Reach | M each | 1 |
| 5 Restaurant bridge | S | 1.1 |

Ship Epic 0 and 1.1–1.3 before any marketing push. Ship 1.4–1.6 before
claiming "remember the transaction". Ship Epic 3 before claiming "understand
spending over time".

---

## Owner decisions this plan needs

1. Privacy wording for keeping receipt photos with group expenses (Epic 1.4).
2. Whether view-link visitors may comment (Epic 1.5). Recommended: yes, rate
   limited, as with reporting a payment.
3. Whether to keep CSV in Pro (recommended: free; Splitwise gives it free).
4. The real-phone join run (Epic 0.1).

## Sources

- Splitwise on the US App Store (description, Pro benefits, in-app prices,
  developer reply on the four-a-day limit):
  https://apps.apple.com/us/app/splitwise/id458023433
- 10-second wait and 3–4 a day reports: https://www.itvoice.in/splitwise-has-introduced-restrictions-on-the-number-of-free-expenses-users-can-add
- Pro pricing reporting, 2026: https://getfinny.app/blog/splitwise-pricing-2026,
  https://www.uni2study.com/articles/splitwise-shared-budget-roommate-expenses-international-students
- Venmo and PayPal settle-up: https://splitwise.uservoice.com/knowledgebase/articles/475734-how-do-i-send-money-via-paypal-or-venmo
- BillTap code at `e456983`; production queries run 2026-11-19 (read-only).
