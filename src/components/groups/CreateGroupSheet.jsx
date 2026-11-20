/**
 * Making a new group: a name, a type, a currency and the names of the people
 * in it. Nobody else signs up, gets an email or installs anything.
 *
 * Moved out of the old Groups page when groups and splits became one app; the
 * sheet is opened from Home and from the Add button.
 */
import { useEffect, useState } from "react";
import { Heart, Home as HomeIcon, Plane, Plus, Users, X } from "lucide-react";
import { invoke } from "@/api/functions";
import { CURRENCIES } from "../../../shared/group-ledger.js";
import { Chip, FieldLabel, Sheet, inputBase, inputClass } from "./ui";
import { t } from "../../../shared/i18n.js";

export const KINDS = [
  { id: "home", label: t("Home"), icon: HomeIcon, hint: t("Roommates: rent, utilities, groceries") },
  { id: "trip", label: t("Trip"), icon: Plane, hint: t("A trip: the rental, gas, dinners") },
  { id: "couple", label: t("Couple"), icon: Heart, hint: t("Two people, shared costs") },
  { id: "other", label: t("Other"), icon: Users, hint: t("Anything else") },
];
export const KIND_ICON = Object.fromEntries(KINDS.map((k) => [k.id, k.icon]));

export default function CreateGroupSheet({ open, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("home");
  const [currency, setCurrency] = useState("USD");
  const [myName, setMyName] = useState("");
  const [others, setOthers] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(""); setKind("home"); setCurrency("USD"); setOthers([]); setDraft(""); setError("");
    try { setMyName(localStorage.getItem("billtap-group-my-name") || ""); } catch { /* none saved */ }
  }, [open]);

  /** Commas or Enter add a name, so "Ana, Ben, Cy" pastes in as three people. */
  const addDraft = (value = draft) => {
    const names = value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    if (names.length) setOthers((o) => [...o, ...names].slice(0, 49));
    setDraft("");
  };

  const create = async () => {
    setError("");
    const pending = draft.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const people = [myName.trim(), ...others, ...pending].filter(Boolean);
    if (!name.trim()) return setError(t("Give the group a name."));
    if (!myName.trim()) return setError(t("Add your own name, so the group knows which one is you."));
    setBusy(true);
    try {
      try { localStorage.setItem("billtap-group-my-name", myName.trim()); } catch { /* fine */ }
      const res = await invoke("createGroup", { name, kind, currency, members: people });
      onCreated(res.data.group, res.data.edit_key, res.data.me);
    } catch (err) {
      setError(err?.message || "Couldn't create the group. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("New group")}
      footer={
        <button type="button" onClick={create} disabled={busy} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {busy ? t("Creating…") : t("Create group")}
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <FieldLabel htmlFor="new-group-name">{t("Name")}</FieldLabel>
          <input id="new-group-name" className={inputClass} value={name} maxLength={60} placeholder={t("Apartment 4B, Tahoe 2026…")} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <FieldLabel>{t("Type")}</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {KINDS.map((k) => <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}
          </div>
          <p className="text-xs text-muted-foreground mt-2">{KINDS.find((k) => k.id === kind)?.hint}</p>
        </div>
        <div>
          <FieldLabel htmlFor="new-group-currency">{t("Currency for balances")}</FieldLabel>
          <select id="new-group-currency" className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {kind === "trip" && <p className="text-xs text-muted-foreground mt-2">{t("Travelling abroad? Keep balances in your home currency and add each expense in whatever currency you paid. BillTap converts it.")}</p>}
        </div>
        <div>
          <FieldLabel htmlFor="new-group-me">{t("Your name")}</FieldLabel>
          <input id="new-group-me" className={inputClass} value={myName} maxLength={40} placeholder={t("You")} onChange={(e) => setMyName(e.target.value)} />
        </div>
        <div>
          <FieldLabel htmlFor="new-group-others">{t("Who else")}</FieldLabel>
          <div className="flex flex-wrap gap-2 mb-2">
            {others.map((o, i) => (
              <span key={`${o}-${i}`} className="inline-flex items-center gap-1 pl-3 pr-1 h-8 rounded-full bg-primary/10 text-sm text-foreground">
                {o}
                <button type="button" aria-label={t("Remove {o}", { o })} onClick={() => setOthers(others.filter((_, j) => j !== i))} className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-foreground/10"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              id="new-group-others"
              className={`${inputBase} flex-1 min-w-0`}
              value={draft}
              placeholder={t("Names, separated by commas")}
              onChange={(e) => { if (/[,\n]/.test(e.target.value)) addDraft(e.target.value); else setDraft(e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDraft(); } }}
            />
            <button type="button" onClick={() => addDraft()} aria-label={t("Add")} className="press w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center"><Plus className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">{t("Just names. Nobody is emailed or asked to sign up — share the link with whoever wants to see it.")}</p>
        </div>
        {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}
      </div>
    </Sheet>
  );
}
