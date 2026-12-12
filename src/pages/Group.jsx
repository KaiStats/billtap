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
import { KIND_ICON } from "@/components/groups/CreateGroupSheet";
import AvatarStack from "@/components/diner/AvatarStack";
import { PageHeader } from "@/components/ui/page-header";
import { FinancialMetric } from "@/components/ui/financial-metric";
import MembersTab from "@/components/groups/MembersTab";
import {
  balances, categoryLabel, formatCents, localDate, pendingPayments, reminderText, simplifyDebts, spendingSummary,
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
import GlassRibbon from "@/components/glass/GlassRibbon";
import { t } from "../../shared/i18n.js";
import { Button } from "@/components/ui/button";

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
  // false only for a group past the server's read limit (20,000 live expenses):
  // then the newest ones are shown and the balances leave out the oldest. Said, never hidden.
  const [complete, setComplete] = useState(true);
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
      const { group: g, entries: list, can_edit, pro: gp, complete: all } = res.data;
      setGroup(g);
      setEntries(list || []);
      setComplete(all !== false);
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
  // Group spending, and what each person paid and owed: the Insights tab's own sums.
  const summary = useMemo(() => spendingSummary(ids, entries), [ids, entries]);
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

  const Kind = KIND_ICON[group.kind] || KIND_ICON.other;
  const mine = meValid ? summary.byMember[meValid] || { paid: 0, share: 0 } : null;
  const TABS = [["balances", t("Balances")], ["activity", t("Activity")], ["members", t("Members")], ["insights", t("Insights")], ["ask", t("Ask")]];
  // Arrow keys move between tabs, as a tablist should (WAI-ARIA tabs pattern).
  const onTabKey = (e) => {
    const i = TABS.findIndex(([k]) => k === tab);
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next][0]);
    document.getElementById(`group-tab-${TABS[next][0]}`)?.focus();
  };
  const iconButton = "press frost w-11 h-11 rounded-full flex items-center justify-center text-ink-2 hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="frost-page">
    <div className="mx-auto w-full max-w-[880px] px-5 pb-32 pt-4 sm:px-8 sm:pt-8 lg:pb-20 lg:pt-12">
      <Seo title={`${group.name} · BillTap`} description="A shared expense group on BillTap." path={`/g/${id}`} noindex />
      {(offline || queued > 0) && (
        <p role="status" className="mb-4 rounded-xl px-4 py-2 text-sm bg-warning-muted border border-warning/25 text-notice-ink">
          {offline ? t("No connection. Showing what this phone last saw. ") : ""}
          {queued > 0 ? (queued === 1 ? t("1 change waiting to send.") : t("{n} changes waiting to send.", { n: queued })) : ""}
        </p>
      )}

      <PageHeader
        wrap
        className="items-start"
        leading={(
          <button type="button" onClick={() => navigate("/home")} aria-label={t("All groups")} className={`${iconButton} -ml-2.5 -mt-0.5`}>
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        title={group.name}
        subtitle={(
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px]">
            <Kind className="h-4 w-4 text-ink-3" strokeWidth={1.75} aria-hidden="true" />
            <span>{active.length === 1 ? t("1 person") : t("{n} people", { n: active.length })}{currency !== "USD" && ` · ${currency}`}</span>
            <AvatarStack people={active} max={5} size={20} className="ml-1" />
            {!canEdit && <span className="inline-flex items-center gap-1 text-ink-2"><Eye className="w-3.5 h-3.5" aria-hidden="true" />{" · "}{t("View only")}</span>}
          </span>
        )}
        actions={(
          <>
            <button type="button" onClick={() => setSheet("share")} aria-label={t("Invite people")} className={iconButton}>
              <Share2 className="w-5 h-5" aria-hidden="true" />
            </button>
            {canEdit && (
              <button type="button" onClick={() => setSheet("people")} aria-label={t("People and settings")} className={iconButton}>
                <Settings className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </>
        )}
      />

      {/* Back from a payment app: did it go through? Above everything, on every width. */}
      {handoffValid && (
        <div className="mt-6 space-y-3 border-y border-hairline py-4" role="status">
          <p className="flex items-center gap-3 font-medium text-ink"><span className="h-2 w-2 shrink-0 rounded-full bg-gold" aria-hidden="true" />
            {t("Did your {name} payment of {amount} to {name2} go through?", { name: methodName(handoff.method), amount: money(handoff.cents), name2: nameOf(handoff.to) })}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Button type="button" onClick={() => savePayment({ type: "payment", from: handoff.from, to: handoff.to, amount_cents: handoff.cents, method: handoff.method })} variant="ink" size="action" className="px-0">{t("Yes, it did")}</Button>
            <Button type="button" onClick={() => { clearHandoff(); setHandoff(null); }} variant="quiet" size="action" className="px-0">{t("No")}</Button>
            <Button type="button" onClick={() => { setSuggestion({ from: handoff.from, to: handoff.to, cents: handoff.cents }); setSheet("settle"); }} variant="quiet" size="action" className="px-0">{t("Open again")}</Button>
          </div>
        </div>
      )}

      {/* One column at every width: where you stand, the actions, then the tabs. */}
      <div className="mt-8 flex flex-col gap-8">
        <div className="space-y-6 min-w-0">
          {/* Who are you? */}
          {!meValid ? (
            <div className="frost space-y-3 rounded-[26px] p-5">
              <p className="text-[19px] font-normal tracking-[-0.01em] text-ink">{t("Which one are you?")}</p>
              <p className="text-sm text-ink-2 -mt-2">{t("So this phone can tell you what you owe. You can change it later.")}</p>
              <div className="flex flex-wrap gap-2">
                {active.map((m) => (
                  <button key={m.id} type="button" onClick={() => pickMe(m.id)} className="press flex items-center gap-2 pl-1 pr-3.5 h-11 rounded-full bg-card-fill border border-hairline hover:border-ink/30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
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
                <Button type="submit" variant="quiet" size="action" className="shrink-0">{t("Add me")}</Button>
              </form>
            </div>
          ) : (
            // Where you stand in this group, set as type like Home's overview.
            // Every figure is the ledger's (bal, spendingSummary).
            <>
            {!complete && (
              <p role="status" className="frost mb-4 rounded-[22px] px-4 py-3 text-[14px] text-ink">
                {t("This group has more than 20,000 expenses. BillTap shows the newest 20,000, so the balances here leave out the oldest ones. Export them from Insights, or start a new group to carry on.")}
              </p>
            )}
            <section aria-labelledby="group-position" className="frost relative overflow-hidden rounded-[30px] p-6 sm:p-8">
              <GlassRibbon id={`group-ribbon-${id}`} className="pointer-events-none absolute -bottom-6 -right-10 h-[230px] w-[330px] sm:h-[260px] sm:w-[380px]" />
              <div className="relative">
              <p className="text-[14px] text-ink-2">
                <span id="group-position">{t("Your position")}</span>
                {" · "}{nameOf(meValid)} · <button type="button" className="underline decoration-hairline underline-offset-4 hover:text-ink hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded" onClick={() => setMeState(null)}>{t("not you?")}</button>
              </p>
              {/* One sentence, the figure inside it: "You're owed $1,000.00". */}
              <p className="mt-3 text-[15px] text-ink-2">
                {myBal === 0 && <span className="frost-figure text-[34px] leading-none text-ink sm:text-[40px]">{t("You're all settled up")}</span>}
                {myBal > 0 && <span className="text-owed">{t("You're owed")}{" "}<span key={myBal} className="frost-figure ml-1 inline-block animate-value-tick text-[42px] leading-none sm:text-[52px]">{money(myBal)}</span></span>}
                {myBal < 0 && <span className="text-owe">{t("You owe")}{" "}<span key={myBal} className="frost-figure ml-1 inline-block animate-value-tick text-[42px] leading-none sm:text-[52px]">{money(-myBal)}</span></span>}
              </p>
              {/* Three figures side by side on a phone: a touch smaller there, so none is cut. */}
              <div className="mt-7 grid grid-cols-3 pt-1 [&_.figure]:text-[16px] sm:[&_.figure]:text-lg">
                <FinancialMetric size="sm" className="pr-2" label={t("Group total")} figure={money(summary.spent)} />
                <FinancialMetric size="sm" className="px-2 sm:px-5" label={t("You paid")} figure={money(mine.paid)} />
                <FinancialMetric size="sm" className="pl-2 sm:pl-5" label={t("Your share")} figure={money(mine.share)} />
              </div>
              </div>
              {(canEdit || myBal < 0) && (
                <div className="relative mt-7 flex flex-wrap gap-3">
                  {canEdit && (
                    <Button type="button" variant="ink" size="action" className="frost-press flex-1 gap-2 rounded-full sm:flex-none" onClick={() => { setEditing(null); setPreset(null); setSheet("expense"); }}>
                      <Plus aria-hidden="true" />{t("Add expense")}
                    </Button>
                  )}
                  {canEdit ? (
                    <Button type="button" variant="quiet" size="action" className="frost-sheet frost-press flex-1 gap-2 rounded-full border-0 shadow-none sm:flex-none" onClick={() => { setSuggestion(plan.find((p) => p.from === meValid) || plan[0] || null); setSheet("settle"); }}>
                      <Wallet aria-hidden="true" />{t("Settle up")}
                    </Button>
                  ) : (
                    <Button type="button" variant="ink" size="action" className="frost-press flex-1 rounded-full sm:flex-none" onClick={() => { setSuggestion(plan.find((p) => p.from === meValid) || null); setSheet("settle"); }}>{t("Pay now")}</Button>
                  )}
                </div>
              )}
            </section>
            </>
          )}

          {/* Before you say who you are, the bookkeeper still needs the actions. */}
          {canEdit && !meValid && (
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="ink" size="action" className="flex-1 gap-2 sm:flex-none" onClick={() => { setEditing(null); setPreset(null); setSheet("expense"); }}>
                <Plus aria-hidden="true" />{t("Add expense")}
              </Button>
              <Button type="button" variant="quiet" size="action" className="flex-1 gap-2 sm:flex-none" onClick={() => { setSuggestion(plan[0] || null); setSheet("settle"); }}>
                <Wallet aria-hidden="true" />{t("Settle up")}
              </Button>
            </div>
          )}

          {quickAdds.length > 0 && (
            <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1 sm:mx-0 sm:px-0 sm:flex-wrap" aria-label={t("Quick add")}>
              {quickAdds.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => { setEditing(null); setPreset(q.preset); setSheet("expense"); }}
                  className="press frost shrink-0 px-4 h-10 rounded-full text-[14px] text-ink hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  + {q.label}
                </button>
              ))}
            </div>
          )}

          {meValid && (
            <>
              <NotifyCard groupId={id} me={meValid} />
              <RemindersCard
                groupId={id} me={meValid} policy={policy} currency={currency}
                state={reminders} onChange={setReminders}
              />
            </>
          )}
        </div>

        <div className="min-w-0">
          {/* Tabs: words on a hairline, the picked one underlined in ink. */}
          <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
            <div className="frost inline-flex min-w-max gap-1 rounded-full p-1.5" role="tablist" aria-label={t("Group sections")} onKeyDown={onTabKey}>
              {TABS.map(([key, label]) => (
                <button key={key} id={`group-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls="group-tabpanel" tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)} className={`press relative h-10 rounded-full px-4 text-[14px] whitespace-nowrap transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${tab === key ? "bg-ink-fill text-on-ink" : "text-ink-2 hover:text-ink"}`}>
                  {label}
                  {/* The dot is for the eye; the count is for a screen reader. */}
                  {key === "balances" && pending.length > 0 && (
                    <>
                      <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-gold" aria-hidden="true" />
                      <span className="sr-only">{" "}({t("{length} waiting", { length: pending.length })})</span>
                    </>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div id="group-tabpanel" role="tabpanel" aria-labelledby={`group-tab-${tab}`} className="frost-sheet -mx-5 mt-5 rounded-t-[32px] px-5 pb-8 pt-6 sm:mx-0 sm:rounded-[32px] sm:px-7">
            {tab === "balances" && (
              <BalancesTab
                plan={plan} me={meValid} nameOf={nameOf} canEdit={canEdit} money={money}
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

            {tab === "members" && (
              <MembersTab
                members={members} bal={bal} byMember={summary.byMember} me={meValid} money={money} canEdit={canEdit}
                onInvite={() => setSheet("share")} onManage={() => setSheet("people")}
              />
            )}

            {tab === "insights" && (
              <InsightsTab group={group} entries={entries} members={members} pro={pro} groupPro={groupPro} money={money} onExport={exportCsv} onUpgrade={() => navigate("/#pricing")} />
            )}

            {tab === "ask" && <AskTab group={group} entries={entries} me={meValid} />}
          </div>
        </div>
      </div>

      {/* Toasts */}
      {(undo || notice) && (
        <div className="animate-rise-sm fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 z-50 px-4 py-3 rounded-xl flex items-center gap-4 text-sm text-on-ink bg-ink-fill shadow-lg" role="status">
          {undo ? (
            <>
              <span>{t("Deleted “{description}”", { description: undo.description })}</span>
              <button type="button" className="press h-9 rounded-lg bg-primary px-3 font-bold text-primary-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring" onClick={async () => { const e = undo; setUndo(null); await write("deleteGroupEntry", { entry_id: e.id, undo: true }); }}>{t("Undo")}</button>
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
    </div>
  );
}
