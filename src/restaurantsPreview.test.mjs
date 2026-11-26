/**
 * BillTap 2.0 phase 5 gate: every sample number on a marketing page carries a
 * visible label saying it is a sample.
 *
 * The homepage's two demos are held to this in src/frontPage.test.mjs. This
 * holds /restaurants to it: the "What you see" previews (PreviewSection.jsx)
 * and the sample report and sample finance month further down. The product
 * sells review integrity; a number a visitor could take for a customer's
 * result, with nothing on it saying otherwise, is the one thing the pitch page
 * cannot be caught doing. (csp.test.mjs guards the related property: no named
 * customer, no unmeasured performance stat.)
 *
 * Read from source, so it runs without a build. The browser suite checks the
 * same label is on screen (scripts/ui.browser.mjs, "/restaurants previews").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, 'pages', 'restaurants');
const read = (f) => readFileSync(join(DIR, f), 'utf8');

test('every preview panel on /restaurants says "Sample numbers"', () => {
  const src = read('PreviewSection.jsx');
  // The label lives in Panel, so every panel has it by construction...
  const panel = src.match(/function Panel\([\s\S]*?\n}\n/);
  assert.ok(panel, 'Panel is where the label is drawn');
  assert.match(panel[0], /<SampleLabel \/>/);
  assert.match(src, /function SampleLabel\(\)[\s\S]*?Sample numbers/);
  // ...and every number on the section is inside a Panel.
  const body = src.slice(src.indexOf('export default function PreviewSection'));
  const outside = body.replace(/<Panel[\s\S]*?<\/Panel>/g, '');
  assert.ok(!/<StatTile|<IssueCard|<TrendChart/.test(outside), 'a sample number outside a labelled panel');
  assert.ok((body.match(/<Panel /g) || []).length >= 2, 'the Overview and Financial Intelligence panels');
});

test('every file that shows the sample report or sample month labels it as a sample', () => {
  const users = readdirSync(DIR).filter((f) => f.endsWith('.jsx'))
    .filter((f) => /\b(REPORT_SAMPLE|FINANCE_SAMPLE)\b/.test(read(f)));
  assert.ok(users.length >= 2, 'the report and finance samples are where this test expects them');
  for (const f of users) {
    assert.match(read(f), /Sample numbers|>SAMPLE<|Sample (?:month|report) for a sample restaurant/, `${f} shows sample numbers without saying so`);
  }
});

test('the previews use the sample restaurant, never a real one', () => {
  const src = read('PreviewSection.jsx');
  assert.match(src, /SAMPLE_RESTAURANT/);
  assert.ok(!/mariposa/i.test(src));
});
