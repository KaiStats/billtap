# BillTap premium redesign — repository audit

Branch `feature/billtap-premium-redesign`, cut from `main` at
`2c71c1f4664cea4aed496e22b41fc4fcab032fd3` ("Revert billtap.app/restaurants to
how it was on 20 Nov 2026 (#166)"), working tree clean, 11 Dec 2026.

The audit was done before any code changed; this file records it. The gate
status at the end says what has been built since and what waits for approval.

## Baseline (before any change)

| Check | Result |
| --- | --- |
| `test:unit` (node --test) | 1,564 pass, 2 skipped, 0 fail |
| `test:boundaries` (vitest) | 62 pass |
| `lint` | clean (4 pre-existing warnings, quiet mode) |
| `typecheck` | clean |
| `test:ui` (Playwright, ui + groups) | 219 pass |
| `test:e2e` | 11 pass |
| Initial download (index.html preloads, gzip) | JS 76.6 kB + vendor 75.1 kB + CSS 22.2 kB = 173.9 kB |
| Guest chunks (gzip) | TableEntry 3.3 kB, Claim 11.9 kB, NewReceipt 12.2 kB, RatingCapture 3.6 kB |

Browser suites ran against `/usr/bin/google-chrome` via
`PLAYWRIGHT_CHROMIUM_PATH` (the Playwright download host is blocked here).
Baseline screenshots of Home and a group, phone and desktop, were taken with
real Worker handlers over the fake database (`scripts/fake-postgrest.mjs`).

## Current architecture

- Vite + React 19 SPA in `src/`, prerendered marketing pages
  (`scripts/prerender.mjs`), served by one Cloudflare Worker (`worker/index.js`)
  that runs first for every page so it can set status codes, security headers
  and the first-paint theme.
- Supabase behind `worker/lib/db.js`; Stripe Checkout; money math in `shared/`
  (`group-ledger.js`, `standing.js`, `spending.js`, `receipt-math`), shared by
  the Worker and the screens and covered by unit tests.
- Routes in `src/App.jsx`, every page lazy (`lazyPage`). Tab stacks in
  `src/lib/TabNavigationContext.jsx`. Page transitions are CSS (`.page-enter`).

## Design tokens and themes (as found)

- One theme rule, `shared/theme.js` `themeForPath`: every page `bright`
  (light, warm paper `#fff9ee`, gold `#f0b429` fills) except `/restaurants` and
  `/icon-generator` (`dark`, the older navy set). Light only by owner decision
  (20 Nov, reconfirmed 30 Nov); no user preference existed.
- Tokens in `src/index.css` (`.bright`, `.dark`), exposed as semantic classes
  (`text-ink`, `text-owed`, `bg-card-fill`…). `docs/THEME.md` has contrast
  figures. Tests: `.bright` defines every `.dark` token; no colour literals in
  `src/components/ui`; QR codes on white.
- Type: Inter, Inter Tight, JetBrains Mono (money), self-hosted, latin subset.
  Both Inter faces keep the `tnum` feature (checked with fontTools).

## Layouts and breakpoints

- Consumer screens are one phone column (`max-w-2xl`) at every width: almost no
  `sm:`/`md:`/`lg:` in Home, Group, People, Spending, Dashboard, Profile. A
  1280px desktop showed a stretched phone with a full-width bottom tab bar.
- No sidebar, rail or desktop navigation existed.

## Animation

- CSS utilities (`animate-rise`, `animate-value-tick`, `press`, skeleton),
  each with a reduced-motion rule (tested by `dinerMotion.test.mjs`).
- framer-motion only in restaurant marketing, `magicui`, owner activity and the
  unused `BottomSheet.jsx`; kept off the diner path by test.

## Reusable components (spec name → what exists)

| Spec | Existing |
| --- | --- |
| PremiumButton, IconButton | `ui/button` (variants, `icon-touch`) |
| PremiumCard | `ui/card` |
| SegmentedControl | `ui/segmented` |
| PremiumDialog | `ui/confirm-dialog`, `ui/alert-dialog`, `ui/dialog` |
| BottomSheet | `groups/ui` `Sheet`, `ui/sheet` (`components/BottomSheet.jsx` is unused) |
| ToastNotification | `ui/toast`, `MutationErrorToast` |
| SkeletonLoader, EmptyState, ErrorState | `ui/skeleton`, `ui/empty-state`, `ErrorNotice` |
| PremiumInput | `ui/input`, `ui/field` |
| MemberAvatar, AvatarStack | `groups/ui` `Avatar`, `diner/AvatarStack` |
| StatusIndicator | `ui/pill`, `diner/SplitStatusBadge`, `owner/StatusChip` |
| FinancialMetric, TransactionRow, GroupCard, SearchInput, PageHeader, ThemeSwitcher, NavigationItem | did not exist |

## Must not change

Financial calculations in `shared/`; every route, deep link, QR and `/r/<slug>`
guest flow; the edit-key fragment handling; outbox/offline; payment hand-off
(opening Venmo records nothing; only *It arrived* confirms); Stripe; RLS and
Worker authorization; CSP; Spanish translations (`i18n.test.mjs` fails on any
untranslated consumer string); `/restaurants` (restored to its 20 Nov look by
the commit this branch starts from).

## Accessibility issues found

- A global rule caps every `button`/`a` at 40px tall from 1024px
  (`src/index.css`, "Constrain touch targets on larger screens"). It clips any
  card built as a button and puts desktop controls under the 44px target. Left
  in place (other pages rely on it); redesigned rows opt out with
  `data-no-constraint`. Worth removing in the polish phase.
- Group tabs had `role="tab"` with no tabpanel and no arrow-key support.
- The group undo toast put deep-gold text on ink (about 2.6:1).

## Performance risks

- Anything imported eagerly by `App.jsx` reaches the guest QR path. New
  navigation must be lazy or tiny.
- A per-person theme makes one URL serve two HTML bodies; nothing caches HTML
  today, but the response must say `Vary: Cookie`.

## Implementation sequence (as agreed)

1. Foundation: tokens, type, buttons, theme preference.
2. Adaptive navigation (rail from 768px, sidebar from 1024px, phone tabs).
3. **Gate:** Home and the group screen, shown for approval before anything else.
4. Consumer flagship: Add expense, receipt scanning, Settle up, history, spending.
5. Restaurant workspace (with the `/restaurants` exclusion confirmed first).
6. Motion, responsive polish, accessibility, performance; release candidate.

## Gate status (11 Dec 2026)

Built on this branch, not merged, not deployed:

- **Theme:** light (ivory `#faf9f6`, charcoal ink) and a dark consumer theme
  (`.bright.night`, charcoal `#0e1013`), chosen by the person, remembered on the
  device and in a `bt_theme` cookie so the Worker paints the first frame right.
  Dark applies only to the app (Home, groups, add, Bills, Settle up, Spending,
  Profile); the guest flow, owner app, marketing and print stay light.
  Champagne gold is an accent; the one primary action per screen is ink.
  `#f0b429` remains the fill on screens not yet redesigned, and on print.
  Brief values that failed AA were adjusted: light muted text (#8b93a0, 2.9:1)
  and dark muted text (#758195, 4.25:1).
- **Navigation:** `src/lib/appNav.js` defines it once; `BottomNav` below 768px,
  lazy `SideNav` above (76px rail, 248px sidebar, collapsible, remembered).
- **Home and group screen** recomposed after the 11 Dec design reset: type,
  space and hairlines instead of card stacks and a gradient hero; each figure
  shown once. The person-by-person list moved off Home (Settle up has it).
- **Deviations to approve:** headline figures use Inter Tight with tabular
  numerals instead of JetBrains Mono; group tabs keep Balances / Activity /
  Ask and add Members (an Expenses tab would duplicate Activity); the phone tab
  bar keeps Kai's 1 Dec labels (Home, Bills, Scan, Settle up, Profile); there is
  no Activity or Groups route, so the sidebar lists your groups instead.

## Concept D, glass (11 Dec 2026, awaiting Kai's approval)

- **What:** Kai's reference ("I want this"): airy glass on a soft sky, a frosted
  balance card with an iridescent ribbon, pill actions and a black round "+",
  a white activity sheet, a tick-bar and a wave chart with dark pills, groups
  as a fanned stack of glass cards, a five-tab bar. Built at `/concepts/d`
  (`src/pages/concepts/ConceptGlass.jsx`, `concept-d.css`) on the same real data
  as A–C. A–C stay where they are.
- **Original, not copied:** no third-party names or logos; category icons
  instead of merchant logos; sky and ribbon are CSS and inline SVG drawn for
  BillTap. Type is Outfit, already self-hosted.
- **Reverses the reset rule** "no gradients as decoration": the sky and ribbon
  are decoration by design. Needs Kai's explicit yes.
- **Performance and guests:** the page's JS, CSS and art are one lazy chunk
  (`ConceptGlass-*`); the entry bundle holds only its file name, and none of the
  guest chunks (TableEntry, Claim, NewReceipt, RatingCapture) references it.
  No animation library, no images, `backdrop-filter` on a handful of large
  surfaces only, with solid fallbacks for no-blur and reduced transparency.
- **Money:** new `entryEffect(entry, me)` in `shared/standing.js` (tested in
  `src/standing.test.mjs`, agrees with `balances()`) labels each activity row
  (you lent / you owe / paid you / waiting to confirm). The 30-day series in
  `kit.jsx` is `yourSpending()` per day. No figure is computed in a component.
  Settle up only opens `/people`; nothing marks anyone paid.

## Must fix before any real build (found 11 Dec)

- **FIXED 11 Dec (after Kai approved Concept D):** `.bright` is back to main's
  values for every page; the redesign's values live in `.bright.consumer`,
  and `<html>` carries `consumer` only where `nightCapable()` is true (Worker
  first paint, ThemeProvider, RouteTheme). Locked by a new test in
  `src/theme.test.mjs`; the owner colour browser test passes again.
- **(was) The checkpoint's light tokens leak to the owner app and guest flow.**
  `daf34fc` rewrote `.bright` globally (`--error-text`/`--money-owe`
  #c93b30 → #b0443a, `--destructive`, ink, owed green). `/restaurant-dashboard`,
  `/new`, `/r/*`, `/claim`, `/new-receipt` and the public pages are all
  `.bright`, so their colours changed too. That breaks "restaurants later".
  `scripts/ui.browser.mjs` "owner numbers are coloured by what they mean"
  fails on it. Fix: scope the new consumer tokens to consumer pages only.
- **`scripts/groups.browser.mjs` family-trip test** expects "You're owed
  $1,000.00" in that order; the checkpoint's group header puts the figure
  first. Update the test when the group screen's final design is approved.
- Suites on the branch at `3580ff1` and after Concept D: unit 1575 pass,
  boundaries 62, lint 0, typecheck 0, UI 217/219 (the two above), e2e 11/11.
