/**
 * One group: who owes whom, every expense, and where the money went.
 *
 * Reached at /g/<id>. Anyone with that link can see it; this device can change
 * it when it holds the edit key (from creating the group, or from an edit
 * link's #k= fragment) or when its signed-in user created it. See
 * worker/routes/fn/groups.js for the rules and shared/group-ledger.js for the
 * math, which this screen and the Worker share.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  ArrowLeft, Bell, Car, Download, Eye, Home as HomeIcon, Link2, Lock, Plane, Plus, Receipt,
  Repeat, Settings, Share2, ShoppingCart, Sparkles, Ticket, Utensils, Wallet, Zap,
} from "lucide-react";
import {
  balances, categoryLabel, formatCents, nextDate, reminderText, simplifyDebts, spendingSummary,
} from "../../shared/group-ledger.js";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import {
  editLink, forgetGroup, getEditKey, getMe, keyFromHash, rememberGroup, setMe as storeMe, viewLink,
} from "@/lib/groupStore";
import ExpenseSheet from "@/components/groups/ExpenseSheet";
import SettleSheet from "@/components/groups/SettleSheet";
import PeopleSheet from "@/components/groups/PeopleSheet";
import { Avatar, CARD_STYLE, Sheet, shareOrCopy } from "@/components/groups/ui";
import Seo from "@/components/Seo";

const CATEGORY_ICON = {
  rent: HomeIcon, utilities: Zap, groceries: ShoppingCart, dining: Utensils, travel: Plane,
  transport: Car, entertainment: Ticket, household: HomeIcon, other: Receipt,
};

const METHOD_LABEL = { venmo: "Venmo", cashapp: "Cash App", zelle: "Zelle", cash: "Cash", other: "Payment" };

const monthLabel = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
};
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/** Spreadsheet export: one row per entry, amounts in dollars, every person's share. */
function toCsv(group, entries) {
  const people = group.members;
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Date", "Type", "Description", "Category", "Amount", "Paid by", ...people.map((m) => `${m.name} share`)];
  const rows = [...entries].reverse().map((e) => [
    e.occurred_on,
    e.type,
    e.description,
    e.type === "expense" ? categoryLabel(e.category) : "Payment",
    (e.amount_cents / 100).toFixed(2),
    Object.keys(e.paid || {}).map((id) => people.find((m) => m.id === id)?.name).join(" + "),
    ...people.map((m) => (e.owed?.[m.id] ? (e.owed[m.id] / 100).toFixed(2) : "")),
  ]);
  return [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

export default function Group() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  const [group, setGroup] = useState(null);
  const [entries, setEntries] = useState([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [me, setMeState] = useState(() => getMe(id));
  const [tab, setTab] = useState("balances");
  const [sheet, setSheet] = useState(null); // 'expense' | 'settle' | 'people' | 'share'
  const [editing, setEditing] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [undo, setUndo] = useState(null);
  const [notice, setNotice] = useState("");
  const [pro, setPro] = useState(false);
  const etag = useRef(null);

  // An edit link carries its key in the fragment. Keep it, then take it out of
  // the address bar so a screenshot or a re-share of this page does not leak it.
  useEffect(() => {
    const key = keyFromHash(window.location.hash);
    if (key) {
      rememberGroup({ id, edit_key: key });
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [id]);

  const load = useCallback(async ({ quiet = false } = {}) => {
    try {
      const res = await invoke("getGroup", { group_id: id, edit_key: getEditKey(id) || undefined }, { ifNoneMatch: quiet ? etag.current : null });
      if (res.notModified) return;
      etag.current = res.etag;
      const { group: g, entries: list, can_edit } = res.data;
      setGroup(g);
      setEntries(list || []);
      setCanEdit(Boolean(can_edit));
      setLoadError("");
      rememberGroup({ id, name: g.name, kind: g.kind, members: g.members.filter((m) => !m.left).length });
    } catch (error) {
      if (!quiet) setLoadError(error?.status === 404 ? "This group doesn't exist, or it was deleted." : (error?.message || "Couldn't load this group."));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Fresh when you come back to it, and every half minute while it is open.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") load({ quiet: true }); };
    document.addEventListener("visibilitychange", onFocus);
    const t = setInterval(onFocus, 30000);
    return () => { document.removeEventListener("visibilitychange", onFocus); clearInterval(t); };
  }, [load]);

  useEffect(() => {
    if (!isAuthenticated) return;
    invoke("getMyPlan", {}).then((r) => setPro(Boolean(r?.data?.pro))).catch(() => {});
  }, [isAuthenticated]);

  const members = useMemo(() => group?.members || [], [group]);
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  const nameOf = useCallback((mid) => members.find((m) => m.id === mid)?.name || "Someone", [members]);
  const bal = useMemo(() => balances(ids, entries), [ids, entries]);
  const plan = useMemo(() => simplifyDebts(bal, ids), [bal, ids]);
  const meValid = me && ids.includes(me) ? me : null;

  const pickMe = (mid) => { storeMe(id, mid); setMeState(mid); };

  const write = async (name, body) => {
    const res = await invoke(name, { group_id: id, edit_key: getEditKey(id) || undefined, ...body });
    await load();
    return res.data;
  };

  const flash = (text) => { setNotice(text); setTimeout(() => setNotice(""), 3500); };

  const saveExpense = async (input) => {
    if (editing) await write("updateGroupEntry", { entry_id: editing.id, entry: input });
    else await write("addGroupEntry", { entry: input });
    flash(editing ? "Saved" : "Added");
  };

  const deleteEntry = async (entry) => {
    setSheet(null);
    await write("deleteGroupEntry", { entry_id: entry.id });
    setUndo(entry);
    setTimeout(() => setUndo((u) => (u?.id === entry.id ? null : u)), 7000);
  };

  const share = async (kind) => {
    const url = kind === "edit" ? editLink(id, getEditKey(id)) : viewLink(id);
    const result = await shareOrCopy({
      title: group.name,
      text: kind === "edit" ? `Help keep the books for "${group.name}" on BillTap:` : `See what you owe in "${group.name}" on BillTap:`,
      url,
    });
    if (result === "copied") flash("Link copied");
  };

  const remind = async (s) => {
    const text = reminderText({ groupName: group.name, fromName: nameOf(s.from), toName: nameOf(s.to), cents: s.cents, link: viewLink(id) });
    const result = await shareOrCopy({ title: "Reminder", text });
    if (result === "copied") flash("Reminder copied — paste it in a text");
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(group, entries)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${group.name.replace(/[^\w -]/g, "").trim() || "group"}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (loadError) {
    return (
      <div className="max-w-xl mx-auto px-5 pt-16 text-center space-y-4">
        <h1 className="text-xl font-bold text-foreground">{loadError}</h1>
        <button type="button" onClick={() => navigate("/groups")} className="press px-5 h-11 rounded-xl bg-primary text-primary-foreground font-semibold">Your groups</button>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="max-w-xl mx-auto px-5 pt-8 space-y-4" aria-busy="true">
        <div className="h-8 w-48 rounded-lg bg-white/5 animate-pulse" />
        <div className="h-28 rounded-2xl bg-white/5 animate-pulse" />
        <div className="h-16 rounded-2xl bg-white/5 animate-pulse" />
        <div className="h-16 rounded-2xl bg-white/5 animate-pulse" />
      </div>
    );
  }

  const myBal = meValid ? bal[meValid] : null;
  const active = members.filter((m) => !m.left);

  return (
    <div className="max-w-2xl mx-auto px-5 pb-32 pt-4 space-y-5">
      <Seo title={`${group.name} · BillTap`} description="A shared expense group on BillTap." path={`/g/${id}`} noindex />

      {/* Header */}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => navigate("/groups")} aria-label="All groups" className="press w-10 h-10 rounded-xl flex items-center justify-center hover:bg-white/5">
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-black text-foreground tracking-tight truncate">{group.name}</h1>
          <p className="text-xs text-muted-foreground">
            {active.length} {active.length === 1 ? "person" : "people"}
            {!canEdit && <span className="inline-flex items-center gap-1 ml-2"><Eye className="w-3 h-3" aria-hidden="true" /> View only</span>}
          </p>
        </div>
        <button type="button" onClick={() => setSheet("share")} aria-label="Share this group" className="press w-10 h-10 rounded-xl flex items-center justify-center hover:bg-white/5">
          <Share2 className="w-5 h-5" aria-hidden="true" />
        </button>
        {canEdit && (
          <button type="button" onClick={() => setSheet("people")} aria-label="People and settings" className="press w-10 h-10 rounded-xl flex items-center justify-center hover:bg-white/5">
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Who are you? */}
      {!meValid ? (
        <div className="rounded-2xl p-4 space-y-3" style={CARD_STYLE}>
          <p className="font-semibold text-foreground">Which one are you?</p>
          <p className="text-xs text-muted-foreground -mt-2">So this phone can tell you what you owe. You can change it later.</p>
          <div className="flex flex-wrap gap-2">
            {active.map((m) => (
              <button key={m.id} type="button" onClick={() => pickMe(m.id)} className="press flex items-center gap-2 pl-1 pr-3 h-10 rounded-full border border-border hover:border-primary/50">
                <Avatar id={m.id} name={m.name} size={30} /> <span className="text-sm font-semibold">{m.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl p-5" style={{ background: "linear-gradient(135deg, rgba(0,200,150,0.12), rgba(0,200,150,0.02))", border: "1px solid rgba(0,200,150,0.25)" }}>
          <p className="text-sm text-muted-foreground">
            {nameOf(meValid)} · <button type="button" className="underline underline-offset-2" onClick={() => setMeState(null)}>not you?</button>
          </p>
          <p className="mt-1 text-2xl font-black tracking-tight">
            {myBal === 0 && <span className="text-foreground">You&apos;re all settled up</span>}
            {myBal > 0 && <span className="text-primary">You&apos;re owed <span className="mono">{formatCents(myBal)}</span></span>}
            {myBal < 0 && <span style={{ color: "#f0b429" }}>You owe <span className="mono">{formatCents(-myBal)}</span></span>}
          </p>
        </div>
      )}

      {/* Actions */}
      {canEdit && (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => { setEditing(null); setSheet("expense"); }} className="press h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow flex items-center justify-center gap-2">
            <Plus className="w-5 h-5" aria-hidden="true" /> Add expense
          </button>
          <button type="button" onClick={() => { setSuggestion(plan.find((p) => p.from === meValid) || plan[0] || null); setSheet("settle"); }} className="press h-12 rounded-xl border border-border font-bold text-foreground flex items-center justify-center gap-2 hover:bg-white/5">
            <Wallet className="w-5 h-5" aria-hidden="true" /> Settle up
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-xl" style={{ background: "rgba(255,255,255,0.04)" }} role="tablist">
        {[["balances", "Balances"], ["activity", "Activity"], ["insights", "Insights"]].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`press flex-1 h-9 rounded-lg text-sm font-semibold transition ${tab === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "balances" && (
        <BalancesTab
          plan={plan} bal={bal} members={members} me={meValid} nameOf={nameOf} canEdit={canEdit}
          onPay={(s) => { setSuggestion(s); setSheet("settle"); }}
          onRemind={remind}
          empty={!entries.length}
          onAdd={() => { setEditing(null); setSheet("expense"); }}
        />
      )}

      {tab === "activity" && (
        <ActivityTab
          entries={entries} group={group} me={meValid} nameOf={nameOf} canEdit={canEdit}
          onOpen={(e) => { if (canEdit && e.type === "expense") { setEditing(e); setSheet("expense"); } }}
          onDelete={deleteEntry}
          onStopRule={async (ruleId) => { await write("stopRecurring", { rule_id: ruleId }); flash("Stopped repeating"); }}
        />
      )}

      {tab === "insights" && (
        <InsightsTab group={group} entries={entries} members={members} pro={pro} onExport={exportCsv} onUpgrade={() => navigate("/split-bills#pricing")} />
      )}

      {/* Toasts */}
      {(undo || notice) && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-4 text-sm bg-surface-raised border border-border" role="status">
          {undo ? (
            <>
              <span>Deleted “{undo.description}”</span>
              <button type="button" className="font-bold text-primary" onClick={async () => { const e = undo; setUndo(null); await write("deleteGroupEntry", { entry_id: e.id, undo: true }); }}>Undo</button>
            </>
          ) : <span>{notice}</span>}
        </div>
      )}

      <ExpenseSheet
        open={sheet === "expense"}
        onClose={() => { setSheet(null); setEditing(null); }}
        onSave={saveExpense}
        members={members}
        me={meValid}
        entry={editing}
        onDelete={editing ? () => deleteEntry(editing) : undefined}
      />
      <SettleSheet
        open={sheet === "settle"}
        onClose={() => setSheet(null)}
        onSave={async (input) => { await write("addGroupEntry", { entry: input }); flash("Payment recorded"); }}
        members={members}
        suggestion={suggestion}
        groupName={group.name}
        canEdit={canEdit}
      />
      {canEdit && (
        <PeopleSheet
          open={sheet === "people"}
          onClose={() => setSheet(null)}
          group={group}
          me={meValid}
          onPickMe={pickMe}
          onSave={async (patch) => { await write("updateGroup", patch); flash("Saved"); }}
          onForget={() => { forgetGroup(id); navigate("/groups"); }}
          onDeleteGroup={async () => {
            if (!window.confirm(`Delete "${group.name}" and every expense in it, for everyone? This cannot be undone.`)) return;
            await invoke("deleteGroup", { group_id: id, edit_key: getEditKey(id) || undefined });
            forgetGroup(id);
            navigate("/groups");
          }}
        />
      )}
      <Sheet open={sheet === "share"} onClose={() => setSheet(null)} title="Share this group">
        <div className="space-y-4">
          <div className="rounded-xl p-4 space-y-2" style={CARD_STYLE}>
            <p className="font-semibold text-foreground flex items-center gap-2"><Eye className="w-4 h-4 text-primary" aria-hidden="true" /> View link</p>
            <p className="text-sm text-muted-foreground">Anyone with it sees balances and pay links. No sign-up, no app, and they can&apos;t change anything. Send it to the whole family.</p>
            <button type="button" onClick={() => share("view")} className="press w-full h-11 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2"><Link2 className="w-4 h-4" aria-hidden="true" /> Share view link</button>
          </div>
          {canEdit && getEditKey(id) && (
            <div className="rounded-xl p-4 space-y-2" style={CARD_STYLE}>
              <p className="font-semibold text-foreground flex items-center gap-2"><Settings className="w-4 h-4 text-primary" aria-hidden="true" /> Edit link</p>
              <p className="text-sm text-muted-foreground">For people who should add expenses too, like a roommate or partner. Anyone holding it can change the group, so share it only with them.</p>
              <button type="button" onClick={() => share("edit")} className="press w-full h-11 rounded-xl border border-border font-semibold flex items-center justify-center gap-2 hover:bg-white/5"><Link2 className="w-4 h-4" aria-hidden="true" /> Share edit link</button>
            </div>
          )}
          {!isAuthenticated && canEdit && (
            <p className="text-xs text-muted-foreground">This phone holds the edit key. Sign in before you make your next group and you can open it from any device.</p>
          )}
        </div>
      </Sheet>
    </div>
  );
}

function BalancesTab({ plan, bal, members, me, nameOf, canEdit, onPay, onRemind, empty, onAdd }) {
  if (empty) {
    return (
      <div className="text-center py-12 rounded-2xl space-y-3" style={CARD_STYLE}>
        <Sparkles className="w-8 h-8 text-primary mx-auto" aria-hidden="true" />
        <p className="font-bold text-foreground">Nothing here yet</p>
        <p className="text-sm text-muted-foreground max-w-xs mx-auto">Add the first expense. No daily limits and no waiting between entries.</p>
        {canEdit && <button type="button" onClick={onAdd} className="press px-5 h-11 rounded-xl bg-primary text-primary-foreground font-semibold">Add an expense</button>}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">To settle everyone up</h2>
        {plan.length === 0 && <p className="text-sm text-muted-foreground rounded-xl p-4" style={CARD_STYLE}>Everyone is square. 🎉</p>}
        {plan.map((s) => {
          const mine = s.from === me;
          const owedToMe = s.to === me;
          return (
            <div key={`${s.from}-${s.to}`} className="rounded-2xl p-4 flex items-center gap-3" style={CARD_STYLE}>
              <Avatar id={s.from} name={nameOf(s.from)} />
              <div className="flex-1 min-w-0 text-sm">
                <span className="font-semibold text-foreground">{mine ? "You" : nameOf(s.from)}</span>
                <span className="text-muted-foreground"> {mine ? "owe" : "owes"} </span>
                <span className="font-semibold text-foreground">{owedToMe ? "you" : nameOf(s.to)}</span>
                <div className="mono tabular-nums text-lg font-semibold" style={{ color: mine ? "#f0b429" : owedToMe ? "#00c896" : undefined }}>{formatCents(s.cents)}</div>
              </div>
              {owedToMe ? (
                <button type="button" onClick={() => onRemind(s)} className="press h-9 px-3 rounded-lg border border-border text-sm font-semibold flex items-center gap-1.5 hover:bg-white/5"><Bell className="w-4 h-4" aria-hidden="true" /> Remind</button>
              ) : null}
              {(mine || canEdit) && (
                <button type="button" onClick={() => onPay(s)} className="press h-9 px-3 rounded-lg bg-primary/15 text-primary text-sm font-semibold">{mine ? "Pay" : "Record"}</button>
              )}
            </div>
          );
        })}
        {plan.length > 1 && <p className="text-xs text-muted-foreground">Debts are simplified to the fewest payments. Free, always.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Everyone</h2>
        <div className="rounded-2xl divide-y divide-white/5" style={CARD_STYLE}>
          {members.filter((m) => !m.left || bal[m.id]).map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar id={m.id} name={m.name} />
              <span className="flex-1 text-foreground">{m.name}{m.id === me && <span className="text-muted-foreground"> (you)</span>}{m.left && <span className="text-muted-foreground"> · left</span>}</span>
              <span className="mono tabular-nums text-sm" style={{ color: bal[m.id] > 0 ? "#00c896" : bal[m.id] < 0 ? "#f0b429" : undefined }}>
                {bal[m.id] > 0 ? `gets back ${formatCents(bal[m.id])}` : bal[m.id] < 0 ? `owes ${formatCents(-bal[m.id])}` : "settled"}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function ActivityTab({ entries, group, me, nameOf, canEdit, onOpen, onDelete, onStopRule }) {
  const byMonth = useMemo(() => {
    const out = new Map();
    for (const e of entries) {
      const k = String(e.occurred_on).slice(0, 7);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(e);
    }
    return [...out.entries()];
  }, [entries]);
  const today = new Date().toISOString().slice(0, 10);
  const rules = group.recurring || [];

  return (
    <div className="space-y-5">
      {rules.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Repeating</h2>
          {rules.map((r) => (
            <div key={r.id} className="rounded-2xl p-4 flex items-center gap-3" style={CARD_STYLE}>
              <Repeat className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-foreground truncate">{r.template?.description}</p>
                <p className="text-xs text-muted-foreground">{formatCents(r.template?.amount_cents)} · next {nextDate(r, today) ? dayLabel(nextDate(r, today)) : "—"}</p>
              </div>
              {canEdit && <button type="button" onClick={() => onStopRule(r.id)} className="press h-9 px-3 rounded-lg border border-border text-sm font-semibold hover:bg-white/5">Stop</button>}
            </div>
          ))}
        </section>
      )}
      {!entries.length && <p className="text-sm text-muted-foreground text-center py-10">No expenses yet.</p>}
      {byMonth.map(([month, list]) => (
        <section key={month} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{monthLabel(month)}</h2>
          <div className="rounded-2xl divide-y divide-white/5" style={CARD_STYLE}>
            {list.map((e) => {
              const Icon = e.type === "payment" ? Wallet : (CATEGORY_ICON[e.category] || Receipt);
              const payers = Object.keys(e.paid || {});
              const myShare = me ? (e.owed?.[me] || 0) : 0;
              const myPaid = me ? (e.paid?.[me] || 0) : 0;
              const net = myPaid - myShare;
              return (
                <div key={e.id} className="flex items-center gap-3 px-4 py-3">
                  <button type="button" onClick={() => onOpen(e)} className="flex items-center gap-3 flex-1 min-w-0 text-left" aria-label={`${e.description}, ${formatCents(e.amount_cents)}`}>
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-primary" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-foreground truncate flex items-center gap-1.5">
                        {e.description}
                        {e.recurring_id && <Repeat className="w-3 h-3 text-muted-foreground shrink-0" aria-label="repeating" />}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {dayLabel(e.occurred_on)} · {e.type === "payment"
                          ? (METHOD_LABEL[e.method] || "Payment")
                          : `${payers.map(nameOf).join(" + ")} paid ${formatCents(e.amount_cents)}`}
                      </p>
                    </div>
                  </button>
                  <div className="text-right shrink-0">
                    {e.type === "expense" && me ? (
                      net === 0 && !myShare ? <span className="text-xs text-muted-foreground">not involved</span> : (
                        <>
                          <p className="text-[11px] text-muted-foreground">{net >= 0 ? "you lent" : "you owe"}</p>
                          <p className="mono tabular-nums text-sm font-semibold" style={{ color: net >= 0 ? "#00c896" : "#f0b429" }}>{formatCents(Math.abs(net))}</p>
                        </>
                      )
                    ) : (
                      <p className="mono tabular-nums text-sm font-semibold text-foreground">{formatCents(e.amount_cents)}</p>
                    )}
                    {canEdit && e.type === "payment" && (
                      <button type="button" onClick={() => onDelete(e)} className="text-[11px] text-muted-foreground underline">remove</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * Where the money went.
 *
 * Free: this month and last month by category, and each person's share. Pro
 * ($3.99/mo) adds every month's trend and a spreadsheet export. The balances,
 * every split mode, repeating expenses and settle-up are free regardless —
 * charging for the core of the product is the thing people leave the
 * incumbent over.
 */
function InsightsTab({ group, entries, members, pro, onExport, onUpgrade }) {
  const ids = members.map((m) => m.id);
  const now = new Date();
  const ym = (d) => d.toISOString().slice(0, 7);
  const thisMonth = ym(now);
  const lastMonth = ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  const [range, setRange] = useState("this");
  const period = range === "this" ? { from: `${thisMonth}-01` } : range === "last" ? { from: `${lastMonth}-01`, to: `${lastMonth}-31` } : {};
  const s = spendingSummary(ids, entries, period);
  const all = spendingSummary(ids, entries);
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.cents));
  const maxMonth = Math.max(1, ...all.byMonth.map((m) => m.cents));

  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        {[["this", "This month"], ["last", "Last month"], ["all", "All time"]].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)} className={`press px-3 h-9 rounded-full text-sm font-semibold border ${range === k ? "bg-primary text-primary-foreground border-transparent" : "text-muted-foreground border-border"}`}>
            {label}{k === "all" && !pro && <Lock className="inline w-3 h-3 ml-1 -mt-0.5" aria-label="Pro" />}
          </button>
        ))}
      </div>

      {range === "all" && !pro ? (
        <ProCard onUpgrade={onUpgrade} />
      ) : (
        <>
          <div className="rounded-2xl p-5" style={CARD_STYLE}>
            <p className="text-sm text-muted-foreground">Spent{range === "this" ? " this month" : range === "last" ? " last month" : ""}</p>
            <p className="mono text-3xl font-semibold tabular-nums text-foreground">{formatCents(s.spent)}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.count} expense{s.count === 1 ? "" : "s"} · repayments not counted</p>
          </div>

          {s.byCategory.length > 0 && (
            <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE}>
              <h2 className="text-sm font-semibold text-foreground">By category</h2>
              {s.byCategory.map((c) => (
                <div key={c.id}>
                  <div className="flex justify-between text-sm mb-1"><span className="text-muted-foreground">{c.label}</span><span className="mono tabular-nums">{formatCents(c.cents)}</span></div>
                  <div className="h-2 rounded-full bg-white/5"><div className="h-2 rounded-full bg-primary" style={{ width: `${(c.cents / maxCat) * 100}%` }} /></div>
                </div>
              ))}
            </section>
          )}

          <section className="rounded-2xl p-5 space-y-2" style={CARD_STYLE}>
            <h2 className="text-sm font-semibold text-foreground">Each person</h2>
            {members.filter((m) => s.byMember[m.id]?.share || s.byMember[m.id]?.paid).map((m) => (
              <div key={m.id} className="flex items-center gap-3 text-sm">
                <Avatar id={m.id} name={m.name} size={26} />
                <span className="flex-1">{m.name}</span>
                <span className="text-muted-foreground">share <span className="mono text-foreground">{formatCents(s.byMember[m.id].share)}</span></span>
                <span className="text-muted-foreground">paid <span className="mono text-foreground">{formatCents(s.byMember[m.id].paid)}</span></span>
              </div>
            ))}
            {!s.count && <p className="text-sm text-muted-foreground">Nothing spent in this period.</p>}
          </section>
        </>
      )}

      <section className="rounded-2xl p-5 space-y-3" style={CARD_STYLE}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">Month by month</h2>
          {!pro && <span className="text-[11px] font-bold text-primary flex items-center gap-1"><Lock className="w-3 h-3" aria-hidden="true" /> PRO</span>}
        </div>
        {pro ? (
          <div className="flex items-end gap-1.5 h-32" aria-label="Spending by month">
            {all.byMonth.slice(-12).map((m) => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-1" title={`${monthLabel(m.month)}: ${formatCents(m.cents)}`}>
                <div className="w-full rounded-t-md bg-primary" style={{ height: `${Math.max(4, (m.cents / maxMonth) * 100)}%` }} />
                <span className="text-[10px] text-muted-foreground">{m.month.slice(5)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">See every month side by side and spot the one that ran over. Part of BillTap Pro.</p>
        )}
        <button
          type="button"
          onClick={pro ? onExport : onUpgrade}
          disabled={!entries.length && pro}
          className="press w-full h-11 rounded-xl border border-border text-sm font-semibold flex items-center justify-center gap-2 hover:bg-white/5 disabled:opacity-50"
        >
          {pro ? <><Download className="w-4 h-4" aria-hidden="true" /> Export to spreadsheet (CSV)</> : <><Lock className="w-4 h-4" aria-hidden="true" /> Unlock trends & export with Pro</>}
        </button>
      </section>
      <p className="text-xs text-muted-foreground text-center">{group.name} · balances, splits and settle-up are free forever</p>
    </div>
  );
}

function ProCard({ onUpgrade }) {
  return (
    <div className="rounded-2xl p-5 space-y-3" style={{ background: "linear-gradient(135deg, rgba(0,200,150,0.14), rgba(0,200,150,0.02))", border: "1px solid rgba(0,200,150,0.3)" }}>
      <p className="font-bold text-foreground flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" aria-hidden="true" /> All-time insights are part of Pro</p>
      <p className="text-sm text-muted-foreground">Every month&apos;s trend, all-time totals by category and person, and a spreadsheet export. $3.99/month, or less billed yearly.</p>
      <button type="button" onClick={onUpgrade} className="press w-full h-11 rounded-xl bg-primary text-primary-foreground font-semibold">See Pro</button>
    </div>
  );
}
