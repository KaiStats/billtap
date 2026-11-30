/**
 * The diner path stays light, and its motion stays polite.
 *
 * framer-motion was taken off the guest path on purpose (src/App.jsx,
 * AnimatedPage): it was 39.4 kB gzipped that a diner on restaurant wifi
 * downloaded before seeing their bill, for an animation that route never used.
 * The BillTap 2.0 design pass added motion to scanning, claiming and settling
 * the Magic UI way — a beam, a ticking number — but in CSS, so it costs
 * nothing to download. These tests keep a future "just import motion" from
 * quietly putting the 39 kB back, and keep every effect still for people who
 * ask their phone for less motion.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const DINER_FILES = [
  'src/pages/Claim.jsx',
  'src/pages/NewReceipt.jsx',
  'src/pages/ReceiptDetail.jsx',
  'src/pages/TableEntry.jsx',
  ...readdirSync(new URL('src/components/diner/', root)).filter((f) => f.endsWith('.jsx')).map((f) => `src/components/diner/${f}`),
];

test('no animation library on the diner path', () => {
  const offenders = DINER_FILES.filter((f) => /from\s+["'](framer-motion|motion(\/react)?)["']/.test(read(f)));
  assert.deepEqual(offenders, [], 'these diner screens import an animation library; use the CSS utilities in src/index.css instead');
});

test('the motion package is not installed alongside framer-motion', () => {
  // Magic UI's snippets import "motion/react". Installing `motion` to satisfy
  // them would put a second copy of the same engine in the bundle.
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies?.motion, undefined, 'rewrite "motion/react" imports to "framer-motion" instead of adding `motion`');
});

test('every diner-flow effect stops under prefers-reduced-motion', () => {
  const css = read('src/index.css');
  for (const name of ['animate-scanline', 'animate-dotpulse', 'animate-value-tick', 'scan-beam']) {
    const start = css.indexOf(`@utility ${name} {`);
    assert.ok(start >= 0, `@utility ${name} is missing from src/index.css`);
    const next = css.indexOf('@utility ', start + 1);
    const block = css.slice(start, next === -1 ? undefined : next);
    assert.match(block, /prefers-reduced-motion: reduce/, `${name} has no reduced-motion rule`);
  }
});

test('the scan overlay no longer injects <style> tags', () => {
  // Its keyframes were two inline <style> elements rendered on every scan.
  // They live in src/index.css now, with the reduced-motion rules beside them.
  const src = read('src/pages/NewReceipt.jsx');
  assert.ok(!/@keyframes (scanline|dotpulse)/.test(src), 'scan keyframes are back inline in NewReceipt.jsx');
});
