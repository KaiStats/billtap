/**
 * Backups are encrypted when a key is set, complete with auth users, and
 * restorable with the local decrypt script.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { runBackup, authUserRecord } from './routes/nightly-backup.js';
import { importBackupKey, openBackup, sealBackup } from './lib/backup-crypto.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = Buffer.alloc(32, 7).toString('base64');
const BASE_ENV = { DATA_BACKEND: 'supabase', SUPABASE_URL: 'https://stub.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };

const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

function stub() {
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname === '/auth/v1/admin/users') {
      return new Response(JSON.stringify({
        users: [{
          id: 'u1', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z',
          encrypted_password: '$2a$10$secret', app_metadata: { provider: 'email', providers: ['email'] },
          identities: [{ id: 'x' }], factors: [],
        }],
      }));
    }
    const offset = Number(u.searchParams.get('offset') || 0);
    const table = u.pathname.replace('/rest/v1/', '');
    return new Response(JSON.stringify(offset ? [] : [{ id: `${table}-1`, email: 'guest@example.com' }]));
  };
  const written = new Map();
  const BACKUP_BUCKET = {
    async put(key, body, options) { written.set(key, { body, options }); },
    async head(key) {
      const b = written.get(key)?.body;
      return b ? { size: typeof b === 'string' ? b.length : b.byteLength } : null;
    },
  };
  return { written, BACKUP_BUCKET };
}

test('with a key, no guest email or row reaches the bucket in plain text', async () => {
  const { written, BACKUP_BUCKET } = stub();
  const result = await runBackup({ ...BASE_ENV, BACKUP_ENCRYPTION_KEY: KEY, BACKUP_BUCKET });
  assert.equal(result.failed.length, 0, JSON.stringify(result.entities));

  const key = await importBackupKey(KEY);
  for (const [name, { body, options }] of written) {
    if (name.endsWith('manifest.json')) {
      const manifest = JSON.parse(body);
      assert.equal(manifest.encryption, 'aes-256-gcm/BTB1');
      assert.ok(!body.includes('@example.com'), 'the manifest carries personal data');
      continue;
    }
    assert.ok(name.endsWith('.json.enc'), `${name} was written without encryption`);
    assert.ok(!Buffer.from(body).toString('latin1').includes('@example.com'), `${name} leaks an email in the clear`);
    assert.equal(options.customMetadata.encryption, 'aes-256-gcm/BTB1');
    const plain = JSON.parse(await openBackup(key, name, body));
    assert.ok(Array.isArray(plain.records));
  }
});

test('auth users are backed up without password hashes or identities', async () => {
  const { written, BACKUP_BUCKET } = stub();
  await runBackup({ ...BASE_ENV, BACKUP_BUCKET });
  const [, obj] = [...written].find(([k]) => k.endsWith('/AuthUser.json'));
  const { records } = JSON.parse(obj.body);
  assert.deepEqual(records, [authUserRecord({
    id: 'u1', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { providers: ['email'] },
  })]);
  assert.ok(!obj.body.includes('encrypted_password'));
  assert.ok(!obj.body.includes('identities'));
});

test('without a key the backup still runs, and says so loudly', async () => {
  const alarms = [];
  console.error = (line) => alarms.push(String(line));
  const { written, BACKUP_BUCKET } = stub();
  const result = await runBackup({ ...BASE_ENV, BACKUP_BUCKET });
  assert.equal(result.failed.length, 0);
  assert.ok(alarms.some((l) => l.includes('backup_unencrypted')));
  assert.equal(JSON.parse(written.get(result.key).body).encryption, 'none');
});

test('a malformed key fails the run instead of quietly writing plain text', async () => {
  const { written, BACKUP_BUCKET } = stub();
  await assert.rejects(runBackup({ ...BASE_ENV, BACKUP_ENCRYPTION_KEY: 'too-short', BACKUP_BUCKET }), /32|base64/);
  assert.equal(written.size, 0);
});

test('a sealed object renamed to another table does not decrypt', async () => {
  const key = await importBackupKey(KEY);
  const sealed = await sealBackup(key, 'b/Session.json.enc', '{"records":[]}');
  await assert.rejects(openBackup(key, 'b/Restaurant.json.enc', sealed));
  assert.equal(await openBackup(key, 'b/Session.json.enc', sealed), '{"records":[]}');
});

test('scripts/decrypt-backup.mjs restores a downloaded backup folder to plain JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'billtap-backup-'));
  try {
    const { written, BACKUP_BUCKET } = stub();
    await runBackup({ ...BASE_ENV, BACKUP_ENCRYPTION_KEY: KEY, BACKUP_BUCKET });
    // Lay the bucket out on disk the way `wrangler r2 object get` / rclone would.
    for (const [name, { body }] of written) {
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, typeof body === 'string' ? body : Buffer.from(body));
    }
    const folder = join(dir, [...written.keys()][0].split('/')[0]);
    execFileSync(process.execPath, [join(ROOT, 'scripts/decrypt-backup.mjs'), folder], {
      env: { ...process.env, BACKUP_ENCRYPTION_KEY: KEY },
      stdio: 'pipe',
    });
    const restaurants = JSON.parse(readFileSync(join(folder, 'Restaurant.json'), 'utf8'));
    assert.equal(restaurants.entity, 'Restaurant');
    const users = JSON.parse(readFileSync(join(folder, 'AuthUser.json'), 'utf8'));
    assert.equal(users.records[0].email, 'owner@example.com');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
