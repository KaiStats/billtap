/**
 * The BillTap 2.0 design system (Phase 1): tokens and shared components.
 *
 * What these hold:
 *   - every semantic colour class (text-ink-2, text-owed, bg-card-fill…) points
 *     at a variable the live theme actually defines, so a class can never
 *     quietly resolve to nothing;
 *   - the shared components in src/components/ui carry no colour literals —
 *     they speak only in tokens, which is what makes a later dark theme a
 *     token change instead of a hunt through files;
 *   - the three Radix primitives added for Tabs, DropdownMenu and AlertDialog
 *     reuse the Radix internals already installed instead of nesting a second
 *     generation of them (the first install attempt pulled 78 packages);
 *   - ConfirmDialog keeps the brief's money rule: it does not close until the
 *     server has answered, and it has no words of its own to fall back to
 *     English;
 *   - the /design-system reference page stays internal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const css = read('src/index.css');

/** The body of the first `selector {` block, braces balanced. */
function block(source, selector) {
  const start = source.indexOf(`${selector} {`);
  assert.ok(start >= 0, `${selector} block not found`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i);
  }
  throw new Error(`${selector} block never closes`);
}

const SEMANTIC = {
  '--color-ink': '--text-primary',
  '--color-ink-2': '--text-secondary',
  '--color-ink-3': '--text-tertiary',
  '--color-ink-placeholder': '--text-placeholder',
  '--color-owed': '--money-owed',
  '--color-owe': '--money-owe',
  '--color-notice-ink': '--notice-text',
  '--color-error-ink': '--error-text',
  '--color-link': '--link-color',
  '--color-card-fill': '--card-fill',
  '--color-card-edge': '--card-edge',
  '--color-panel-fill': '--panel-fill',
  '--color-panel-edge': '--panel-edge',
  '--shadow-surface': '--card-shadow',
};

test('every semantic token class points at a variable the bright theme defines', () => {
  const theme = block(css, '@theme');
  const bright = block(css, '  .bright');
  for (const [token, source] of Object.entries(SEMANTIC)) {
    assert.match(theme, new RegExp(`${token}: var\\(${source}\\);`), `${token} should be var(${source}) in @theme`);
    assert.match(bright, new RegExp(`${source}:`), `.bright does not define ${source}, so ${token} resolves to nothing`);
  }
});

test('shared ui components carry no colour literals', () => {
  const dir = join(ROOT, 'src/components/ui');
  const offenders = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.jsx'))) {
    const src = read(`src/components/ui/${f}`);
    const hits = src.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d|hsl\(\s*\d/g);
    if (hits) offenders.push(`${f}: ${hits.join(', ')}`);
  }
  assert.deepEqual(offenders, [], 'use the theme tokens (docs/THEME.md), not literals, in src/components/ui');
});

test('the new primitives are the Radix ones, reusing the installed internals', () => {
  for (const [file, pkg] of [['tabs', 'react-tabs'], ['dropdown-menu', 'react-dropdown-menu'], ['alert-dialog', 'react-alert-dialog']]) {
    assert.match(read(`src/components/ui/${file}.jsx`), new RegExp(`from "@radix-ui/${pkg}"`), `${file}.jsx should wrap @radix-ui/${pkg}`);
  }
  // A nested node_modules under one of the new packages means npm could not
  // share Radix's internals with dialog/select/tooltip and shipped a second copy.
  const lock = JSON.parse(read('package-lock.json')).packages;
  // react-slot is the one known exception, and it predates this change: the
  // app pins react-slot 1.2.4 directly, so every Radix primitive already on
  // main (dialog, select, tooltip, collection) nests the 1.2.3 it was built
  // against. The new ones do exactly the same; anything else nested is new.
  const nested = Object.keys(lock).filter((k) =>
    /^node_modules\/@radix-ui\/react-(tabs|dropdown-menu|alert-dialog|menu|roving-focus)\/node_modules\//.test(k)
    && !k.endsWith('/@radix-ui/react-slot'));
  assert.deepEqual(nested, [], 'a new Radix primitive nested its own copy of shared internals — pin it to the installed generation');
});

test('ConfirmDialog waits for the server and has no words of its own', () => {
  const src = read('src/components/ui/confirm-dialog.jsx');
  assert.match(src, /event\.preventDefault\(\)/, 'the action must not close the dialog on tap');
  assert.match(src, /await onConfirm\(\)[\s\S]*onOpenChange\(false\)/, 'close only after onConfirm resolves');
  assert.match(src, /catch \(e\)[\s\S]*setError\(e\)/, 'a failure must stay on screen');
  assert.ok(!/>\s*(Cancel|Confirm|OK|Yes|No)\s*</.test(src), 'labels come in translated; no English defaults');
});

test('Money only formats', () => {
  const src = read('src/components/ui/money.jsx');
  assert.match(src, /toFixed\(2\)/);
  assert.ok(!/Math\.round|reduce\(/.test(src), 'rounding and totals belong in shared/, with their tests');
});

test('/design-system stays internal', () => {
  assert.match(read('src/pages/DesignSystem.jsx'), /<Seo[^>]*path="\/design-system"[^>]*noindex/);
  assert.match(read('public/robots.txt'), /^Disallow: \/design-system$/m);
});

test('loading skeletons are visible on the light theme', () => {
  // Their base was --surface-raised, which .bright sets to pure white, so every
  // skeleton was a white block on a white card — a loading state that looked
  // like an empty screen. The base must be a variable .bright sets to
  // something other than white.
  const skeleton = block(css, '@utility skeleton');
  const base = skeleton.match(/background: hsl\(var\((--[a-z-]+)\)\)/);
  assert.ok(base, 'skeleton base colour not found');
  const bright = block(css, '  .bright');
  const value = bright.match(new RegExp(`${base[1]}:\\s*([^;]+);`));
  assert.ok(value, `.bright does not define ${base[1]}`);
  assert.ok(!/\b0 0% 100%|100%\s*$/.test(value[1].trim()), `skeleton base ${base[1]} is white on the light theme (${value[1].trim()})`);
});
