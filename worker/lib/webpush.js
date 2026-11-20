/**
 * Web Push, with nothing but WebCrypto: message encryption (RFC 8291,
 * "aes128gcm" from RFC 8188) and the VAPID signature that identifies BillTap
 * to the push service (RFC 8292).
 *
 * Checked against RFC 8291's own example, intermediate value by intermediate
 * value (worker/webpush.test.mjs), so it is the standard and not just
 * consistent with itself.
 *
 * The push service (Google, Mozilla, Apple) sees only the endpoint, the
 * ciphertext and its size. Only the phone that subscribed can read a message.
 */

import { fetchWithTimeout } from './http.js';

const enc = new TextEncoder();
/** A push service answers in well under this; a stuck one must not hold the Worker. */
const PUSH_TIMEOUT_MS = 5000;

export function b64urlEncode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text) {
  const s = String(text).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/** A P-256 key pair from the raw public point (65 bytes) and the private scalar (32 bytes). */
async function importPrivate(publicRaw, d, usages) {
  const jwk = { kty: 'EC', crv: 'P-256', x: b64urlEncode(publicRaw.slice(1, 33)), y: b64urlEncode(publicRaw.slice(33, 65)), d: b64urlEncode(d), ext: true };
  const algo = usages.includes('sign') ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'ECDH', namedCurve: 'P-256' };
  return crypto.subtle.importKey('jwk', jwk, algo, false, usages);
}

/**
 * Every value RFC 8291 derives, for one message. Exposed for the test against
 * the RFC's Appendix A; encryptPayload is what callers use.
 *
 * @param {{ uaPublic: Uint8Array, authSecret: Uint8Array, asPublic: Uint8Array, asPrivateKey: CryptoKey, salt: Uint8Array }} p
 */
export async function deriveKeys({ uaPublic, authSecret, asPublic, asPrivateKey, salt }) {
  const uaKey = await crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivateKey, 256));
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode('WebPush: info'), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm'), new Uint8Array([0, 1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce'), new Uint8Array([0, 1])))).slice(0, 12);
  return { ecdhSecret, prkKey, keyInfo, ikm, prk, cek, nonce };
}

/** The record size advertised in the header. One record carries the whole message. */
const RS = 4096;

/**
 * The encrypted body for one push message (RFC 8291 §4: a single record,
 * padding delimiter 0x02, header = salt || rs || idlen || as_public).
 *
 * @param {{ payload: Uint8Array, p256dh: string, auth: string, asKeys?: { publicRaw: Uint8Array, d: Uint8Array }, salt?: Uint8Array }} p
 *   `asKeys` and `salt` are for tests only; normally both are fresh per message.
 */
export async function encryptPayload({ payload, p256dh, auth, asKeys, salt }) {
  if (payload.length > RS - 17 - 86) throw new Error('push payload too large');
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new Error('bad subscription keys');
  let asPublic;
  let asPrivateKey;
  if (asKeys) {
    asPublic = asKeys.publicRaw;
    asPrivateKey = await importPrivate(asKeys.publicRaw, asKeys.d, ['deriveBits']);
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    asPrivateKey = pair.privateKey;
  }
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  const { cek, nonce } = await deriveKeys({ uaPublic, authSecret, asPublic, asPrivateKey, salt: s });
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, key, concat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([(RS >>> 24) & 255, (RS >>> 16) & 255, (RS >>> 8) & 255, RS & 255]);
  return concat(s, rs, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/**
 * The VAPID Authorization header value (RFC 8292): an ES256 JWT for the push
 * service's origin, valid for twelve hours, and BillTap's public key.
 *
 * @param {{ endpoint: string, publicKey: string, privateKey: string, subject: string, now?: number }} p
 *   keys as base64url: the raw 65-byte public point and the 32-byte private scalar
 */
export async function vapidAuthorization({ endpoint, publicKey, privateKey, subject, now = Date.now() }) {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const key = await importPrivate(b64urlDecode(publicKey), b64urlDecode(privateKey), ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64urlEncode(sig)}, k=${publicKey}`;
}

/**
 * Push services a subscription may point at. Anything else is refused, so a
 * stored "endpoint" can never make the Worker POST to an address of the
 * caller's choosing.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];
export function isPushEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname)) && endpoint.length <= 1000;
  } catch {
    return false;
  }
}

/**
 * Sends one message. Returns the push service's status: 201 delivered,
 * 404/410 the subscription is gone (the caller deletes it).
 *
 * @param {any} env needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
 * @param {{ endpoint: string, p256dh: string, auth: string }} sub
 * @param {object} message JSON, kept small
 */
export async function sendPush(env, sub, message) {
  if (!isPushEndpoint(sub.endpoint)) return 400;
  const body = await encryptPayload({ payload: enc.encode(JSON.stringify(message)), p256dh: sub.p256dh, auth: sub.auth });
  const authorization = await vapidAuthorization({
    endpoint: sub.endpoint, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: 'mailto:hello@billtap.app',
  });
  const res = await fetchWithTimeout(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
    body,
  }, PUSH_TIMEOUT_MS);
  return res.status;
}
