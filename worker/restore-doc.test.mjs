/**
 * docs/RESTORE.md restores everything the nightly backup copies, in an order
 * the foreign keys allow.
 *
 * Twice now the backup grew and the restore procedure did not: the Finance
 * tables (post-audit verification, 17 November 2026) and then the seven Groups
 * tables (20 November 2026). Each time, a restore that followed the document
 * would have silently brought back less than the backup holds. This file makes
 * that a build failure instead.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENTITIES } from './routes/nightly-backup.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const doc = readFileSync(join(ROOT, 'docs/RESTORE.md'), 'utf8');

/** `restore <Entity> <table>` lines from step 6, in order, first pass of each entity. */
const restoreLines = [...doc.matchAll(/^restore ([A-Za-z]+) ([a-z_]+)/gm)].map((m) => ({ entity: m[1], table: m[2] }));
const firstIndex = new Map();
restoreLines.forEach(({ table }, i) => { if (!firstIndex.has(table)) firstIndex.set(table, i); });

/** table -> tables it references, from every migration (create table and alter table). */
function foreignKeys() {
  const dir = join(ROOT, 'supabase/migrations');
  /** @type {Map<string, Set<string>>} */
  const refs = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8').replace(/--.*$/gm, '');
    for (const stmt of sql.split(';')) {
      const owner = stmt.match(/(?:create table(?: if not exists)?|alter table(?: only)?(?: if exists)?)\s+(?:public\.)?([a-z_]+)/i)?.[1];
      if (!owner) continue;
      for (const m of stmt.matchAll(/references\s+(?:public\.)?([a-z_.]+)\s*\(/gi)) {
        if (!refs.has(owner)) refs.set(owner, new Set());
        refs.get(owner).add(m[1]);
      }
    }
  }
  return refs;
}

test('step 6 restores every entity the nightly backup copies, to the right table', () => {
  assert.ok(restoreLines.length >= 12, 'parsed too few restore lines from RESTORE.md; the regex has drifted');
  const db = readFileSync(join(ROOT, 'worker/lib/db.js'), 'utf8');
  const missing = [];
  for (const entity of ENTITIES) {
    const table = db.match(new RegExp(`\\b${entity}: '([a-z_]+)'`))?.[1];
    assert.ok(table, `no table for ${entity} in worker/lib/db.js`);
    if (!restoreLines.some((l) => l.entity === entity && l.table === table)) missing.push(`${entity} -> ${table}`);
    assert.ok(doc.includes(`| ${entity} | \`${table}\` |`), `${entity} is missing from the entity table in RESTORE.md`);
  }
  assert.deepEqual(missing, [], 'entities backed up but never restored by docs/RESTORE.md step 6');
});

test('step 6 restores each table after every table it references', () => {
  const refs = foreignKeys();
  const late = [];
  for (const [table, i] of firstIndex) {
    for (const parent of refs.get(table) || []) {
      if (parent === table || parent.startsWith('auth.')) continue; // self-references take two passes; Auth users are step 5
      const j = firstIndex.get(parent);
      if (j === undefined || j > i) late.push(`${table} is restored before ${parent}, which it references`);
    }
  }
  assert.deepEqual(late, []);
});

test('the foreign-key reader sees the references it must', () => {
  const refs = foreignKeys();
  assert.ok(refs.get('group_entry_events')?.has('group_entries'), 'group_entry_events -> group_entries not found; the migration parser has drifted');
  assert.ok(refs.get('group_entries')?.has('groups'));
});
