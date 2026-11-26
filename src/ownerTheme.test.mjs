/**
 * BillTap 2.0 phase 1: the owner app is on the light theme, so it must not
 * carry colours that only work on navy.
 *
 * Before phase 1 these files painted themselves with literals written for a
 * dark page — white at 40-80% for text, near-white panels, a light teal for
 * "good" and a light coral for "bad". On paper every one of them is either
 * invisible or under 4.5:1. They now use the theme's tokens (index.css .bright),
 * and this keeps it that way: a literal from the old palette coming back is a
 * screen that went unreadable for an owner.
 *
 * Gold #f0b429 is allowed as a fill (buttons, stars, the active tab) but never
 * as the colour of words: as text on paper it is 1.9:1. Words in gold use
 * --notice-text / --link-color.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { themeForPath } from '../shared/theme.js';

const ROOT = join(import.meta.dirname, '..');
const OWNER_APP = [
  'src/pages/RestaurantDashboard.jsx',
  'src/components/FinanceModule.jsx',
  'src/components/RestaurantReport.jsx',
  'src/pages/NewDemo.jsx',
  // BillTap 2.0 phase 2: the shared owner components.
  'src/components/owner/StatTile.jsx',
  'src/components/owner/StatusChip.jsx',
  'src/components/owner/IssueCard.jsx',
  'src/components/owner/EmptyState.jsx',
];
const DARK_ONLY = [
  [/rgba\(\s*255\s*,\s*255\s*,\s*255/, 'white at an opacity (text or panel written for navy)'],
  [/#00c896/i, 'the dark theme\'s light teal; use var(--money-owed)'],
  [/#ff8080/i, 'the dark theme\'s light coral; use var(--error-text)'],
  // A QR code's own dark modules (fgColor) stay near-black on their white plate.
  [/(?<!fgColor=")(?:#0a0e1a|#070b16)/i, 'the navy page background; use hsl(var(--background))'],
  [/\btext-white\b/, 'white words; use text-foreground'],
  [/color:\s*(?:GOLD|"#f0b429")\s*[,}]/, 'gold words (1.9:1 on paper); use var(--notice-text)'],
];

test('the owner app is served on the light theme', () => {
  for (const p of ['/restaurant-dashboard', '/new']) assert.equal(themeForPath(p), 'bright', p);
});

test('the owner app carries no colour that only works on navy', () => {
  for (const file of OWNER_APP) {
    const lines = readFileSync(join(ROOT, file), 'utf8').split('\n');
    for (const [pattern, why] of DARK_ONLY) {
      const hits = lines.map((l, i) => (pattern.test(l) ? `${file}:${i + 1}` : null)).filter(Boolean);
      assert.deepEqual(hits, [], `${why}`);
    }
  }
});
