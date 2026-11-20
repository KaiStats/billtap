/**
 * Running Tab 2.0: carry a restaurant split into a group, so it joins the
 * balance those people already keep instead of being settled on its own.
 *
 * The host picks a group this phone can edit, or starts one named after the
 * bill. Diners are matched to members by name, and anyone missing is added.
 * The bill becomes one expense, paid by the host, with each diner's exact
 * share from the split. Whatever nobody claimed stays with the host, as it did
 * at the table. Diners who already paid at the table get a confirmed payment
 * alongside it, so nobody is asked for the same money twice.
 */
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@/api/functions";
import { listGroups, rememberGroup, viewLink } from "@/lib/groupStore";
import { billToEntries, sameName as same } from "@/lib/billToGroup";
import { FieldLabel, Sheet, inputClass, shareOrCopy } from "./ui";
import { t } from "../../../shared/i18n.js";

/**
 * @param {{ open: boolean, onClose: () => void, session: any, guestName?: string|null }} props
 * `guestName` set means a diner is keeping the bill (from /claim): they name
 * who paid the restaurant, and they are "me" in the group. Unset means the
 * host, who paid it.
 */
export default function AddToGroupSheet({ open, onClose, session, guestName = null }) {
  const guest = Boolean(guestName);
  const editable = useMemo(() => listGroups().filter((g) => g.edit_key), []);
  const [target, setTarget] = useState("new");
  const [name, setName] = useState("");
  const [hostName, setHostName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!open) return;
    setTarget(editable[0]?.id || "new");
    setName(session?.title ? t("{title} crew", { title: session.title }) : t("Dinner group"));
    if (guest) setHostName("");
    else { try { setHostName(localStorage.getItem("billtap-group-my-name") || ""); } catch { setHostName(""); } }
    setError("");
    setDone(null);
  }, [open, editable, session, guest]);

  const diners = (session?.participants || []).map((p) => p.name).filter(Boolean);

  const add = async () => {
    setError("");
    if (!hostName.trim()) return setError(guest ? "Add the name of whoever paid the restaurant." : "Add your name, as the person who paid the restaurant.");
    setBusy(true);
    try {
      let groupId = target;
      let editKey;
      let members;
      if (target === "new") {
        // One name per person: whoever paid is often a diner too.
        const people = [hostName.trim(), ...diners].filter((n, i, all) => all.findIndex((x) => same(x, n)) === i);
        const res = await invoke("createGroup", { name, kind: "other", members: people });
        groupId = res.data.group.id;
        editKey = res.data.edit_key;
        members = res.data.group.members;
        rememberGroup({ id: groupId, name: res.data.group.name, kind: "other", edit_key: editKey, me: res.data.me, members: members.length });
      } else {
        editKey = editable.find((g) => g.id === target)?.edit_key;
        const res = await invoke("getGroup", { group_id: groupId, edit_key: editKey });
        members = res.data.group.members;
        const missing = [hostName.trim(), ...diners].filter((n, i, all) => all.findIndex((x) => same(x, n)) === i).filter((n) => !members.some((m) => !m.left && same(m.name, n)));
        if (missing.length) {
          const up = await invoke("updateGroup", {
            group_id: groupId, edit_key: editKey,
            members: [...members.filter((m) => !m.left).map((m) => ({ id: m.id, name: m.name })), ...missing.map((n) => ({ name: n }))],
          });
          members = up.data.group.members;
        }
      }
      const payer = members.find((m) => !m.left && same(m.name, hostName));
      const { expense, payments } = billToEntries(session, members.filter((m) => !m.left), payer.id);
      await invoke("addGroupEntry", { group_id: groupId, edit_key: editKey, entry: expense });
      for (const p of payments) await invoke("reportGroupPayment", { group_id: groupId, edit_key: editKey, payment: p });
      if (guest) {
        const meMember = members.find((m) => !m.left && same(m.name, guestName));
        try { localStorage.setItem("billtap-group-my-name", guestName.trim()); } catch { /* fine */ }
        rememberGroup({ id: groupId, me: meMember?.id || null });
      } else {
        try { localStorage.setItem("billtap-group-my-name", hostName.trim()); } catch { /* fine */ }
        rememberGroup({ id: groupId, me: payer.id });
      }
      setDone(groupId);
    } catch (err) {
      setError(err?.message || "Couldn't add it. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Add to a group")}
      footer={done ? (
        <a href={`/g/${done}`} className="press flex items-center justify-center w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold">{t("Open the group")}</a>
      ) : (
        <button type="button" onClick={add} disabled={busy} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {busy ? t("Adding…") : t("Add this bill")}
        </button>
      )}
    >
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-foreground">{t("Added. The bill is now part of that group's running balance, and anyone who already paid you at the table is marked as paid.")}</p>
          <div className="rounded-xl p-4 space-y-3" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <p className="font-semibold text-foreground text-sm">{t("Invite the table")}</p>
            <p className="text-xs text-muted-foreground">{t("They see what they owe and can pay from the link. No app and no account, and anyone not on the list can add their own name.")}</p>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`sms:?&body=${encodeURIComponent(`${t("Our bills are on a running tab now, no app needed:")} ${viewLink(done)}`)}`}
                className="press h-11 rounded-xl border border-border font-semibold text-sm flex items-center justify-center"
              >
                {t("Text it")}
              </a>
              <button
                type="button"
                onClick={() => shareOrCopy({ title: t("Our running tab"), text: t("Our bills are on a running tab now, no app needed:"), url: viewLink(done) })}
                className="press h-11 rounded-xl border border-border font-semibold text-sm"
              >
                {t("Share link")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("Same people every week? Put the bill on a running tab with them and settle up once, not after every dinner.")}{guest ? " " + t("Anyone who already paid at the table is marked as paid.") : ""}</p>
          <div>
            <FieldLabel htmlFor="atg-target">{t("Group")}</FieldLabel>
            <select id="atg-target" className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)}>
              {editable.map((g) => <option key={g.id} value={g.id}>{g.name || t("Group")}</option>)}
              <option value="new">{t("Start a new group")}</option>
            </select>
          </div>
          {target === "new" && (
            <div>
              <FieldLabel htmlFor="atg-name">{t("New group name")}</FieldLabel>
              <input id="atg-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div>
            <FieldLabel htmlFor="atg-host">{guest ? t("Who paid the restaurant?") : t("Your name (you paid the restaurant)")}</FieldLabel>
            <input id="atg-host" className={inputClass} value={hostName} maxLength={40} onChange={(e) => setHostName(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">{diners.length ? t("Diners: {names}. Anyone not already in the group is added by name.", { names: diners.join(", ") }) : t("Nobody has joined this bill yet.")}</p>
          {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}
        </div>
      )}
    </Sheet>
  );
}
