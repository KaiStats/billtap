/**
 * Your groups, and making a new one.
 *
 * A group is for money that keeps happening between the same people: a
 * household, a couple, a trip. Making one takes a name and the names of the
 * people in it — nobody else signs up, gets an email or installs anything.
 *
 * The list is the groups this phone has opened (src/lib/groupStore.js), plus,
 * for a signed-in person, the groups they created or saved on any device.
 * Above it, the settlement center: what you owe and are owed, everywhere.
 */
import Illustration from "@/components/Illustration";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Heart, Home as HomeIcon, Plane, Plus, Repeat, ScanLine, Shuffle, Users, Wallet, X } from "lucide-react";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import { getMe, listGroups, rememberGroup } from "@/lib/groupStore";
import { CURRENCIES } from "../../shared/group-ledger.js";
import SettlementCenter from "@/components/groups/SettlementCenter";
import { CARD_STYLE, Chip, FieldLabel, Sheet, inputBase, inputClass } from "@/components/groups/ui";
import Seo from "@/components/Seo";

const KINDS = [
  { id: "home", label: "Home", icon: HomeIcon, hint: "Roommates: rent, utilities, groceries" },
  { id: "trip", label: "Trip", icon: Plane, hint: "A trip: the rental, gas, dinners" },
  { id: "couple", label: "Couple", icon: Heart, hint: "Two people, shared costs" },
  { id: "other", label: "Other", icon: Users, hint: "Anything else" },
];
const KIND_ICON = Object.fromEntries(KINDS.map((k) => [k.id, k.icon]));

const PERKS = [
  { icon: Users, text: "Add anyone by name. Nobody has to sign up" },
  { icon: Wallet, text: "Unlimited expenses, no daily cap, no waiting" },
  { icon: Shuffle, text: "Split equally, by amount, %, shares or item" },
  { icon: ScanLine, text: "Scan receipts, including photos you already took" },
  { icon: Repeat, text: "Rent and bills that add themselves each month" },
];

