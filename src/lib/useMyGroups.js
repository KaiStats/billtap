/**
 * The groups this person can see: the ones this phone has opened
 * (src/lib/groupStore.js) plus, when signed in, the ones they created or saved
 * on any device. Shared by Home and the Add sheet so both list the same set.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import { getMe, listGroups, rememberGroup } from "@/lib/groupStore";

/** Local first, then the account's groups that this phone has not seen. Pure, for tests. */
export function mergeGroups(local, remote) {
  const byId = new Map(local.map((g) => [g.id, g]));
  for (const g of remote || []) {
    const known = byId.get(g.id);
    // A signed-in creator can edit on any phone, with or without the key.
    if (known) { if (g.role === 'creator' && !known.creator) byId.set(g.id, { ...known, creator: true }); continue; }
    byId.set(g.id, { id: g.id, name: g.name, kind: g.kind, members: (g.members || []).filter((m) => !m.left).length, creator: g.role === 'creator' });
  }
  return [...byId.values()];
}

export function useMyGroups() {
  const { isAuthenticated } = useAuth();
  const [local, setLocal] = useState(() => listGroups());
  const [remote, setRemote] = useState([]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    invoke("listMyGroups", {}).then((r) => {
      if (cancelled) return;
      const list = r?.data?.groups || [];
      // Who you are in each group travels with the account, so a new phone
      // can show your balances without asking again.
      for (const g of list) if (g.me && !getMe(g.id)) rememberGroup({ id: g.id, me: g.me });
      setRemote(list);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isAuthenticated]);

  const refresh = useCallback(() => setLocal(listGroups()), []);
  const groups = useMemo(() => mergeGroups(local, remote), [local, remote]);
  return { groups, refresh };
}
