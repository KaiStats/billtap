/**
 * The group's name, its people, and each person's payment app.
 *
 * A person is a name. Nobody added here gets an email, a text or an
 * invitation, and nobody has to sign up for anything to be counted; that is
 * the whole of the answer to "my retired in-laws will never install an app".
 *
 * Removing someone who is part of the history keeps them as "left" so every
 * old expense still adds up (the Worker decides that, not this screen).
 */
import { useEffect, useState } from "react";
import { Plus, Trash2, UserMinus } from "lucide-react";
import { HANDLE_PROMPT, normalizeHandle } from "../../../shared/payment-apps.js";
import { Avatar, Chip, FieldLabel, Sheet, inputBase, inputClass } from "./ui";

const KINDS = [
  { id: "home", label: "Home" },
  { id: "trip", label: "Trip" },
  { id: "couple", label: "Couple" },
  { id: "other", label: "Other" },
];

/**
 * @param {{
 *   open: boolean, onClose: () => void,
 *   group: { name: string, kind: string, members: Array<any> },
 *   onSave: (patch: object) => Promise<void>,
 *   onDeleteGroup: () => void, onForget: () => void,
 *   me: string|null, onPickMe: (id: string) => void,
 * }} props
 */
export default function PeopleSheet({ open, onClose, group, onSave, onDeleteGroup, onForget, me, onPickMe }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("other");
  const [people, setPeople] = useState([]);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setKind(group.kind);
    setPeople(group.members.filter((m) => !m.left).map((m) => ({
      id: m.id,
      name: m.name,
      method: m.payment?.method || "",
      handle: m.payment?.handle || "",
    })));
    setNewName("");
    setError("");
    // Only when it opens, so a background refresh cannot undo an edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const add = () => {
    const n = newName.trim();
    if (!n) return;
    setPeople((p) => [...p, { id: null, key: Date.now(), name: n, method: "", handle: "" }]);
    setNewName("");
  };

  const save = async () => {
    setError("");
    const members = [];
    for (const p of people) {
      if (!p.name.trim()) continue;
      let payment = null;
      if (p.method && p.handle.trim()) {
        const r = normalizeHandle(p.method, p.handle);
        if ("error" in r) { setError(`${p.name}: ${r.error}`); return; }
        payment = { method: p.method, handle: r.handle };
      }
      members.push({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), payment });
    }
    if (!members.length) { setError("A group needs at least one person."); return; }
    setSaving(true);
    try {
      await onSave({ name, kind, members });
      onClose();
    } catch (err) {
      setError(err?.message || "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const left = group.members.filter((m) => m.left);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="People & settings"
      footer={
        <button type="button" onClick={save} disabled={saving} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {saving ? "Saving…" : "Save"}
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <FieldLabel htmlFor="grp-name">Group name</FieldLabel>
          <input id="grp-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}
        </div>

        <div className="space-y-3">
          <FieldLabel>People</FieldLabel>
          {people.map((p, idx) => (
            <div key={p.id || p.key} className="rounded-xl p-3 space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
              <div className="flex items-center gap-2">
                <Avatar id={p.id || String(p.key)} name={p.name} size={30} />
                <input
                  aria-label="Name"
                  className={`${inputBase} h-10 flex-1 min-w-0`}
                  value={p.name}
                  maxLength={40}
                  onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                />
                {p.id && p.id !== me && (
                  <button type="button" onClick={() => onPickMe(p.id)} className="text-xs font-semibold text-primary px-2 whitespace-nowrap">This is me</button>
                )}
                {p.id === me && <span className="text-xs font-semibold text-muted-foreground px-2">You</span>}
                <button
                  type="button"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => setPeople(people.filter((_, i) => i !== idx))}
                  className="press w-10 h-10 rounded-lg text-muted-foreground hover:text-red-400 flex items-center justify-center"
                >
                  <UserMinus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex gap-2">
                <select
                  aria-label={`${p.name}'s payment app`}
                  className={`${inputBase} h-10 w-32 shrink-0`}
                  value={p.method}
                  onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, method: e.target.value } : x)))}
                >
                  <option value="">No pay app</option>
                  <option value="venmo">Venmo</option>
                  <option value="cashapp">Cash App</option>
                  <option value="zelle">Zelle</option>
                </select>
                {p.method && (
                  <input
                    aria-label={HANDLE_PROMPT[p.method]?.label}
                    className={`${inputBase} h-10 flex-1 min-w-0`}
                    value={p.handle}
                    placeholder={HANDLE_PROMPT[p.method]?.placeholder}
                    onChange={(e) => setPeople(people.map((x, i) => (i === idx ? { ...x, handle: e.target.value } : x)))}
                  />
                )}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              aria-label="Add a person"
              className={`${inputBase} flex-1 min-w-0`}
              value={newName}
              maxLength={40}
              placeholder="Add a person — just a name"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            />
            <button type="button" onClick={add} aria-label="Add person" className="press w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center"><Plus className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <p className="text-xs text-muted-foreground">Nobody here is emailed or asked to sign up. Share the view link with anyone who wants to see what they owe.</p>
          {left.length > 0 && (
            <p className="text-xs text-muted-foreground">Left the group but still in past expenses: {left.map((m) => m.name).join(", ")}.</p>
          )}
        </div>
        {error && <p className="text-sm font-medium" style={{ color: "#e5484d" }} role="alert">{error}</p>}

        <div className="pt-2 border-t border-border space-y-2">
          <button type="button" onClick={onForget} className="press w-full h-11 rounded-xl border border-border text-sm font-semibold text-muted-foreground hover:text-foreground">
            Remove from this phone only
          </button>
          <button type="button" onClick={onDeleteGroup} className="press w-full h-11 rounded-xl border border-red-500/30 text-sm font-semibold text-red-400 hover:bg-red-500/10 flex items-center justify-center gap-2">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete the group for everyone
          </button>
        </div>
      </div>
    </Sheet>
  );
}
