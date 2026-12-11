/**
 * People: everyone you share money with, across every group, and where you
 * stand with each one.
 *
 * Built from the same loaded groups and standings as Home
 * (src/lib/useGroupsOverview.js → shared/standing.js → shared/people.js), so
 * the totals here add up to Home's. A person is recognised by name across
 * groups; when two different people share a name, or one person is spelled
 * two ways, the choice to separate or merge is kept on this phone
 * (localStorage `billtap-people`) and changes nothing for anyone else.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Plus, Users } from "lucide-react";
import { invoke } from "@/api/functions";
import { rememberGroup } from "@/lib/groupStore";
import { useMyGroups } from "@/lib/useMyGroups";
import { useGroupsOverview } from "@/lib/useGroupsOverview";
import Seo from "@/components/Seo";
import { Avatar, FieldLabel, Sheet, inputClass } from "@/components/groups/ui";
import { formatCents } from "../../shared/group-ledger.js";
import { memberRef, pairGroupFor, peopleFrom } from "../../shared/people.js";
import { t } from "../../shared/i18n.js";

const STORE = "billtap-people";

function readOverrides() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "{}");
    return { separate: Array.isArray(v.separate) ? v.separate : [], merge: v.merge && typeof v.merge === "object" ? v.merge : {} };
  } catch {
    return { separate: [], merge: {} };
  }
}
function writeOverrides(o) {
  try { localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* private mode: lasts this visit */ }
}

/** "owes you $12.00 · you owe €5.00", or "settled up". */
export function netText(net) {
  const parts = Object.entries(net).map(([cur, c]) => (c > 0 ? t("owes you {amount}", { amount: formatCents(c, { currency: cur }) }) : t("you owe {amount}", { amount: formatCents(-c, { currency: cur }) })));
  return parts.length ? parts.join(" · ") : t("settled up");
}

/** Owed to you first, then what you owe, then square or mixed. */
function standOrder(p) {
  const vals = Object.values(p.net);
  const owes = vals.some((c) => c < 0);
  const owed = vals.some((c) => c > 0);
  return owed && !owes ? 0 : owes && !owed ? 1 : 2;
}

