import { useState, useEffect, useCallback, useMemo, memo } from "react";
import Illustration from "@/components/Illustration";
import { invoke } from "@/api/functions";
import { useNavigate } from "react-router";
import { Plus, Receipt, CheckCircle2, Clock, Users, ChevronRight, CloudUpload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSaveScroll } from "@/hooks/useTabHistory";
import { useAuth } from "@/lib/AuthContext";
import ListLayout from "@/components/ListLayout";
import { listSplits, rememberSplit } from "@/lib/splitHistory";
import { getHostKey } from "@/lib/hostKey";
import DashboardSkeleton from "@/components/DashboardSkeleton";
import { sessionPath } from '@/lib/sessionLinks';
import { isSyncOn, setSyncOn, syncHistory } from '@/lib/historySync';
import { dateLocale, t } from "../../shared/i18n.js";
import HistorySegments from "@/components/HistorySegments";

const statusConfig = {
  waiting:   { label: t("Waiting"),     cls: "bg-amber-500/15 text-amber-400 border border-amber-500/20" },
  claiming:  { label: t("In Progress"), cls: "bg-blue-500/15 text-blue-400 border border-blue-500/20" },
  completed: { label: t("Done"),        cls: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/20" },
};

const SessionCard = memo(/** @param {{ session?: any, onClick?: any, [key: string]: any }} props */
function SessionCard({ session, onClick }) {
  const paid  = (session.participants || []).filter(p => p.payment_status === "paid").length;
  const total = (session.participants || []).length;
  const { label, cls } = statusConfig[session.status] || statusConfig.waiting;

  return (
    <button
      onClick={onClick}
      aria-label={t("{title}: ${amount} - {paid} of {total} paid", { title: session.title, amount: (session.total_amount || 0).toFixed(2), paid, total })}
      className="press w-full text-left rounded-2xl p-4 flex items-center justify-between transition-[transform,border-color,background-color] duration-200 ease-out-expo hover:-translate-y-0.5 hover:bg-foreground/5"
      style={{ background: 'var(--card-fill)', border: '1px solid var(--card-edge)' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'hsl(var(--primary) / 0.35)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'hsl(var(--foreground) / 0.07)'}
    >
      <div className="flex items-center gap-4">
        <div className="w-11 h-11 bg-primary/10 ring-hairline rounded-xl flex items-center justify-center shrink-0">
          <Receipt className="w-5 h-5 text-primary" aria-hidden="true" />
        </div>
        <div>
          <div className="font-bold text-foreground text-base">{session.title}</div>
          <div className="text-sm text-muted-foreground flex items-center gap-2 mt-0.5">
            <Users className="w-3.5 h-3.5" aria-hidden="true" />
            {t("{n} people ·", { n: total })}
            <span className="mono text-primary font-semibold tabular-nums">${(session.total_amount || 0).toFixed(2)}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right">
          <div className="text-xs text-muted-foreground mb-1">{t("{paid}/{total} paid", { paid: paid, total: total })}</div>
          <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${cls}`}>{label}</span>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground ml-1" aria-hidden="true" />
      </div>
    </button>
  );
});

/** How many recent splits a guest's history re-reads from the server on open. */
const HYDRATE_LIMIT = 8;

export default function Dashboard() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading]   = useState(true);
  const { ref: scrollRef, onScroll, restoreScroll } = useSaveScroll("dashboard");
  const navigate = useNavigate();
  const { isAuthenticated, isLoadingAuth } = useAuth();
  const [syncOn, setSyncState] = useState(() => isSyncOn());
  const [saved, setSaved] = useState([]);
  const [syncBusy, setSyncBusy] = useState(false);

  /**
   * Bill history in the account, for a signed-in person who turned it on.
   *
   * Optional and off by default: splitting never needs an account and the list
   * above is already kept on this phone. Turned on, every split this phone can
   * prove a part in is saved (worker/routes/fn/history.js), and the account's
   * list comes back here, including bills from another phone and bills older
   * than the thirty days a phone keeps.
   */
  const refreshSaved = useCallback(async () => {
    if (!isAuthenticated || !isSyncOn()) { setSaved([]); return; }
    try {
      await syncHistory();
      const res = await invoke("listMySplits", {});
      setSaved(res?.data?.splits || []);
    } catch { /* the phone's own list still shows */ }
  }, [isAuthenticated]);

  useEffect(() => { if (!isLoadingAuth) refreshSaved(); }, [refreshSaved, isLoadingAuth]);

  const turnSyncOn = async () => {
    setSyncBusy(true);
    setSyncOn(true);
    setSyncState(true);
    await refreshSaved();
    setSyncBusy(false);
  };

  const turnSyncOff = async () => {
    if (!window.confirm(t("Stop keeping your bill history in your account? It is removed from the account; this phone's list stays."))) return;
    setSyncBusy(true);
    try { await invoke("forgetMySplits", { all: true }); } catch { /* removed next time */ }
    setSyncOn(false);
    setSyncState(false);
    setSaved([]);
    setSyncBusy(false);
  };

  const myId = useMemo(() => {
    try { return localStorage.getItem("billtap_participant_id"); } catch { return null; }
  }, []);

  /**
   * One history, from the device.
   *
   * A signed-in operator used to get theirs from a Base44 entity list that knew
   * what they owned. Nothing serves that now: there is no "my sessions"
   * endpoint on the Worker, and adding one is a change to the data layer rather
   * than to this screen. What is left is the local index in
   * src/lib/splitHistory.js, which is what a guest has always used — this
   * screen used to answer them by replacing the page with the landing page, so
   * the product's primary user could not see a single bill they had ever split.
   *
   * The cost, stated plainly: an operator who split a bill on another device no
   * longer sees it here. It is a real loss and it needs a Worker endpoint that
   * lists sessions by owner to undo.
   *
   * The cached summary paints first so the list is there instantly, then the
   * most recent few are re-read from the server so the paid counts are real
   * rather than whatever was true when the tab last closed.
   */
  const fetchSessions = useCallback(async () => {
    const local = listSplits();
    setSessions(local.map((e) => ({
      id: e.id,
      title: e.title || "Split",
      total_amount: e.total,
      status: e.status || "claiming",
      __role: e.role,
      // Enough for the card to draw a truthful "2/5 paid" before the network
      // answers, rather than flashing 0 of 0 at everybody.
      participants: Array.from({ length: e.participants || 0 }, (_, i) => ({
        participant_id: `cached_${i}`,
        payment_status: i < (e.paid || 0) ? "paid" : "unpaid",
      })),
    })));
    setLoading(false);
    setTimeout(restoreScroll, 50);

    const fresh = await Promise.all(local.slice(0, HYDRATE_LIMIT).map(async (entry) => {
      try {
        const hostKey = getHostKey(entry.id);
        const res = hostKey
          ? await invoke("getSessionAsHost", { session_id: entry.id, host_key: hostKey })
          : await invoke("getSplitStatus", { session_id: entry.id, participant_id: myId });
        const session = res?.data?.session;
        if (!session) return null;
        rememberSplit({
          id: session.id, title: session.title, total: session.total_amount, status: session.status,
          participants: (session.participants || []).length,
          paid: (session.participants || []).filter((p) => p.payment_status === "paid").length,
        });
        return { ...session, __role: entry.role };
      } catch {
        // A split the server has dropped, or a flaky connection. The cached row
        // stays; it is better than a list that empties itself on one bad poll.
        return null;
      }
    }));

    const byId = new Map(fresh.filter(Boolean).map((s) => [s.id, s]));
    if (byId.size) setSessions((prev) => prev.map((s) => byId.get(s.id) || s));
  }, [myId, restoreScroll]);

  useEffect(() => { if (!isLoadingAuth) fetchSessions(); }, [fetchSessions, isLoadingAuth]);

  // There was a Session.subscribe() here. It was Base44 realtime, it only ever
  // delivered to a signed-in owner, and the list is refreshed on open and on
  // pull-to-refresh instead — which is what a guest has always had.

  /**
   * A host is owed money; a diner owes it. The old figures summed every
   * participant's amount_owed, which for a guest is a column they cannot see —
   * the scoped read returns their own share and withholds everyone else's — so
   * the cards would have read $0.00 and $0.00 for exactly the person looking.
   */
  const { totalOwed, totalCollected } = useMemo(() => {
    // Whether this device holds the host key, not whether anyone is signed in.
    // Being signed in used to imply the whole row, because the list came from an
    // owner-scoped entity read; it comes from getSessionAsHost or
    // getSplitStatus now, and which of those answered is decided by the host
    // key. A signed-in operator looking at a split they merely ate at gets the
    // scoped view like everybody else, and summing it as though they owned it
    // would show them somebody else's money.
    const mine = (s) => (s.participants || []).filter(p =>
      s.__role === "host" ? true : p.participant_id === myId);
    return {
      totalOwed: sessions.reduce((sum, s) =>
        sum + mine(s).filter(p => p.payment_status !== "paid").reduce((a, p) => a + (p.amount_owed || 0), 0), 0),
      totalCollected: sessions.reduce((sum, s) =>
        sum + mine(s).filter(p => p.payment_status === "paid").reduce((a, p) => a + (p.paid_amount ?? p.amount_owed ?? 0), 0), 0),
    };
  }, [sessions, myId]);

  const statCards = [
    { label: t("Bills Split"), value: sessions.length, icon: Receipt, color: "from-sky-400 to-cyan-500" },
    { label: isAuthenticated ? "Outstanding" : t("You owe"), value: `$${totalOwed.toFixed(2)}`, icon: Clock, color: "from-amber-400 to-orange-400" },
    { label: isAuthenticated ? "Collected" : t("You paid"), value: `$${totalCollected.toFixed(2)}`, icon: CheckCircle2, color: "from-emerald-400 to-teal-500" },
  ];

  return (
    <>
      {loading && <DashboardSkeleton />}
      {!loading && (
        <ListLayout onRefresh={fetchSessions}>
          <div ref={scrollRef} onScroll={onScroll} className="max-w-4xl mx-auto px-5 space-y-5 pb-28 pt-5">

            <HistorySegments current="bills" />

            {/* Page header */}
            <div className="flex items-center justify-between pt-1">
              <div>
                <h1 className="text-2xl font-black text-foreground tracking-tight">{t("Your Bills")}</h1>
                <p className="text-muted-foreground text-sm mt-0.5">
                  {t("Splits from this phone")}
                </p>
              </div>
              <button
                onClick={() => navigate("/new-receipt")}
                aria-label={t("Create new bill split")}
                className="press flex items-center gap-2 px-4 h-11 bg-primary text-primary-foreground font-semibold rounded-xl text-sm shadow-glow transition hover:brightness-110"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />{" "}{t("New Split")}
              </button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-3">
              {statCards.map(({ label, value, icon: Icon, color }) => (
                <div
                  key={label}
                  className="rounded-2xl p-4"
                  style={{ background: 'var(--card-fill)', border: '1px solid var(--card-edge)' }}
                  aria-label={`${label}: ${value}`}
                >
                  <div className={`w-9 h-9 rounded-xl bg-linear-to-br ${color} flex items-center justify-center mb-3`}>
                    <Icon className="w-4 h-4 text-foreground" aria-hidden="true" />
                  </div>
                  <div className="mono text-xl font-semibold tabular-nums text-foreground">{value}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
                </div>
              ))}
            </div>

            {/* Keeping history: optional, and only ever offered, never required. */}
            {(sessions.length > 0 || isAuthenticated) && !syncOn && (
              <div className="rounded-2xl p-4 flex items-start gap-3" style={{ background: 'var(--card-fill)', border: '1px solid var(--card-edge)' }}>
                <CloudUpload className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground text-sm">{t("Keep your bill history if you change phones")}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Optional. It's kept on this phone already. Saving it to an account keeps your own share of each bill, never anyone else's.")}</p>
                  {isAuthenticated ? (
                    <button type="button" onClick={turnSyncOn} disabled={syncBusy} className="press mt-3 h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60">
                      {syncBusy ? t("Saving…") : t("Keep my history")}
                    </button>
                  ) : (
                    <button type="button" onClick={() => navigate("/login?redirect=" + encodeURIComponent("/dashboard"))} className="press mt-3 h-10 px-4 rounded-xl border border-border text-sm font-semibold">
                      {t("Sign in to keep it (email or Google, free)")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sessions list */}
            {sessions.length === 0 ? (
              <div
                className="text-center py-16 rounded-2xl"
                style={{ background: 'var(--card-fill)', border: '1px solid var(--card-edge)' }}
              >
                <Illustration name="friends-table" className="w-56 mx-auto mb-4" />
                <h2 className="text-xl font-bold text-foreground mb-2">{t("No bills yet")}</h2>
                <p className="text-muted-foreground text-sm mb-6 max-w-xs mx-auto">
                  {t("Snap a receipt and split it with your table in 30 seconds.")}
                </p>
                <Button
                  onClick={() => navigate("/new-receipt")}
                  size="lg"
                  className="shadow-glow"
                >
                  {t("Split your first bill")}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-foreground">{t("All Splits")}</h2>
                {sessions.map((session) => (
                  <SessionCard
                    key={session.id}
                    session={session}
                    onClick={() => navigate(
                      getHostKey(session.id)
                        ? sessionPath('/receipt-detail', session.id)
                        : sessionPath('/claim', session.id),
                    )}
                  />
                ))}
              </div>
            )}

            {syncOn && isAuthenticated && (() => {
              const onPhone = new Set(sessions.map((x) => x.id));
              const older = saved.filter((x) => !onPhone.has(x.session_id));
              return (
                <div className="space-y-2">
                  {older.length > 0 && <h2 className="text-lg font-semibold text-foreground">{t("Saved in your account")}</h2>}
                  {older.map((x) => (
                    <div key={x.session_id} className="rounded-2xl p-4 flex items-center gap-4" style={{ background: 'var(--card-fill)', border: '1px solid var(--card-edge)' }}>
                      <div className="w-11 h-11 bg-primary/10 rounded-xl flex items-center justify-center shrink-0"><Receipt className="w-5 h-5 text-primary" aria-hidden="true" /></div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-foreground truncate">{x.title || t("Split")}</div>
                        <div className="text-xs text-muted-foreground">
                          {x.split_date ? new Date(x.split_date).toLocaleDateString(dateLocale()) : ""}
                          {x.people ? " " + t("· {people} people", { people: x.people }) : ""}
                          {x.role === "host" ? t(" · you hosted") : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="mono text-sm font-semibold tabular-nums text-foreground">${Number(x.total || 0).toFixed(2)}</div>
                        {x.my_share != null && <div className="text-xs text-muted-foreground">{t("your share {amount}", { amount: `$${Number(x.my_share).toFixed(2)}` })}</div>}
                      </div>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    {t("Your bill history is saved to your account.")}
                    <button type="button" onClick={turnSyncOff} disabled={syncBusy} className="underline">{t("Stop and remove it")}</button>
                  </p>
                </div>
              );
            })()}
          </div>
        </ListLayout>
      )}
    </>
  );
}