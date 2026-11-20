/**
 * An in-memory PostgREST, enough for the Groups handlers: eq and is.null
 * filters, limit and offset, insert with a primary key, conditional PATCH and
 * DELETE with the entries and reminder-subscription cascade. Installed by replacing globalThis.fetch, so
 * the real worker/lib/db.js runs unchanged on top of it.
 *
 * Shared by worker/groups.test.mjs and the browser suite in
 * scripts/groups.browser.mjs, so the two cannot drift.
 */
export function fakeDb({ user = null, budget = Infinity } = {}) {
  const tables = { groups: new Map(), group_entries: new Map(), group_saves: new Map(), group_reminder_subs: new Map(), group_entry_events: new Map(), group_push_subs: new Map(), profiles: new Map(), split_saves: new Map(), sessions: new Map() };
  const original = globalThis.fetch;
  let budgetUsed = 0;
  const objects = new Map();
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname.includes('/auth/v1/user')) {
      return user ? new Response(JSON.stringify(user), { status: 200 }) : new Response('{}', { status: 401 });
    }
    // Supabase Storage, enough for the group receipt photos: upload, delete,
    // list a folder, sign a read URL. `objects` maps "bucket/key" to bytes.
    if (u.pathname.includes('/storage/v1/object/')) {
      const rest = decodeURIComponent(u.pathname.split('/storage/v1/object/')[1]);
      const method = init.method || 'GET';
      if (rest.startsWith('sign/')) {
        const key = rest.slice(5);
        if (!objects.has(key)) return new Response('{"error":"not_found"}', { status: 400 });
        return new Response(JSON.stringify({ signedURL: `/object/sign/${key}?token=fake` }), { status: 200 });
      }
      if (rest.startsWith('list/')) {
        const bucket = rest.slice(5);
        const { prefix = '' } = JSON.parse(init.body || '{}');
        const names = new Map();
        for (const k of objects.keys()) {
          if (!k.startsWith(`${bucket}/${prefix}`)) continue;
          const tail = k.slice(bucket.length + 1 + prefix.length);
          const [first, ...more] = tail.split('/');
          names.set(first, more.length ? { name: first, id: null } : { name: first, id: k });
        }
        return new Response(JSON.stringify([...names.values()]), { status: 200 });
      }
      if (method === 'POST') { objects.set(rest, new Uint8Array(await new Response(init.body).arrayBuffer())); return new Response('{}', { status: 200 }); }
      if (method === 'DELETE') { objects.delete(rest); return new Response('{}', { status: 200 }); }
      return new Response('', { status: 404 });
    }
    const name = u.pathname.replace('/rest/v1/', '');
    // The daily send budget (migration 0032): true until `budget` units are used.
    if (name === 'rpc/consume_daily_budget') {
      budgetUsed += 1;
      return new Response(JSON.stringify(budgetUsed <= budget), { status: 200 });
    }
    const table = tables[name];
    if (!table) return new Response('[]', { status: 200 });
    const method = init.method || 'GET';
    const match = (row) => {
      for (const [k, v] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
        if (v.startsWith('eq.') && String(row[k]) !== v.slice(3)) return false;
        if (v === 'is.null' && row[k] != null) return false;
        if (v === 'not.is.null' && row[k] == null) return false;
      }
      return true;
    };
    if (method === 'POST') {
      const row = JSON.parse(init.body);
      if (table.has(row.id)) return new Response(JSON.stringify({ code: '23505', message: 'duplicate key' }), { status: 409 });
      // group_entries_client_id_idx (migration 0038): one entry per client id per group.
      if (name === 'group_entries' && row.client_id && [...table.values()].some((r) => r.group_id === row.group_id && r.client_id === row.client_id)) {
        return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "group_entries_client_id_idx"' }), { status: 409 });
      }
      const stored = { version: 0, deleted_at: null, created_date: new Date().toISOString(), ...row };
      table.set(row.id, stored);
      return new Response(JSON.stringify([stored]), { status: 201 });
    }
    if (method === 'PATCH') {
      const rows = [...table.values()].filter(match);
      const patch = JSON.parse(init.body);
      for (const r of rows) Object.assign(r, patch);
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    if (method === 'DELETE') {
      const rows = [...table.values()].filter(match);
      for (const r of rows) {
        table.delete(r.id);
        if (name === 'groups') {
          for (const [id, e] of tables.group_entries) if (e.group_id === r.id) tables.group_entries.delete(id);
          for (const [id, e] of tables.group_reminder_subs) if (e.group_id === r.id) tables.group_reminder_subs.delete(id);
          for (const [id, e] of tables.group_entry_events) if (e.group_id === r.id) tables.group_entry_events.delete(id);
          for (const [id, e] of tables.group_push_subs) if (e.group_id === r.id) tables.group_push_subs.delete(id);
        }
      }
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    let rows = [...table.values()].filter(match);
    const offset = Number(u.searchParams.get('offset') || 0);
    const limit = Number(u.searchParams.get('limit') || 1e9);
    rows = rows.slice(offset, offset + limit);
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { tables, objects, budgetUsed: () => budgetUsed, restore: () => { globalThis.fetch = original; } };
}

