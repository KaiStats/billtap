/**
 * Encryption for the nightly backup objects in R2.
 *
 * The backups hold guest email addresses and every restaurant's settings. R2
 * encrypts at rest, but anyone with access to the bucket (an API token, the
 * dashboard, a leaked credential) reads plain JSON. With BACKUP_ENCRYPTION_KEY
 * set, every entity object is sealed with AES-256-GCM before it is written,
 * so the bucket alone is not enough to read it.
 *
 * Object format, version 1:
 *
 *   bytes 0..3    ASCII "BTB1"   (BillTap Backup, format 1)
 *   bytes 4..15   96-bit random IV, new for every object
 *   bytes 16..    AES-GCM ciphertext followed by its 128-bit tag
 *
 * The object key is bound as additional authenticated data, so an encrypted
 * Session.json renamed to Restaurant.json.enc fails to decrypt rather than
 * restoring the wrong table.
 *
 * The key is 32 random bytes, base64-encoded:  openssl rand -base64 32
 * Keep a copy outside Cloudflare (a password manager). Losing it makes every
 * encrypted backup unreadable, by design.
 *
 * Runs in the Worker and in Node 20+ (scripts/decrypt-backup.mjs): both have
 * WebCrypto on globalThis.crypto.
 */

export const MAGIC = 'BTB1';
const IV_BYTES = 12;
const enc = new TextEncoder();
const dec = new TextDecoder();

function fromBase64(text) {
  const binary = atob(String(text).trim());
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** Imports BACKUP_ENCRYPTION_KEY. Throws on anything that is not exactly 32 bytes. */
export async function importBackupKey(base64Key) {
  let raw;
  try {
    raw = fromBase64(base64Key);
  } catch {
    throw new Error('BACKUP_ENCRYPTION_KEY is not valid base64 — generate one with `openssl rand -base64 32`');
  }
  if (raw.length !== 32) {
    throw new Error(`BACKUP_ENCRYPTION_KEY decodes to ${raw.length} bytes; AES-256 needs exactly 32`);
  }
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Seals a string. Returns the object bytes. */
export async function sealBackup(key, objectKey, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(objectKey) },
    key,
    enc.encode(plaintext),
  ));
  const out = new Uint8Array(MAGIC.length + IV_BYTES + cipher.length);
  out.set(enc.encode(MAGIC), 0);
  out.set(iv, MAGIC.length);
  out.set(cipher, MAGIC.length + IV_BYTES);
  return out;
}

/** Opens object bytes written by sealBackup. Throws if tampered, renamed, or the key is wrong. */
export async function openBackup(key, objectKey, bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (dec.decode(data.subarray(0, MAGIC.length)) !== MAGIC) {
    throw new Error('not a BillTap encrypted backup (missing BTB1 header)');
  }
  const iv = data.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const cipher = data.subarray(MAGIC.length + IV_BYTES);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(objectKey) },
    key,
    cipher,
  );
  return dec.decode(plain);
}
