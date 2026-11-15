#!/usr/bin/env node
/**
 * Decrypts a downloaded nightly backup folder to plain JSON, for a restore.
 *
 *   BACKUP_ENCRYPTION_KEY=... node scripts/decrypt-backup.mjs ./billtap-backup-2026-11-15
 *
 * The folder is one night's prefix from the R2 bucket `billtap-backups`, laid
 * out on disk with its original name (see docs/RESTORE.md for how to download
 * it). Every `<Entity>.json.enc` inside is written back as `<Entity>.json`
 * next to it. The folder name matters: the object key
 * (`<folder>/<Entity>.json.enc`) is authenticated with the data, so a file
 * moved to a differently named folder will not decrypt. Pass --prefix to
 * override the folder name when it was renamed on download.
 *
 * Read the key from the environment, never from an argument, so it does not
 * land in shell history.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { importBackupKey, openBackup } from '../worker/lib/backup-crypto.js';

const args = process.argv.slice(2);
const prefixAt = args.indexOf('--prefix');
const prefixArg = prefixAt >= 0 ? args.splice(prefixAt, 2)[1] : null;
const folder = args[0];

if (!folder) {
  console.error('usage: BACKUP_ENCRYPTION_KEY=... node scripts/decrypt-backup.mjs <backup-folder> [--prefix billtap-backup-YYYY-MM-DD]');
  process.exit(2);
}
if (!process.env.BACKUP_ENCRYPTION_KEY) {
  console.error('BACKUP_ENCRYPTION_KEY is not set in the environment.');
  process.exit(2);
}

const dir = resolve(folder);
const prefix = prefixArg || basename(dir);
const key = await importBackupKey(process.env.BACKUP_ENCRYPTION_KEY);

const files = readdirSync(dir).filter((f) => f.endsWith('.json.enc'));
if (!files.length) {
  console.error(`No .json.enc files in ${dir}. Is this an encrypted backup folder?`);
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  const objectKey = `${prefix}/${file}`;
  try {
    const plain = await openBackup(key, objectKey, readFileSync(join(dir, file)));
    const out = join(dir, file.replace(/\.enc$/, ''));
    writeFileSync(out, plain);
    const { count } = JSON.parse(plain);
    console.log(`ok    ${file} -> ${basename(out)} (${count} records)`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL  ${file}: ${error?.message || error} (wrong key, renamed folder, or damaged file)`);
  }
}

try {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (!manifest.complete) console.error(`warning: the manifest marks this backup incomplete; failed: ${manifest.failed.join(', ')}`);
} catch {
  console.error('warning: no readable manifest.json in this folder');
}

process.exit(failed ? 1 : 0);
