#!/usr/bin/env node
/**
 * Makes the key pair that identifies BillTap to push services (VAPID, RFC 8292).
 *
 *   node scripts/generate-vapid-keys.mjs
 *
 * Prints two values. Set both on the Worker, then deploy:
 *   npx wrangler secret put VAPID_PRIVATE_KEY   (the private one; never commit it)
 *   VAPID_PUBLIC_KEY as a var in wrangler.jsonc or the dashboard (it is public)
 *
 * Keep the private key in the password manager too. Changing the pair later
 * stops every existing subscription from receiving messages until each phone
 * turns notifications on again.
 */
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log(`VAPID_PUBLIC_KEY=${b64url(publicRaw)}`);
console.log(`VAPID_PRIVATE_KEY=${d}`);