export default function Groups() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [local, setLocal] = useState(() => listGroups());
  const [remote, setRemote] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    invoke("listMyGroups", {}).then((r) => {
      const list = r?.data?.groups || [];
      // Who you are in each group travels with the account, so a new phone
      // can show your balances without asking again.
      for (const g of list) if (g.me && !getMe(g.id)) rememberGroup({ id: g.id, me: g.me });
      setRemote(list);
    }).catch(() => {});
  }, [isAuthenticated]);

  const groups = useMemo(() => {
    const byId = new Map(local.map((g) => [g.id, g]));
    for (const g of remote) {
      if (!byId.has(g.id)) byId.set(g.id, { id: g.id, name: g.name, kind: g.kind, members: (g.members || []).filter((m) => !m.left).length });
    }
    return [...byId.values()];
  }, [local, remote]);

  return (
    <div className="max-w-2xl mx-auto px-5 pb-32 pt-5 space-y-5">
      <Seo title="Groups · BillTap" description="Split rent, bills and trips with roommates, partners and family. Free, unlimited, no sign-up for anyone in the group." path="/groups" noindex />
      <div className="flex items-center justify-between pt-1">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">Groups</h1>
          <p className="text-muted-foreground text-sm mt-0.5">Roommates, couples and trips</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="press flex items-center gap-2 px-4 h-11 bg-primary text-primary-foreground font-semibold rounded-xl text-sm shadow-glow">
          <Plus className="w-4 h-4" aria-hidden="true" /> New group
        </button>
      </div>

      {groups.length > 0 && <SettlementCenter groups={groups} />}

      {groups.length === 0 ? (
        <div className="rounded-2xl p-6 space-y-5" style={CARD_STYLE}>
          <Illustration name="home-expenses" className="w-52 mx-auto" />
          <div>
            <h2 className="text-xl font-bold text-foreground">Keep shared money simple</h2>
            <p className="text-sm text-muted-foreground mt-1">One running tab for the people you share costs with. Everything below is free.</p>
          </div>
          <ul className="space-y-3">
            {PERKS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-foreground/90">
                <span className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-primary" aria-hidden="true" /></span>
                {text}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setOpen(true)} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow">Start a group</button>
        </div>
      ) : (
        <div className="space-y-2">
          {groups.map((g) => {
            const Icon = KIND_ICON[g.kind] || Users;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => navigate(`/g/${g.id}`)}
                className="press w-full text-left rounded-2xl p-4 flex items-center gap-4 hover:bg-foreground/5"
                style={CARD_STYLE}
              >
                <div className={`kind-tile kind-${g.kind || "other"} w-11 h-11 bg-primary/10 rounded-xl flex items-center justify-center shrink-0`}><Icon className="kind-icon w-5 h-5 text-primary" aria-hidden="true" /></div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-foreground truncate">{g.name || "Group"}</p>
                  <p className="text-xs text-muted-foreground">
                    {g.members ? `${g.members} ${g.members === 1 ? "person" : "people"}` : "Shared group"}
                    {g.edit_key ? "" : " · view only on this phone"}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      <CreateGroupSheet
        open={open}
        onClose={() => setOpen(false)}
        onCreated={(group, editKey, me) => {
          rememberGroup({ id: group.id, name: group.name, kind: group.kind, edit_key: editKey, me, members: group.members.length });
          setLocal(listGroups());
          navigate(`/g/${group.id}`);
        }}
      />
    </div>
  );
}

function CreateGroupSheet({ open, onClose, onCreated }) {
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
    if (!name.trim()) return setError("Give the group a name.");
    if (!myName.trim()) return setError("Add your own name, so the group knows which one is you.");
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
      title="New group"
      footer={
        <button type="button" onClick={create} disabled={busy} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow disabled:opacity-60">
          {busy ? "Creating…" : "Create group"}
        </button>
      }
    >
      <div className="space-y-5">
        <div>
          <FieldLabel htmlFor="new-group-name">Name</FieldLabel>
          <input id="new-group-name" className={inputClass} value={name} maxLength={60} placeholder="Apartment 4B, Tahoe 2026…" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <FieldLabel>Type</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {KINDS.map((k) => <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}
          </div>
          <p className="text-xs text-muted-foreground mt-2">{KINDS.find((k) => k.id === kind)?.hint}</p>
        </div>
        <div>
          <FieldLabel htmlFor="new-group-currency">Currency for balances</FieldLabel>
          <select id="new-group-currency" className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {kind === "trip" && <p className="text-xs text-muted-foreground mt-2">Travelling abroad? Keep balances in your home currency and add each expense in whatever currency you paid. BillTap converts it.</p>}
        </div>
        <div>
          <FieldLabel htmlFor="new-group-me">Your name</FieldLabel>
          <input id="new-group-me" className={inputClass} value={myName} maxLength={40} placeholder="You" onChange={(e) => setMyName(e.target.value)} />
        </div>
        <div>
          <FieldLabel htmlFor="new-group-others">Who else</FieldLabel>
          <div className="flex flex-wrap gap-2 mb-2">
            {others.map((o, i) => (
              <span key={`${o}-${i}`} className="inline-flex items-center gap-1 pl-3 pr-1 h-8 rounded-full bg-primary/10 text-sm text-foreground">
                {o}
                <button type="button" aria-label={`Remove ${o}`} onClick={() => setOthers(others.filter((_, j) => j !== i))} className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-foreground/10"><X className="w-3.5 h-3.5" aria-hidden="true" /></button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              id="new-group-others"
              className={`${inputBase} flex-1 min-w-0`}
              value={draft}
              placeholder="Names, separated by commas"
              onChange={(e) => { if (/[,\n]/.test(e.target.value)) addDraft(e.target.value); else setDraft(e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDraft(); } }}
            />
            <button type="button" onClick={() => addDraft()} aria-label="Add" className="press w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center"><Plus className="w-5 h-5" aria-hidden="true" /></button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Just names. Nobody is emailed or asked to sign up — share the link with whoever wants to see it.</p>
        </div>
        {error && <p className="text-sm font-medium" style={{ color: "var(--error-text)" }} role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}
