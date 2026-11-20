# Themes: bright (consumer) and dark (restaurant side)

BillTap has two themes, chosen **per page**, never by the phone's OS setting.

| Theme | Pages | Look |
| --- | --- | --- |
| **bright** | Everything a diner or group member sees: `/home`, `/groups`, `/g/<id>`, `/claim`, `/new-receipt`, `/receipt-detail`, `/session-host`, `/dashboard` (Bills), `/profile`, `/reminders`, and the table flow `/r/<slug>` + `/r/<slug>/rate` | Warm paper, white cards, gold actions, colourful categories |
| **dark** | Everything an owner sees or is sold with: `/`, `/restaurants`, the owner dashboard, `/new` (demo setup), `/flyer`, `/tent`, marketing, legal, sign-in | The original navy and teal, unchanged |

The table flow is bright because it hands the diner straight to `/new-receipt` and `/claim` and back; one meal should not flip dark, bright, dark.

## Where it's decided

- `shared/theme.js` (`themeForPath`) is the only rule.
- `worker/index.js` (`withPageTheme`) rewrites `<html class="dark">` to `bright` on the HTML it serves, so a cold load (a shared group link, a split QR) paints correctly before React mounts. The ETag is dropped on rewritten pages.
- `src/components/RouteTheme.jsx` switches the class on navigation, in a layout effect so no frame paints in the wrong theme.
- `src/index.css`: the `.dark` and `.bright` token blocks. `src/theme.test.mjs` fails if `.bright` is missing any token `.dark` defines.

## The bright palette

| Role | Colour | On | Contrast |
| --- | --- | --- | --- |
| Brand / primary action fill (gold) | `#f0b429` | ink text on it | 8.3:1 |
| Text (ink) | `#1e2430` | paper `#fff9ee` | 15.4:1 |
| Muted text | `#5b6475` | paper / white | 5.7 / 6.1:1 |
| You are owed (leaf green) | `#178449` | white / paper | 4.9 / 4.6:1 |
| You owe (coral) | `#c93b30` | white / paper | 5.1 / 4.8:1 |
| Gold as text (notices, `text-primary`) | `#8a5a00` | white | 5.9:1 |
| Info text (sky) | `#245fc4` | paper | 5.7:1 |
| Categories | sky `#4c8dff`, violet `#8b6cf6`, pink `#ff7eb6`, tangerine `#ff9f43`, lime `#7bc950` | fills only | — |

Gold is never used as text on paper (1.9:1). As text it becomes `#8a5a00`; see the bright-only overrides at the end of `src/index.css`, which also map the dark-tuned `*-300/400` Tailwind colours to AA colours on the bright pages.

## Rules for new UI on bright pages

- Use tokens (`text-foreground`, `bg-card`, `var(--card-fill)`, `var(--money-owed)`, `var(--money-owe)`, `var(--notice)`), not hex. Tokens resolve correctly in both themes.
- Money: `var(--money-owed)` / `var(--money-owe)`. Waiting/pending: `hsl(var(--notice) / x)` tint with `var(--notice-text)`.
- **A QR code always sits on `bg-white`.** On bright, "foreground" is ink, and a QR with a dark border does not scan. Tested.
- White text belongs only on solid fills (`bg-success`, `bg-red-600`); never write `text-foreground` on them.

## Illustrations

`public/img/illustrations/*.webp`: original art made for BillTap with Nano Banana 2.1 in this palette, background cut to transparent. Rendered with `src/components/Illustration.jsx` (always decorative, `alt=""`). Used on the empty Groups and Bills screens and the "Everyone is square" state.
