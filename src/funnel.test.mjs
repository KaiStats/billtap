/** src/lib/funnel.js: once per step per split per page, known steps only, never throws. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countStep, _resetCounted } from './lib/funnel.js';

function capture(answer = () => new Response(null, { status: 204 })) {
  const sent = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers }); return answer(); };
  return { sent, restore: () => { globalThis.fetch = inner; } };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('a step is sent once per split per page, with only the step and the diner id', async () => {
  _resetCounted();
  const c = capture();
  try {
    countStep('guest_opened', { sessionId: 's_1', participantId: 'p_1' });
    countStep('guest_opened', { sessionId: 's_1', participantId: 'p_1' });
    countStep('guest_opened', { sessionId: 's_2', participantId: 'p_1' });
    await settle();
    assert.equal(c.sent.length, 2);
    assert.ok(c.sent[0].url.endsWith('/api/fn/countFunnelStep'));
    assert.deepEqual(c.sent[0].body, { step: 'guest_opened', participant_id: 'p_1' });
    assert.equal(c.sent[0].headers['X-BillTap-Participant'], 'p_1');
  } finally { c.restore(); }
});

test('an unknown step is never sent', async () => {
  _resetCounted();
  const c = capture();
  try {
    countStep('made_up');
    countStep('');
    await settle();
    assert.equal(c.sent.length, 0);
  } finally { c.restore(); }
});

test('a failed or refused send never throws', async () => {
  _resetCounted();
  for (const answer of [() => { throw new Error('offline'); }, () => new Response('{"error":"x"}', { status: 500 })]) {
    const c = capture(answer);
    try {
      assert.doesNotThrow(() => countStep('join_failed', { sessionId: String(Math.random()) }));
      await settle();
    } finally { c.restore(); }
  }
});
