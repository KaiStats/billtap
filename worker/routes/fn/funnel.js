/**
 * Counts one step of a guest joining a split (shared/funnel.js).
 *
 * Adds one to today's count for that step and stores nothing else: not the
 * split, not the guest, not the caller's address. Rate limited like every
 * public write (worker/lib/rate-limit.js), so a script can inflate a number
 * but cannot reach anything.
 *
 * Never fails the caller. A count that cannot be written is logged and the
 * answer is still 204: counting must never be the thing that breaks a table.
 */
import { isFunnelStep } from '../../../shared/funnel.js';
import { TIMEOUTS, fetchWithTimeout } from '../../lib/http.js';
import { json } from '../../lib/email.js';

const noContent = () => new Response(null, { status: 204 });

export const FUNNEL_HANDLERS = {
  async countFunnelStep({ env, body }) {
    const step = body?.step;
    if (!isFunnelStep(step)) return json({ error: 'Unknown step' }, 400);
    if (!env?.SUPABASE_URL || !env?.SUPABASE_SERVICE_ROLE_KEY) return noContent();
    try {
      const res = await fetchWithTimeout(
        `${env.SUPABASE_URL}/rest/v1/rpc/count_funnel_step`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          },
          body: JSON.stringify({ p_step: step }),
        },
        TIMEOUTS.database,
      );
      if (!res.ok) {
        console.error(JSON.stringify({ level: 'error', job: 'funnel', step, status: res.status, hint: 'is migration 0040 applied?' }));
      }
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', job: 'funnel', step, message: error?.message }));
    }
    return noContent();
  },
};