export default function People() {
  const navigate = useNavigate();
  const { groups, refresh } = useMyGroups();
  const overview = useGroupsOverview(groups);
  const [overrides, setOverrides] = useState(readOverrides);
  const [openKey, setOpenKey] = useState(null);
  const people = useMemo(() => peopleFrom(overview.loaded, overview.standings, overrides), [overview, overrides]);
  const person = people.find((p) => p.key === openKey) || null;
  const unknown = overview.loaded.filter((l) => !l.me).length;

  const save = (next) => { setOverrides(next); writeOverrides(next); };

  return (
    <div className="max-w-2xl mx-auto px-5 pt-8 pb-32 space-y-5">
      <Seo title={t("People · BillTap")} description="Everyone you share expenses with, and where you stand." path="/people" noindex />
      <header>
        <h1 className="font-display text-3xl font-bold text-ink tracking-tight">{t("Settle up")}</h1>
        <p className="text-ink-2 text-sm mt-1">{t("Everyone you share costs with, across all your groups.")}</p>
      </header>

      {overview.loading ? (
        <div className="h-24 rounded-2xl bg-secondary animate-pulse" aria-busy="true" />
      ) : people.length === 0 ? (
        <div className="rounded-2xl p-6 space-y-3 bg-card-fill border border-card-edge shadow-surface">
          <p className="font-semibold text-ink">{t("Nobody here yet")}</p>
          <p className="text-sm text-ink-2">{unknown ? t("People show up once you are in a group with them and have said which member you are.") : t("People show up once you are in a group with them.")}</p>
          <button type="button" onClick={() => navigate("/home?new=1")} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold shadow-surface">{t("Start a group")}</button>
        </div>
      ) : (
        // BillTap 2.0 (Figma "14 · Settle up"): one card of rows, who owes
        // you first, then whom you owe, then everyone square; where you
        // stand sits under the name in the money colour.
        <ul className="rounded-2xl divide-y divide-card-edge overflow-hidden bg-card-fill border border-card-edge shadow-surface" aria-label={t("People")}>
          {[...people].sort((a, b) => standOrder(a) - standOrder(b)).map((p) => {
            const owes = Object.values(p.net).some((c) => c < 0);
            const owed = Object.values(p.net).some((c) => c > 0);
            return (
              <li key={p.key}>
                <button type="button" onClick={() => setOpenKey(p.key)} className="press w-full text-left px-4 py-3 min-h-18 flex items-center gap-3 hover:bg-secondary">
                  <Avatar id={p.members[0]?.memberId || p.key} name={p.name} size={40} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-ink truncate">{p.name}</span>
                    <span className={`block tabular-nums text-sm font-semibold ${owes && !owed ? "text-owe" : owed && !owes ? "text-owed" : "text-ink-2"}`}>{netText(p.net)}</span>
                    <span className="block text-xs text-ink-2 truncate">{p.members.map((m) => m.groupName).join(", ")}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {unknown > 0 && people.length > 0 && <p className="text-xs text-ink-2">{unknown === 1 ? t("1 group isn't counted yet: open it and tap your name.") : t("{n} groups aren't counted yet: open each and tap your name.", { n: unknown })}</p>}

      <PersonSheet
        person={person}
        people={people}
        loaded={overview.loaded}
        onClose={() => setOpenKey(null)}
        overrides={overrides}
        onOverrides={save}
        onCreated={refresh}
      />
    </div>
  );
}

function PersonSheet({ person, people, loaded, onClose, overrides, onOverrides, onCreated }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!person) return <Sheet open={false} onClose={onClose} title="" />;

  const myName = (() => {
    try { const n = localStorage.getItem("billtap-group-my-name"); if (n) return n; } catch { /* none */ }
    for (const l of loaded) { const m = l.group.members.find((x) => x.id === l.me); if (m) return m.name; }
    return "Me";
  })();

  const addOneToOne = async () => {
    setError("");
    const existing = pairGroupFor(person, loaded);
    if (existing) { onClose(); navigate(`/g/${existing}?add=1`); return; }
    setBusy(true);
    try {
      const res = await invoke("createGroup", { name: `${myName} & ${person.name}`.slice(0, 60), kind: "other", members: [myName, person.name] });
      const g = res.data.group;
      rememberGroup({ id: g.id, name: g.name, kind: g.kind, edit_key: res.data.edit_key, me: res.data.me, members: g.members.length });
      onCreated?.();
      onClose();
      navigate(`/g/${g.id}?add=1`);
    } catch (err) {
      setError(err?.message || "Couldn't start that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const separate = (ref) => onOverrides({
    separate: [...new Set([...overrides.separate, ref])],
    merge: Object.fromEntries(Object.entries(overrides.merge).filter(([k]) => k !== ref)),
  });
  const mergeInto = (targetKey) => {
    const merge = { ...overrides.merge };
    for (const m of person.members) merge[memberRef(m.groupId, m.memberId)] = targetKey;
    onOverrides({ separate: overrides.separate.filter((r) => !person.members.some((m) => memberRef(m.groupId, m.memberId) === r)), merge });
    onClose();
  };
  const others = people.filter((p) => p.key !== person.key);

  return (
    <Sheet
      open={Boolean(person)}
      onClose={onClose}
      title={person.name}
      footer={
        <button type="button" onClick={addOneToOne} disabled={busy} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold shadow-surface flex items-center justify-center gap-2 disabled:opacity-60">
          <Plus className="w-4 h-4" aria-hidden="true" /> {busy ? t("Starting…") : t("Add an expense with {name}", { name: person.name })}
        </button>
      }
    >
      <div className="space-y-5">
        <p className="mono text-lg font-bold text-ink">{netText(person.net)}</p>

        {person.lines.length > 0 && (
          <section aria-label={t("By group")} className="rounded-2xl divide-y divide-card-edge bg-card-fill border border-card-edge shadow-surface">
            {person.lines.map((l) => (
              <button key={l.key} type="button" onClick={() => { onClose(); navigate(`/g/${l.group.id}`); }} className="press w-full text-left flex items-center gap-3 px-4 py-3 min-h-14 hover:bg-secondary">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-ink">{l.dir === "owe" ? t("You owe {name}", { name: l.name }) : t("{name} owes you", { name: l.name })}</span>
                  <span className="block text-xs text-ink-2">{l.group.name}</span>
                </span>
                <span className="mono tabular-nums text-sm font-semibold" style={{ color: l.dir === "owe" ? "var(--money-owe)" : "var(--money-owed)" }}>{formatCents(l.cents, { currency: l.currency })}</span>
                <span className={`shrink-0 px-3 h-9 inline-flex items-center rounded-xl text-sm font-semibold ${l.dir === "owe" ? "bg-ink-fill text-on-ink" : "bg-card-fill border border-card-edge text-ink"}`}>{l.dir === "owe" ? t("Pay") : t("Remind")}</span>
              </button>
            ))}
          </section>
        )}
        <p className="text-xs text-ink-2">{t("Each group settles up on its own, with whoever keeps its books, so balances are paid group by group.")}</p>

        <section aria-label={t("Groups together")} className="space-y-2">
          <FieldLabel>{person.members.length === 1 ? t("In 1 group with you") : t("In {n} groups with you", { n: person.members.length })}</FieldLabel>
          {person.members.map((m) => (
            <div key={memberRef(m.groupId, m.memberId)} className="flex items-center gap-3 rounded-xl px-3 py-2 bg-card-fill border border-card-edge shadow-surface">
              <Users className="w-4 h-4 text-ink-2" aria-hidden="true" />
              <span className="flex-1 text-sm text-ink truncate">{m.groupName}</span>
              {person.members.length > 1 && (
                <button type="button" onClick={() => separate(memberRef(m.groupId, m.memberId))} className="press min-h-11 text-xs font-semibold text-link">{t("Not the same person")}</button>
              )}
            </div>
          ))}
        </section>

        {others.length > 0 && (
          <section className="space-y-2">
            <FieldLabel htmlFor="person-merge">{t("Same person as someone else?")}</FieldLabel>
            <select id="person-merge" className={inputClass} defaultValue="" onChange={(e) => e.target.value && mergeInto(e.target.value)}>
              <option value="">{t("Choose who…")}</option>
              {others.map((o) => <option key={o.key} value={o.key}>{o.name} ({o.members.map((m) => m.groupName).join(", ")})</option>)}
            </select>
            <p className="text-xs text-ink-2">{t("Only changes how this phone groups people. Nobody else sees it.")}</p>
          </section>
        )}
        {error && <p className="text-sm" style={{ color: "var(--error-text)" }} role="alert">{t(error)}</p>}
      </div>
    </Sheet>
  );
}
