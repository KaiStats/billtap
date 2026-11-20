/**
 * Join counts (worker/routes/fn/funnel.js, migration 0040): only known steps,
 * only a step name reaches the database, and counting never fails the caller.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HANDLERS } from './routes/functions.js';
import { FUNNEL_STEPS } from '../shared/funnel.js';

const ENV = { DATA_BACKEND: 'supabase', SUPABASE_URL: 'https://stub.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', SUPABASE_ANON_KEY: 'a' };

/** Replaces fetch for one test; records every call. */
function stubFetch(answer) {
  const calls = [];
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return answer(String(url));
  };
  return { calls, restore: () => { globalThis.fetch = inner; } };
}

const call = (body, env = ENV) => HANDLERS.countFunnelStep({ env, request: new Request('https://billtap.app/api/fn/countFunnelStep', { method: 'POST' }), body });

test('a known step adds one through count_funnel_step, with the step name and nothing else', async () => {
  const f = stubFetch(() => new Response('', { status: 204 }));
  try {
    const res = await call({ step: 'join_ok', participant_id: 'p_secret', session_id: 's_secret', name: 'Ana' });
    assert.equal(res.status, 204);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, 'https://stub.supabase.co/rest/v1/rpc/count_funnel_step');
    assert.deepEqual(f.calls[0].body, { p_step: 'join_ok' });
  } finally { f.restore(); }
});

test('an unknown step is refused and never reaches the database', async () => {
  const f = stubFetch(() => new Response('', { status: 204 }));
  try {
    for (const step of ['drop table', 'JOIN_OK', '', null, 42, { step: 'join_ok' }]) {
      const res = await call({ step });
      assert.equal(res.status, 400, `step ${JSON.stringify(step)}`);
    }
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test('a database that refuses or cannot be reached still answers 204', async () => {
  for (const answer of [() => new Response('nope', { status: 404 }), () => { throw new Error('offline'); }]) {
    const f = stubFetch(answer);
    const errors = [];
    const log = console.error;
    console.error = (line) => errors.push(line);
    try {
      const res = await call({ step: 'guest_opened' });
      assert.equal(res.status, 204);
      assert.equal(errors.length, 1, 'the failure is logged once');
    } finally { f.restore(); console.error = log; }
  }
});

test('without a database configured nothing is called and the answer is 204', async () => {
  const f = stubFetch(() => new Response('', { status: 204 }));
  try {
    const res = await call({ step: 'join_sent' }, { DATA_BACKEND: 'supabase' });
    assert.equal(res.status, 204);
    assert.equal(f.calls.length, 0);
  } finally { f.restore(); }
});

test('migration 0040 allows exactly the steps the app counts', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0040_funnel_counts.sql', import.meta.url), 'utf8');
  const check = sql.match(/check \(step in \(([\s\S]*?)\)\)/);
  assert.ok(check, 'the step check is present');
  const listed = [...check[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...FUNNEL_STEPS].sort());
  // And the view has a column for every step.
  for (const step of FUNNEL_STEPS) assert.match(sql, new RegExp(`as ${step}\\b`), `join_funnel has ${step}`);
});

test('the counter is rate limited per diner', () => {
  const src = readFileSync(new URL('./lib/rate-limit.js', import.meta.url), 'utf8');
  const perParticipant = src.slice(src.indexOf('const PER_PARTICIPANT'), src.indexOf(']);', src.indexOf('const PER_PARTICIPANT')));
  assert.match(perParticipant, /'\/api\/fn\/countFunnelStep'/);
});
