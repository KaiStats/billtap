/**
 * The owner's demo taps stay out of the diner metrics.
 *
 * TableEntry's startRating() titles the session it makes for a demo tap
 * "<name> — demo table", and migration 0041 recognises those rows by that
 * suffix, because the restaurant they pointed at is deleted overnight and the
 * title is the only marker left (see the migration's header). Two files
 * agreeing on a string is a contract nobody can see, so this pins it: change
 * the suffix in one place and this fails until the other matches.
 *
 * On 20 Nov 2026 the unfiltered view read 50 splits since mid-September with
 * nobody joining any of them. Every one was a demo tap.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const entry = readFileSync(new URL('./pages/TableEntry.jsx', import.meta.url), 'utf8');
const migration = readFileSync(
  new URL('../supabase/migrations/0041_metrics_exclude_demo_taps.sql', import.meta.url), 'utf8');
const sql = migration.replace(/^\s*--.*$/gm, '');

const SUFFIX = ' — demo table';

test('the demo tap is still titled with the suffix the metrics filter on', () => {
  assert.ok(entry.includes('`${restaurant.name}' + SUFFIX + '`'),
    'TableEntry no longer writes "<name> — demo table"; update migration 0041 to match');
});

test('split_funnel and host_retention both drop demo taps', () => {
  const pattern = `not like '%${SUFFIX}'`;
  for (const view of ['metrics.split_funnel', 'metrics.host_retention']) {
    const start = sql.indexOf(`create or replace view ${view}`);
    assert.ok(start >= 0, `${view} is not redefined in 0041`);
    const next = sql.indexOf('create or replace view', start + 1);
    const body = sql.slice(start, next < 0 ? undefined : next);
    assert.ok(body.includes(pattern), `${view} does not filter demo taps`);
  }
});

test('host_retention filters every sessions read, not just the first', () => {
  // A host's first split could be real and their "return" a demo tap. Each of
  // the three reads of public.sessions in the view has to skip them.
  const start = sql.indexOf('create or replace view metrics.host_retention');
  const body = sql.slice(start);
  const reads = body.match(/from public\.sessions/g) || [];
  const filters = body.match(/title, ''\) not like '% — demo table'/g) || [];
  assert.equal(reads.length, 3);
  assert.equal(filters.length, reads.length);
});

test('the views keep the column lists the dashboards and docs/METRICS.md read', () => {
  const original = readFileSync(
    new URL('../supabase/migrations/0033_metrics_views.sql', import.meta.url), 'utf8')
    .replace(/^\s*--.*$/gm, '');
  // The final select of each view, from its last top-level `select` to `from`.
  const outputs = (text, view) => {
    const start = text.indexOf(view);
    const next = text.indexOf('create or replace view', start + view.length);
    const body = text.slice(start, next < 0 ? undefined : next);
    return [...body.matchAll(/\bas\s+([a-z_0-9]+)\s*[,\n]/g)].map((m) => m[1]);
  };
  for (const view of ['view metrics.split_funnel as', 'view metrics.host_retention as']) {
    assert.deepEqual(outputs(sql, view), outputs(original, view), `${view} changed its columns`);
  }
});
