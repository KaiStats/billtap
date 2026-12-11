# BillTap 2.0 design system

> **Premium redesign (Dec 2026, branch `feature/billtap-premium-redesign`).** The consumer app moves to refined ivory (`#faf9f6`) and charcoal ink (`#17181b`), with a dark theme (`.bright.night`, charcoal `#0e1013`) the person chooses (`src/lib/themePreference.js`; which pages honour it: `nightCapable` in `shared/theme.js`). Hierarchy comes from type, space and hairlines (`border-hairline`), not card stacks. The one primary action per screen is ink (`Button variant="ink"`, `bg-ink-fill text-on-ink`); champagne gold (`text-gold`, `text-gold-ink`) is an accent only. Figures use Inter Tight with tabular numerals (`figure`, `amount` utilities). Gold `#f0b429` stays the fill on screens not yet redesigned and on print. Audit and gate status: `docs/PREMIUM-REDESIGN-AUDIT.md`. The table below describes the pre-redesign values where they differ.

One look across the product: **white, gold and black, light only** (Kai, 20 Nov 2026; reconfirmed 30 Nov against the master brief's navy/lime proposal). Gold `#f0b429` is the brand and the action colour — it is also on every printed flyer and table tent, so the app and the paper match.

See it all rendered: **`/design-system`** (internal, noindex).

## Where the theme is decided

- `shared/theme.js` (`themeForPath`) — every page is `bright`; only the internal `/icon-generator` is `dark`.
- `worker/index.js` (`withPageTheme`) sets the class on the HTML it serves, so the first paint is right before React mounts.
- `src/components/RouteTheme.jsx` keeps it right on navigation.
- `src/index.css` — the `.bright` block holds every value. The `.dark` block is the pre-2.0 navy set, kept for the icon generator and for `theme.test.mjs`, which requires `.bright` to define every token `.dark` does.

## Tokens: use the class, never the hex

Contrast figures measured with the WCAG 2.x formula on 30 Nov 2026 (AA needs 4.5:1 for text).

| Meaning | Class | Variable | Value (bright) | Contrast |
| --- | --- | --- | --- | --- |
| Page | `bg-background` | `--background` | `#fff9ee` warm paper | — |
| Card surface | `bg-card-fill` + `border-card-edge` + `shadow-surface` | `--card-fill`, `--card-edge`, `--card-shadow` | white, warm hairline, soft warm shadow | — |
| Action fill (gold) | `bg-primary` + `text-primary-foreground` | `--primary` | `#f0b429`, ink words | 8.3:1 |
| Text | `text-ink` | `--text-primary` | `#1e2430` | 14.8:1 on paper |
| Secondary text | `text-ink-2` | `--text-secondary` | `#3a4253` | 9.6:1 on paper |
| Tertiary text | `text-ink-3` | `--text-tertiary` | `#5b6475` | 5.7:1 on paper, 6.0:1 on white |
| Placeholder | `placeholder:text-ink-placeholder` | `--text-placeholder` | `#6b7385` | 4.8:1 on white |
| Owed to you | `text-owed` | `--money-owed` | `#178449` leaf green | 4.7:1 on white |
| You owe | `text-owe` | `--money-owe` | `#c93b30` coral | 5.1:1 on white |
| Gold as words | `text-notice-ink` | `--notice-text` | `#8a5a00` | 5.9:1 on white |
| Error words | `text-error-ink` | `--error-text` | `#c93b30` | 5.1:1 |
| Links | `text-link` | `--link-color` | `#8a5a00` | 5.9:1 |
| Status tints | `bg-{success,warning,info,danger}-muted` + matching `text-*-muted-foreground` | | each pair built to pass 4.5:1 | |
| Categories | `--cat-gold/sky/violet/pink/tangerine/lime`, `--avatar-1..8` | | fills only, never words | |

Rules:

- **Gold is a fill, never the colour of words** (1.8:1 on paper). Words in gold use `text-notice-ink`.
- **Colour is never the only signal.** A status has words; money has a label saying which way it goes.
- **A QR code always sits on `bg-white`.** Tested.
- **White words only on solid fills** (`bg-success`, `bg-destructive`).
- New screens use the classes above. The ~700 inline `style={{ color: "var(--…)" }}` already in the screens resolve to the same values and are converted as each screen is redone (Phases 2–3), not in one sweep.

## Type

Inter (text), Inter Tight (headings, tight tracking), JetBrains Mono with tabular numerals (money). Self-hosted, SIL OFL — `src/csp.test.mjs` fails on a Google Fonts link. Consumer screens set text at the reader's own default size (16px) on every width.

## Shared components (`src/components/ui`)

shadcn/ui patterns on Radix (MIT), restyled to the tokens. No colour literals — `src/designSystem.test.mjs` fails on one.

| Component | Use it for |
| --- | --- |
| `button` | `default` (gold), `success` (money confirmed), `outline`, `subtle`, `ghost`, `destructive`, `link`; sizes `sm` → `xl`, `icon` |
| `card` | The 2.0 surface — matches every hand-built card |
| `input`, `label` | White, input border, 16px always (iOS never zooms); `aria-invalid` turns it red |
| `badge` | `success`, `warning`, `danger`, `info`, `neutral`, `brand` |
| `tabs` | Arrow keys, Home/End, screen-reader wiring from Radix; scrolls on a 320px phone |
| `dropdown-menu` | A few actions on one thing; 44px items |
| `alert-dialog` / **`confirm-dialog`** | Anything that moves money or can't be quietly undone. ConfirmDialog stays open and busy until the server answers, and keeps a refusal on screen. Labels come in translated. |
| `empty-state` | One line of "what appears here", optional art or icon, at most one action. Supersedes `owner/EmptyState` as screens are redone. |
| `money` | Formats a value with tabular numerals and a tone (`owed`, `owe`, `notice`, `muted`). Never does arithmetic — that stays in `shared/` with its tests. |
| `skeleton`, `tooltip`, `sheet`, `dialog`, `select`, `toast` | As shadcn, on the tokens |

Also shared: `components/diner/AvatarStack` and `WhoIsJoining` (faces with one colour per person everywhere), `owner/StatusChip`, `owner/StatTile`, `ErrorNotice` (every in-page failure).

## Motion

Purposeful and short, with strong curves (`--ease-out`, `--ease-drawer`). **Every effect stops under `prefers-reduced-motion`.** The diner path (`/claim`, `/new-receipt`, `/receipt-detail`, `/r/<slug>`) uses CSS only — framer-motion stays off it (39 kB on restaurant wifi), enforced by `src/dinerMotion.test.mjs`. Magic UI and 21st.dev ideas are rebuilt here, not installed wholesale.

## Illustrations

`public/img/illustrations/*.webp`: original art made for BillTap with Nano Banana 2.1 in this palette, background cut to transparent. Rendered with `src/components/Illustration.jsx` (always decorative, `alt=""`).
