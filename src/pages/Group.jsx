/**
 * One group: who owes whom, every expense, where the money went, and answers
 * to questions about it.
 *
 * Reached at /g/<id>. Anyone with that link can see it and say they have paid;
 * this device can change it when it holds the edit key (from creating the
 * group, or from an edit link's #k= fragment) or when its signed-in user
 * created it. See worker/routes/fn/groups.js for the rules and
 * shared/group-ledger.js for the math, which this screen and the Worker share.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeft, Eye, Plus, Settings, Share2, Wallet } from "lucide-react";
import {
  balances, categoryLabel, formatCents, localDate, pendingPayments, reminderText, simplifyDebts,
} from "../../shared/group-ledger.js";
import { methodName } from "../../shared/payment-apps.js";
import { sanitizePolicy } from "../../shared/group-reminders.js";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import {
  clearHandoff, editLink, forgetGroup, getEditKey, getMe, keyFromHash, pendingHandoff, rememberGroup,
  setMe as storeMe, viewLink,
} from "@/lib/groupStore";
import ExpenseSheet from "@/components/groups/ExpenseSheet";
import EntrySheet, { blobToBase64 } from "@/components/groups/EntrySheet";
import NotifyCard from "@/components/groups/NotifyCard";
import { QUEUEABLE, enqueue, flush, isNetworkError, mintClientId, pending as pendingOutbox } from "@/lib/outbox";
import SettleSheet from "@/components/groups/SettleSheet";
import PeopleSheet from "@/components/groups/PeopleSheet";
import ShareSheet from "@/components/groups/ShareSheet";
import BalancesTab from "@/components/groups/BalancesTab";
import ActivityTab from "@/components/groups/ActivityTab";
import InsightsTab from "@/components/groups/InsightsTab";
import AskTab from "@/components/groups/AskTab";
import RemindersCard from "@/components/groups/RemindersCard";
import { Avatar, inputBase, shareOrCopy } from "@/components/groups/ui";
import Seo from "@/components/Seo";
import { t } from "../../shared/i18n.js";

/** One-tap starting points, so the usual bills take two fields instead of six. */
const QUICK_ADDS = {
  home: [
    { label: t("Rent"), preset: { description: t("Rent"), category: "rent", repeat: "month" } },
    { label: t("Utilities"), preset: { description: t("Utilities"), category: "utilities", repeat: "month" } },
    { label: t("Internet"), preset: { description: t("Internet"), category: "utilities", repeat: "month" } },
    { label: t("Groceries"), preset: { description: t("Groceries"), category: "groceries" } },
    { label: t("Subscription"), preset: { description: t("Streaming"), category: "subscriptions", repeat: "month" } },
  ],
  couple: [
    { label: t("Rent"), preset: { description: t("Rent"), category: "rent", repeat: "month" } },
    { label: t("Groceries"), preset: { description: t("Groceries"), category: "groceries" } },
    { label: t("Date night"), preset: { description: t("Dinner"), category: "dining" } },
    { label: t("Subscription"), preset: { description: t("Streaming"), category: "subscriptions", repeat: "month" } },
  ],
  trip: [
    { label: t("Lodging"), preset: { description: t("Lodging"), category: "travel" } },
    { label: t("Flights"), preset: { description: t("Flights"), category: "travel" } },
    { label: t("Gas"), preset: { description: t("Gas"), category: "transport" } },
    { label: t("Dinner"), preset: { description: t("Dinner"), category: "dining" } },
    { label: t("Activity"), preset: { description: t("Activity"), category: "entertainment" } },
  ],
};

