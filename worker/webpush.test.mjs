/**
 * worker/lib/webpush.js against RFC 8291's own example (Section 5 and
 * Appendix A, values copied from the RFC), and VAPID signatures that verify.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64urlDecode, b64urlEncode, deriveKeys, encryptPayload, isPushEndpoint, vapidAuthorization } from './lib/webpush.js';

// RFC 8291 Section 5 / Appendix A. Line wraps from the RFC removed.
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  ecdhSecret: 'kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs',
  prkKey: 'Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k',
  ikm: 'S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg',
  prk: '09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc',
  cek: 'oIhVW04MRdy2XN9CiKLxTg',
  nonce: '4h_95klXJ5E_qnoN',
  header: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

test('every intermediate value matches RFC 8291 Appendix A', async () => {
  const asPublic = b64urlDecode(RFC.asPublic);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64urlEncode(asPublic.slice(1, 33)), y: b64urlEncode(asPublic.slice(33)), d: RFC.asPrivate };
  const asPrivateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const k = await deriveKeys({ uaPublic: b64urlDecode(RFC.uaPublic), authSecret: b64urlDecode(RFC.auth), asPublic, asPrivateKey, salt: b64urlDecode(RFC.salt) });
  assert.equal(b64urlEncode(k.ecdhSecret), RFC.ecdhSecret);
  assert.equal(b64urlEncode(k.prkKey), RFC.prkKey);
  assert.equal(b64urlEncode(k.ikm), RFC.ikm);
  assert.equal(b64urlEncode(k.prk), RFC.prk);
  assert.equal(b64urlEncode(k.cek), RFC.cek);
  assert.equal(b64urlEncode(k.nonce), RFC.nonce);
});

test('the encrypted body is byte for byte the RFC 8291 example', async () => {
  const body = await encryptPayload({
    payload: b64urlDecode(RFC.plaintext),
    p256dh: RFC.uaPublic,
    auth: RFC.auth,
    asKeys: { publicRaw: b64urlDecode(RFC.asPublic), d: b64urlDecode(RFC.asPrivate) },
    salt: b64urlDecode(RFC.salt),
  });
  // Compared as bytes: the 86-byte header is not a multiple of three, so its
  // base64 cannot simply be joined to the ciphertext's.
  const expected = new Uint8Array([...b64urlDecode(RFC.header), ...b64urlDecode(RFC.ciphertext)]);
  assert.deepEqual([...body], [...expected]);
  assert.equal(b64urlDecode(RFC.header).length, 86);
  assert.equal(new TextDecoder().decode(b64urlDecode(RFC.plaintext)), 'When I grow up, I want to be a watermelon');
});

test('a VAPID token verifies with the public key and names the push service', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const now = Date.UTC(2026, 10, 19, 12);
  const value = await vapidAuthorization({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', publicKey: b64urlEncode(pub), privateKey: jwk.d, subject: 'mailto:hello@billtap.app', now });
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(value);
  assert.ok(m, value);
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'mailto:hello@billtap.app' });
  assert.equal(m[4], b64urlEncode(pub));
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, b64urlDecode(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
  assert.equal(ok, true);
});

test('only real push services can be an endpoint', () => {
  assert.equal(isPushEndpoint('https://fcm.googleapis.com/fcm/send/x'), true);
  assert.equal(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'), true);
  assert.equal(isPushEndpoint('https://web.push.apple.com/QH8d'), true);
  assert.equal(isPushEndpoint('https://wns2-by3p.notify.windows.com/w/?token=x'), true);
  assert.equal(isPushEndpoint('http://fcm.googleapis.com/x'), false);
  assert.equal(isPushEndpoint('https://fcm.googleapis.com.evil.com/x'), false);
  assert.equal(isPushEndpoint('https://evilpush.apple.com.attacker.net/'), false);
  assert.equal(isPushEndpoint('https://169.254.169.254/latest'), false);
  assert.equal(isPushEndpoint('https://fcm.googleapis.com:8443/x'), false);
  assert.equal(isPushEndpoint('not a url'), false);
});
