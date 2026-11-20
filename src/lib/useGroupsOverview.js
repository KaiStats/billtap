/**
 * Every group's ledger, loaded once, turned into where you stand.
 *
 * Reads each group with the same getGroup the group screen uses and hands the
 * entries to shared/standing.js, so Home's numbers are the group screen's
 * numbers. Groups where this phone does not know which member you are are
 * still loaded (for activity) and reported as unknown (for balances).
 */
import { useEffect, useState } from "react";
import { invoke } from "@/api/functions";
import { getEditKey, getMe } from "@/lib/groupStore";
import { groupStanding } from "../../shared/standing.js";

/** At most this many groups are read on open; a person with more opens them one by one. */
export const MAX_GROUPS = 20;

export function useGroupsOverview(groups) {
  const [state, setState] = useState({ loading: groups.length > 0, loaded: [], standings: [] });
  const ids = groups.slice(0, MAX_GROUPS).map((g) => g.id).join(",");

  useEffect(() => {
    let cancelled = false;
    const list = groups.slice(0, MAX_GROUPS);
    if (!list.length) { setState({ loading: false, loaded: [], standings: [] }); return undefined; }
    setState((s) => ({ ...s, loading: true }));
    (async () => {
      const results = await Promise.all(list.map(async (g) => {
        try {
          const res = await invoke("getGroup", { group_id: g.id, edit_key: getEditKey(g.id) || undefined });
          const { group, entries, can_edit } = res.data;
          return { group, entries: entries || [], canEdit: Boolean(can_edit), me: getMe(g.id) };
        } catch {
          return null;
        }
      }));
      if (cancelled) return;
      const loaded = results.filter(Boolean);
      const standings = loaded.map((l) => groupStanding({ group: l.group, entries: l.entries, me: l.me, canEdit: l.canEdit }));
      setState({ loading: false, loaded, standings });
    })();
    return () => { cancelled = true; };
    // `ids` captures the list; the array itself changes identity every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  return state;
}