/** Spreadsheet export: one row per entry, amounts in the group's currency, every person's share. */
function toCsv(group, entries) {
  const people = group.members;
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = [t("Date"), t("Type"), t("Status"), t("Description"), t("Category"), t("Amount ({currency})", { currency: group.currency || "USD" }), t("Original amount"), t("Paid by"), ...people.map((m) => t("{name} share", { name: m.name }))];
  const rows = [...entries].reverse().map((e) => [
    e.occurred_on,
    e.type,
    e.status || "confirmed",
    e.description,
    e.type === "expense" ? categoryLabel(e.category) : "Payment",
    (e.amount_cents / 100).toFixed(2),
    e.orig_currency ? `${(e.orig_amount_cents / 100).toFixed(2)} ${e.orig_currency} @ ${e.fx_rate}` : "",
    Object.keys(e.paid || {}).map((id) => people.find((m) => m.id === id)?.name).join(" + "),
    ...people.map((m) => (e.owed?.[m.id] ? (e.owed[m.id] / 100).toFixed(2) : "")),
  ]);
  return [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

/** The last copy of a group this phone saw, for reading and adding with no signal. */
const SNAP = (id) => `billtap-group-snap-${id}`;
function saveSnapshot(id, data) {
  try { localStorage.setItem(SNAP(id), JSON.stringify({ ...data, entries: (data.entries || []).slice(-1000), at: Date.now() })); } catch { /* full: no offline copy */ }
}
function readSnapshot(id) {
  try { const v = JSON.parse(localStorage.getItem(SNAP(id)) || "null"); return v?.group ? v : null; } catch { return null; }
}

export default function Group() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  const [group, setGroup] = useState(null);
  const [entries, setEntries] = useState([]);
  const [canEdit, setCanEdit] = useState(false);
  const [groupPro, setGroupPro] = useState(false);
  const [loadError, setLoadError] = useState("");
  // Shown from the last copy this phone saw, because there is no connection.
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState(() => pendingOutbox(id).length);
  const [me, setMeState] = useState(() => getMe(id));
  const [tab, setTab] = useState("balances");
  const [sheet, setSheet] = useState(null); // 'expense' | 'entry' | 'settle' | 'people' | 'share'
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [preset, setPreset] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [undo, setUndo] = useState(null);
  const [notice, setNotice] = useState("");
  const [pro, setPro] = useState(false);
  const [saved, setSaved] = useState(null); // 'creator' | 'saved' | null
  const [handoff, setHandoff] = useState(null);
  const [joinName, setJoinName] = useState("");
  const [reminders, setReminders] = useState(null); // { available, mine, email } from getMyReminders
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
      const { group: g, entries: list, can_edit, pro: gp } = res.data;
      setGroup(g);
      setEntries(list || []);
      setCanEdit(Boolean(can_edit));
      setGroupPro(Boolean(gp));
      setLoadError("");
      setOffline(false);
      saveSnapshot(id, { group: g, entries: list || [], can_edit });
      rememberGroup({ id, name: g.name, kind: g.kind, members: g.members.filter((m) => !m.left).length });
    } catch (error) {
      // No signal: show the last copy this phone saw, so an expense can still
      // be added (it waits in the outbox) and balances can still be read.
      const snap = isNetworkError(error) ? readSnapshot(id) : null;
      if (snap) {
        setGroup(snap.group);
        setEntries(snap.entries);
        setCanEdit(Boolean(snap.can_edit));
        setOffline(true);
        return;
      }
      if (!quiet) setLoadError(error?.status === 404 ? "This group doesn't exist, or it was deleted." : (error?.message || "Couldn't load this group."));
    }
  }, [id]);

  // Send what was added offline, now and whenever the phone reconnects.
  useEffect(() => {
    const send = async () => {
      if (!pendingOutbox(id).length && !pendingOutbox().length) return;
      const r = await flush((name, body) => invoke(name, body));
      setQueued(pendingOutbox(id).length);
      if (r.sent) { flash(r.sent === 1 ? t("1 change made offline was added") : t("{n} changes made offline were added", { n: r.sent })); load({ quiet: true }); }
      if (r.failed.length) flash(r.failed.length === 1 ? t("1 change made offline couldn't be added: {reason}", { reason: t(r.failed[0].message) }) : t("{n} changes made offline couldn't be added: {reason}", { n: r.failed.length, reason: t(r.failed[0].message) }));
    };
    send();
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
    // flash and load are stable enough for this; the listener is per group.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // /g/<id>?add=1 (from the Add button on Home) opens the expense form once the
  // group has loaded and this phone may edit it, then drops the flag so Back
  // does not reopen it.
  const wantsAdd = useRef(new URLSearchParams(window.location.search).get("add") === "1");
  useEffect(() => {
    if (!wantsAdd.current || !group) return;
    wantsAdd.current = false;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (canEdit) { setEditing(null); setPreset(null); setSheet("expense"); }
  }, [group, canEdit]);

  // Fresh when you come back to it, and every half minute while it is open.
  // Coming back is also when a payment-app hand-off gets its question.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      load({ quiet: true });
      setHandoff(pendingHandoff(id));
    };
    onFocus();
    document.addEventListener("visibilitychange", onFocus);
    const t = setInterval(onFocus, 30000);
    return () => { document.removeEventListener("visibilitychange", onFocus); clearInterval(t); };
  }, [load, id]);

  useEffect(() => {
    if (!isAuthenticated) return;
    invoke("getMyPlan", {}).then((r) => setPro(Boolean(r?.data?.pro))).catch(() => {});
    invoke("listMyGroups", {}).then((r) => {
      const row = (r?.data?.groups || []).find((g) => g.id === id);
      setSaved(row ? row.role : null);
      if (row?.me && !getMe(id)) { storeMe(id, row.me); setMeState(row.me); }
      // A creator's "me" travels with the account too, so a second phone
      // shows their balances without asking. A bookmark, never a grant.
      else if (row?.role === "creator" && !row.me && getMe(id)) invoke("saveGroup", { group_id: id, member_id: getMe(id) }).catch(() => {});
    }).catch(() => {});
  }, [isAuthenticated, id]);

  // Whether this deployment can send reminders, and this member's own state.
  // Asked again when the bookkeeper switches them on or off, or "me" changes.
  const policy = sanitizePolicy(group?.reminder_policy);
  const policyKey = policy ? `${policy.weekday}:${policy.min_cents}` : "off";
  const meForReminders = group?.members?.some((m) => m.id === me && !m.left) ? me : null;
  const loaded = Boolean(group);
  useEffect(() => {
    if (!loaded) return;
    let live = true;
    invoke("getMyReminders", { group_id: id, member_id: meForReminders || undefined })
      .then((r) => { if (live) setReminders(r.data); })
      .catch(() => { if (live) setReminders(null); });
    return () => { live = false; };
  }, [id, loaded, meForReminders, policyKey]);

  const members = useMemo(() => group?.members || [], [group]);
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  const nameOf = useCallback((mid) => members.find((m) => m.id === mid)?.name || "Someone", [members]);
  const bal = useMemo(() => balances(ids, entries), [ids, entries]);
  const plan = useMemo(() => simplifyDebts(bal, ids), [bal, ids]);
  const pending = useMemo(() => pendingPayments(entries), [entries]);
  const meValid = me && ids.includes(me) ? me : null;
  const currency = group?.currency || "USD";
  const money = useCallback((c) => formatCents(c, { currency }), [currency]);

  const pickMe = (mid) => {
    storeMe(id, mid);
    setMeState(mid);
    if (saved === "saved" || saved === "creator") invoke("saveGroup", { group_id: id, member_id: mid }).catch(() => {});
  };

  const write = async (name, body) => {
    // `actor` labels the change in the expense's history with the member this
    // phone says it is. It grants nothing; the Worker keeps it only if it is a
    // member of the group.
    const full = { group_id: id, edit_key: getEditKey(id) || undefined, actor: meValid || undefined, ...body };
    // New expenses and payments carry an id made here, so a send that has to
    // wait for a connection, or is sent twice, is stored once.
    if (QUEUEABLE.has(name)) full.client_id = mintClientId();
    try {
      const res = await invoke(name, full);
      await load();
      return res.data;
    } catch (error) {
      if (!QUEUEABLE.has(name) || !isNetworkError(error)) throw error;
      enqueue({ name, body: full });
      setQueued(pendingOutbox(id).length);
      return { queued: true };
    }
  };

  const flash = (text) => { setNotice(text); setTimeout(() => setNotice(""), 3500); };

  /**
   * Saves the expense, then attaches the receipt photo the form scanned, if it
   * should be kept. The expense is saved either way: a photo that fails to
   * upload is reported, never a reason to lose the expense.
   */
  const saveExpense = async (input, { receipt = null } = {}) => {
    const data = editing
      ? await write("updateGroupEntry", { entry_id: editing.id, entry: input })
      : await write("addGroupEntry", { entry: input });
    if (data?.queued) {
      flash(receipt ? t("No connection. Saved on this phone and added when you're back online; attach the photo then.") : t("No connection. Saved on this phone; it's added when you're back online."));
      return null;
    }
    const saved = data?.entry || null;
    if (receipt && saved?.id) {
      try {
        await invoke("attachGroupReceipt", { group_id: id, edit_key: getEditKey(id) || undefined, actor: meValid || undefined, entry_id: saved.id, image: await blobToBase64(receipt) });
        flash(editing ? t("Saved, with the receipt photo") : t("Added, with the receipt photo"));
      } catch {
        flash(editing ? t("Saved. The photo couldn't be attached; try again from the expense.") : t("Added. The photo couldn't be attached; try again from the expense."));
      }
      return saved;
    }
    flash(editing ? "Saved" : "Added");
    return saved;
  };

  /** Editors' payments count at once; everyone else's wait to be confirmed. The Worker decides. */
  const savePayment = async (input) => {
    // Dated where the payer is, not by the server's UTC clock.
    const data = await write("reportGroupPayment", { payment: { occurred_on: localDate(), ...input } });
    clearHandoff();
    setHandoff(null);
    if (data?.queued) { flash(t("No connection. Saved on this phone; it's sent when you're back online.")); return; }
    flash(data?.entry?.status === "reported" ? t("Sent for confirmation") : t("Payment recorded"));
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
      text: kind === "edit" ? t("Help keep the books for \"{name}\" on BillTap:", { name: group.name }) : t("See what you owe in \"{name}\" on BillTap, no app or sign-up needed:", { name: group.name }),
      url,
    });
    if (result === "copied") flash(t("Link copied"));
  };

  const remind = async (s) => {
    const text = reminderText({ groupName: group.name, fromName: nameOf(s.from), toName: nameOf(s.to), cents: s.cents, link: viewLink(id), currency });
    const result = await shareOrCopy({ title: t("Reminder"), text });
    if (result === "copied") flash(t("Reminder copied — paste it in a text"));
  };

  const toggleSave = async () => {
    if (saved === "saved") {
      await invoke("unsaveGroup", { group_id: id });
      setSaved(null);
      flash(t("Removed from your account"));
    } else if (saved !== "creator") {
      await invoke("saveGroup", { group_id: id, member_id: meValid || undefined });
      setSaved("saved");
      flash(t("Saved to your account"));
    }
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
        <h1 className="font-display text-xl font-bold text-ink">{t(loadError)}</h1>
        <button type="button" onClick={() => navigate("/home")} className="press px-5 h-11 rounded-xl bg-primary text-primary-foreground font-semibold">{t("Your groups")}</button>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="max-w-xl mx-auto px-5 pt-8 space-y-4" aria-busy="true">
        <div className="h-8 w-48 rounded-lg bg-secondary animate-pulse" />
        <div className="h-28 rounded-2xl bg-secondary animate-pulse" />
        <div className="h-16 rounded-2xl bg-secondary animate-pulse" />
        <div className="h-16 rounded-2xl bg-secondary animate-pulse" />
      </div>
    );
  }

  const myBal = meValid ? bal[meValid] : null;
  const active = members.filter((m) => !m.left);
  const quickAdds = canEdit ? QUICK_ADDS[group.kind] || [] : [];
  const handoffValid = handoff && ids.includes(handoff.from) && ids.includes(handoff.to);

  return (
    <div className="max-w-2xl mx-auto px-5 pb-32 pt-4 space-y-5">
      <Seo title={`${group.name} · BillTap`} description="A shared expense group on BillTap." path={`/g/${id}`} noindex />
      {(offline || queued > 0) && (
        <p role="status" className="rounded-xl px-4 py-2 text-sm bg-warning-muted border border-warning/25 text-notice-ink">
          {offline ? t("No connection. Showing what this phone last saw. ") : ""}
          {queued > 0 ? (queued === 1 ? t("1 change waiting to send.") : t("{n} changes waiting to send.", { n: queued })) : ""}
        </p>
      )}

      {/* Header */}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => navigate("/home")} aria-label={t("All groups")} className="press w-11 h-11 rounded-full flex items-center justify-center text-ink bg-card-fill border border-card-edge shadow-surface hover:bg-secondary">
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-xl font-bold text-ink tracking-tight truncate">{group.name}</h1>
          <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">
            {active.length === 1 ? t("1 person") : t("{n} people", { n: active.length })}{currency !== "USD" && ` · ${currency}`}
            {!canEdit && <span className="inline-flex items-center gap-1 ml-2"><Eye className="w-3 h-3" aria-hidden="true" />{" "}{t("View only")}</span>}
          </p>
        </div>
        <button type="button" onClick={() => setSheet("share")} aria-label={t("Invite people")} className="press w-11 h-11 rounded-full flex items-center justify-center text-ink bg-card-fill border border-card-edge shadow-surface hover:bg-secondary">
          <Share2 className="w-5 h-5" aria-hidden="true" />
        </button>
        {canEdit && (
          <button type="button" onClick={() => setSheet("people")} aria-label={t("People and settings")} className="press w-11 h-11 rounded-full flex items-center justify-center text-ink bg-card-fill border border-card-edge shadow-surface hover:bg-secondary">
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Back from a payment app: did it go through? */}
      {handoffValid && (
        <div className="rounded-2xl p-4 space-y-3 bg-warning-muted border border-warning/25" role="status">
          <p className="font-semibold text-ink">
            {t("Did your {name} payment of {amount} to {name2} go through?", { name: methodName(handoff.method), amount: money(handoff.cents), name2: nameOf(handoff.to) })}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => savePayment({ type: "payment", from: handoff.from, to: handoff.to, amount_cents: handoff.cents, method: handoff.method })} className="press h-11 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">{t("Yes, it did")}</button>
            <button type="button" onClick={() => { clearHandoff(); setHandoff(null); }} className="press h-11 rounded-xl bg-card-fill border border-card-edge text-ink text-sm font-semibold">{t("No")}</button>
            <button type="button" onClick={() => { setSuggestion({ from: handoff.from, to: handoff.to, cents: handoff.cents }); setSheet("settle"); }} className="press h-11 rounded-xl bg-card-fill border border-card-edge text-ink text-sm font-semibold">{t("Open again")}</button>
          </div>
        </div>
      )}

      {/* Who are you? */}
      {!meValid ? (
        <div className="rounded-2xl p-4 space-y-3 bg-card-fill border border-card-edge shadow-surface">
          <p className="font-semibold text-ink">{t("Which one are you?")}</p>
          <p className="text-sm text-ink-2 -mt-2">{t("So this phone can tell you what you owe. You can change it later.")}</p>
          <div className="flex flex-wrap gap-2">
            {active.map((m) => (
              <button key={m.id} type="button" onClick={() => pickMe(m.id)} className="press flex items-center gap-2 pl-1 pr-3 h-11 rounded-full bg-card-fill border border-card-edge hover:border-ink/30">
                <Avatar id={m.id} name={m.name} size={30} /> <span className="text-sm font-semibold text-ink">{m.name}</span>
              </button>
            ))}
          </div>
          {/* An invitee who isn't listed adds themselves, without the edit key. */}
          <form
            className="flex gap-2 pt-1"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = joinName.trim();
              if (!name) return;
              try {
                const res = await invoke("joinGroup", { group_id: id, name, edit_key: getEditKey(id) || undefined });
                pickMe(res.data.me);
                setJoinName("");
                await load();
                flash(t("Welcome, {name}", { name }));
              } catch (err) {
                flash(err?.message || t("Couldn't add you. Try again."));
              }
            }}
          >
            <input
              aria-label={t("Not on the list? Your name")}
              className={`${inputBase} h-11 flex-1 min-w-0`}
              value={joinName}
              maxLength={40}
              placeholder={t("Not on the list? Your name")}
              onChange={(e) => setJoinName(e.target.value)}
            />
            <button type="submit" className="press h-11 px-4 shrink-0 rounded-xl bg-card-fill border border-card-edge text-ink text-sm font-semibold hover:bg-secondary">{t("Add me")}</button>
          </form>
        </div>
      ) : (
        <div className="rounded-2xl p-5 bg-card-fill border border-card-edge shadow-surface">
          <p className="text-sm text-ink-2">
            {nameOf(meValid)} · <button type="button" className="underline underline-offset-2" onClick={() => setMeState(null)}>{t("not you?")}</button>
          </p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight">
            {myBal === 0 && <span className="text-ink">{t("You're all settled up")}</span>}
            {myBal > 0 && <span className="text-owed">{t("You're owed")}{" "}<span className="mono">{money(myBal)}</span></span>}
            {myBal < 0 && <span className="text-owe">{t("You owe")}{" "}<span className="mono">{money(-myBal)}</span></span>}
          </p>
          {myBal < 0 && !canEdit && (
            <button type="button" onClick={() => { setSuggestion(plan.find((p) => p.from === meValid) || null); setSheet("settle"); }} className="press mt-3 h-11 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">{t("Pay now")}</button>
          )}
        </div>
      )}

      {meValid && <NotifyCard groupId={id} me={meValid} />}

      {meValid && (
        <RemindersCard
          groupId={id} me={meValid} policy={policy} currency={currency}
          state={reminders} onChange={setReminders}
        />
      )}

      {/* Actions */}
      {canEdit && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => { setEditing(null); setPreset(null); setSheet("expense"); }} className="press h-12 rounded-xl bg-primary text-primary-foreground font-semibold shadow-surface flex items-center justify-center gap-2">
              <Plus className="w-5 h-5" aria-hidden="true" />{" "}{t("Add expense")}
            </button>
            <button type="button" onClick={() => { setSuggestion(plan.find((p) => p.from === meValid) || plan[0] || null); setSheet("settle"); }} className="press h-12 rounded-xl bg-card-fill border border-card-edge font-semibold text-ink flex items-center justify-center gap-2 hover:bg-secondary">
              <Wallet className="w-5 h-5" aria-hidden="true" />{" "}{t("Settle up")}
            </button>
          </div>
          {quickAdds.length > 0 && (
            <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1" aria-label={t("Quick add")}>
              {quickAdds.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => { setEditing(null); setPreset(q.preset); setSheet("expense"); }}
                  className="press shrink-0 px-3 h-10 rounded-full text-sm font-semibold bg-card-fill border border-card-edge text-ink-2 hover:text-ink hover:border-ink/30"
                >
                  + {q.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tabs */}
      {/* BillTap 2.0 (Figma "12 · Group"): a segmented control. The picked
          tab is a white card on the tinted track, not a gold fill. */}
      <div className="flex gap-1 p-1 rounded-xl bg-secondary border border-card-edge" role="tablist">
        {[["balances", t("Balances")], ["activity", t("Activity")], ["insights", t("Insights")], ["ask", t("Ask")]].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`press relative flex-1 min-w-0 h-10 px-1 rounded-lg text-sm font-semibold whitespace-nowrap transition ${tab === key ? "bg-card-fill text-ink shadow-surface" : "text-ink-2 hover:text-ink"}`}>
            {label}
            {/* The dot is for the eye; the count is for a screen reader, which never
                read the old aria-label on a plain span. */}
            {key === "balances" && pending.length > 0 && (
              <>
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-notice" aria-hidden="true" />
                <span className="sr-only">{" "}({t("{length} waiting", { length: pending.length })})</span>
              </>
            )}
          </button>
        ))}
      </div>

      {tab === "balances" && (
        <BalancesTab
          plan={plan} bal={bal} members={members} me={meValid} nameOf={nameOf} canEdit={canEdit} money={money}
          pending={pending}
          onDecide={async (p, decision) => { await write("confirmGroupPayment", { entry_id: p.id, decision }); flash(decision === "confirm" ? t("Confirmed") : t("Marked as not received")); }}
          onPay={(s) => { setSuggestion(s); setSheet("settle"); }}
          onRemind={remind}
          empty={!entries.length}
          onAdd={() => { setEditing(null); setPreset(null); setSheet("expense"); }}
        />
      )}

      {tab === "activity" && (
        <ActivityTab
          entries={entries} group={group} me={meValid} nameOf={nameOf} canEdit={canEdit} money={money}
          onOpen={(e) => { setViewing(e); setSheet("entry"); }}
          onDelete={deleteEntry}
          onStopRule={async (ruleId) => { await write("stopRecurring", { rule_id: ruleId }); flash(t("Stopped repeating")); }}
        />
      )}

      {tab === "insights" && (
        <InsightsTab group={group} entries={entries} members={members} pro={pro} groupPro={groupPro} money={money} onExport={exportCsv} onUpgrade={() => navigate("/#pricing")} />
      )}

      {tab === "ask" && <AskTab group={group} entries={entries} me={meValid} />}

      {/* Toasts */}
      {(undo || notice) && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-50 px-4 py-3 rounded-xl flex items-center gap-4 text-sm text-white bg-ink shadow-surface" role="status">
          {undo ? (
            <>
              <span>{t("Deleted “{description}”", { description: undo.description })}</span>
              <button type="button" className="font-bold text-primary underline underline-offset-2" onClick={async () => { const e = undo; setUndo(null); await write("deleteGroupEntry", { entry_id: e.id, undo: true }); }}>{t("Undo")}</button>
            </>
          ) : <span>{notice}</span>}
        </div>
      )}

      <EntrySheet
        open={sheet === "entry"}
        onClose={() => { setSheet(null); setViewing(null); }}
        groupId={id}
        group={group}
        entry={viewing}
        me={meValid}
        canEdit={canEdit}
        nameOf={nameOf}
        money={money}
        onEdit={() => { setEditing(viewing); setViewing(null); setSheet("expense"); }}
        onChanged={() => load({ quiet: true })}
      />
      <ExpenseSheet
        open={sheet === "expense"}
        onClose={() => { setSheet(null); setEditing(null); setPreset(null); }}
        onSave={saveExpense}
        members={members}
        me={meValid}
        entry={editing}
        currency={currency}
        defaultSplit={group.default_split || null}
        preset={preset}
        onDelete={editing ? () => deleteEntry(editing) : undefined}
      />
      <SettleSheet
        open={sheet === "settle"}
        onClose={() => setSheet(null)}
        onSave={savePayment}
        members={members}
        suggestion={suggestion}
        groupId={id}
        groupName={group.name}
        canEdit={canEdit}
        currency={currency}
      />
      {canEdit && (
        <PeopleSheet
          open={sheet === "people"}
          onClose={() => setSheet(null)}
          group={group}
          hasEntries={entries.length > 0}
          me={meValid}
          onPickMe={pickMe}
          remindersAvailable={Boolean(reminders?.available)}
          onSave={async (patch) => { await write("updateGroup", patch); flash(t("Saved")); }}
          onForget={() => { forgetGroup(id); navigate("/home"); }}
          onDeleteGroup={async () => {
            if (!window.confirm(t("Delete \"{name}\" and every expense in it, for everyone? This cannot be undone.", { name: group.name }))) return;
            await invoke("deleteGroup", { group_id: id, edit_key: getEditKey(id) || undefined });
            forgetGroup(id);
            navigate("/home");
          }}
        />
      )}
      <ShareSheet
        open={sheet === "share"}
        onClose={() => setSheet(null)}
        group={group}
        viewUrl={viewLink(id)}
        canShareEdit={canEdit && Boolean(getEditKey(id))}
        onShare={share}
        isAuthenticated={isAuthenticated}
        saved={saved === "saved" || saved === "creator"}
        onSave={toggleSave}
        onSignIn={() => navigate(`/login?redirect=${encodeURIComponent(`/g/${id}`)}`)}
      />
    </div>
  );
}
