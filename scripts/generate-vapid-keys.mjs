#!/usr/bin/env node
/**
 * Makes the key pair that identifies BillTap to push services (VAPID, RFC 8292).
 *
 *   node scripts/generate-vapid-keys.mjs
 *
 * Run it on your own machine, so the private key never passes through a chat
 * or a log. It writes both keys to a file only you can read and prints the
 * commands that put them on the Worker as secrets. Secrets, not dashboard
 * vars: wrangler.jsonc has a `vars` block, so every deploy replaces the
 * Worker's plain-text vars with it, and a key set there would vanish. The
 * public key is not secret, but storing it the same way keeps it safe too.
 * No redeploy is needed: the Worker reads them on the next request.
 *
 * Keep the private key in the password manager too. Changing the pair later
 * stops every existing subscription from receiving messages until each phone
 * turns notifications on again.
 */
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
const file = `${process.env.HOME || '.'}/billtap-vapid-keys.txt`;
const { writeFileSync } = await import('node:fs');
writeFileSync(file, `VAPID_PUBLIC_KEY=${b64url(publicRaw)}\nVAPID_PRIVATE_KEY=${d}\n`, { mode: 0o600 });
console.log(`Keys written to ${file} (readable only by you). From this repo's folder, run:\n`);
console.log(`  grep '^VAPID_PUBLIC_KEY=' ${file} | cut -d= -f2- | tr -d '\\n' | npx wrangler secret put VAPID_PUBLIC_KEY --env=""`);
console.log(`  grep '^VAPID_PRIVATE_KEY=' ${file} | cut -d= -f2- | tr -d '\\n' | npx wrangler secret put VAPID_PRIVATE_KEY --env=""\n`);
console.log('Then copy both lines of the file into your password manager and delete the file.');
