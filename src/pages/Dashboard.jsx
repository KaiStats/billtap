import { useState, useEffect, useCallback, useMemo, memo } from "react";
import Illustration from "@/components/Illustration";
import { invoke } from "@/api/functions";
import { useNavigate } from "react-router";
import { Plus, Receipt, ChevronRight, CloudUpload, ArrowUpRight, ArrowDownLeft } from "lucide-react";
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
import Money from "@/components/ui/money";
import SplitStatusBadge from "@/components/diner/SplitStatusBadge";
import { settlementSummary } from "../../shared/settlement.js";

const SessionCard = memo(/** @param {{ session?: any, onClick?: any, [key: string]: any }} props */
function SessionCard({ session, onClick }) {
  const paid  = (session.participants || []).filter(p => p.payment_status === "paid").length;
  const total = (session.participants || []).length;

  // Title and total on one line, progress and status on the next. The total
  // never truncates; the title does. Below 360px the receipt tile, which is
  // decoration, gives its width to the title (the old row wrapped "3 people ·"
  // and ran the total into the badge).
  return (
    <button
      onClick={onClick}
      aria-label={t("{title}: ${amount} - {paid} of {total} paid", { title: session.title, amount: (session.total_amount || 0).toFixed(2), paid, total })}
      // BillTap 2.0 (Figma "15 · Bills"): the restaurant in the display face
      // with the total beside it, then a hairline and where the bill stands.
      className="press w-full text-left rounded-2xl p-4 transition-[transform,border-color] duration-200 ease-out-expo hover:-translate-y-0.5 hover:border-ink/25 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring bg-card-fill border border-card-edge shadow-surface"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-lg font-bold text-ink truncate">{session.title}</span>
        <Money value={session.total_amount || 0} size="sm" className="shrink-0" />
      </div>
      <div className="mt-0.5 text-sm text-ink-2 truncate">{t("{paid} of {total} paid", { paid, total })}</div>
      <div className="mt-3 pt-3 border-t border-card-edge flex items-center justify-between gap-3">
        <SplitStatusBadge status={session.status} className="shrink-0" />
        <ChevronRight className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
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
      title: e.title || t("Split"),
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
   * A host is owed money; a diner owes it — and the two are never one number.
   *
   * These cards used to be labelled by whether you were signed in ("You owe" /
   * "Outstanding") while their figures summed every bill whatever your part in
   * it, so a guest who had hosted one dinner saw what their friends owed them
   * added to what they owed, under "You owe" (found 1 Dec 2026). Now:
   *
   * - You're owed: on bills this phone hosted, everything not yet confirmed
   *   paid — settlementSummary's unpaid + waiting, the same "Still owed to you"
   *   the bill itself shows.
   * - You owe: on bills you joined, your own share until the host confirms it.
   *   A guest's scoped read withholds everyone else's amount_owed, so only your
   *   own row is ever summed.
   *
   * Only bills re-read from the server carry amounts (the newest
   * HYDRATE_LIMIT); older cached rows add nothing rather than a guess.
   */
  const { owedToYou, youOwe } = useMemo(() => {
    let owed = 0;
    let owe = 0;
    for (const s of sessions) {
      if (s.__role === "host") {
        const m = settlementSummary(s);
        owed += m.unpaid + m.waiting;
      } else {
        const me = (s.participants || []).find((p) => p.participant_id === myId);
        if (me && me.payment_status !== "paid") owe += Number(me.amount_owed) || 0;
      }
    }
    return { owedToYou: Math.round(owed * 100) / 100, youOwe: Math.round(owe * 100) / 100 };
  }, [sessions, myId]);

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
                <h1 className="font-display text-3xl font-bold text-ink tracking-tight">{t("Your Bills")}</h1>
                <p className="text-ink-2 text-sm mt-0.5">
                  {t("Splits from this phone")}
                </p>
              </div>
              <button
                onClick={() => navigate("/new-receipt")}
                aria-label={t("Create new bill split")}
                className="press flex items-center gap-2 px-4 h-11 bg-primary text-primary-foreground font-semibold rounded-xl text-sm shadow-surface transition hover:brightness-105"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />{" "}{t("New Split")}
              </button>
            </div>

            {/* Balances: the same words, arrows, order and two-up layout as Home's.
                Amounts never truncate. */}
            <div className="grid grid-cols-2 gap-3">
              <StatTile icon={ArrowDownLeft} label={t("You're owed")}>
                <Money value={owedToYou} size="lg" tone={owedToYou > 0 ? "owed" : "default"} />
              </StatTile>
              <StatTile icon={ArrowUpRight} label={t("You owe")}>
                <Money value={youOwe} size="lg" tone={youOwe > 0 ? "owe" : "default"} />
              </StatTile>
            </div>

            {/* Keeping history: optional, and only ever offered, never required. */}
            {(sessions.length > 0 || isAuthenticated) && !syncOn && (
              <div className="rounded-2xl p-4 flex items-start gap-3 bg-card-fill border border-card-edge shadow-surface">
                <CloudUpload className="w-5 h-5 text-ink-2 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-ink text-sm">{t("Keep your bill history if you change phones")}</p>
                  <p className="text-xs text-ink-2 mt-0.5">{t("Optional. It's kept on this phone already. Saving it to an account keeps your own share of each bill, never anyone else's.")}</p>
                  {isAuthenticated ? (
                    <button type="button" onClick={turnSyncOn} disabled={syncBusy} className="press mt-3 h-11 px-4 rounded-xl bg-ink text-white text-sm font-semibold disabled:opacity-60">
                      {syncBusy ? t("Saving…") : t("Keep my history")}
                    </button>
                  ) : (
                    <button type="button" onClick={() => navigate("/login?redirect=" + encodeURIComponent("/dashboard"))} className="press mt-3 min-h-11 py-2 px-4 rounded-xl border border-card-edge bg-card-fill text-ink text-sm font-semibold text-left hover:bg-secondary">
                      {t("Sign in to keep it (email or Google, free)")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sessions list */}
            {sessions.length === 0 ? (
              <div className="text-center py-16 px-5 rounded-2xl bg-card-fill border border-card-edge shadow-surface">
                <Illustration name="friends-table" className="w-56 mx-auto mb-4" />
                <h2 className="text-xl font-bold text-ink mb-2">{t("No bills yet")}</h2>
                <p className="text-ink-2 text-sm mb-6 max-w-xs mx-auto">
                  {t("Snap a receipt and split it with your table in 30 seconds.")}
                </p>
                <Button
                  onClick={() => navigate("/new-receipt")}
                  size="lg"
                  className="shadow-surface"
                >
                  {t("Split your first bill")}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("All bills")} <span className="text-ink-3">· {sessions.length}</span></h2>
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
                  {older.length > 0 && <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("Saved in your account")}</h2>}
                  {older.map((x) => (
                    <div key={x.session_id} className="rounded-2xl p-4 flex items-center gap-4 bg-card-fill border border-card-edge shadow-surface">
                      <div className="w-11 h-11 bg-secondary rounded-xl flex items-center justify-center shrink-0"><Receipt className="w-5 h-5 text-ink-2" aria-hidden="true" /></div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-ink truncate">{x.title || t("Split")}</div>
                        <div className="text-xs text-ink-2">
                          {x.split_date ? new Date(x.split_date).toLocaleDateString(dateLocale()) : ""}
                          {x.people ? " " + t("· {people} people", { people: x.people }) : ""}
                          {x.role === "host" ? t(" · you hosted") : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <Money value={Number(x.total || 0)} size="sm" className="block" />
                        {x.my_share != null && <div className="text-xs text-ink-2">{t("your share {amount}", { amount: `$${Number(x.my_share).toFixed(2)}` })}</div>}
                      </div>
                    </div>
                  ))}
                  <p className="text-xs text-ink-2">
                    {t("Your bill history is saved to your account.")}{" "}
                    <button type="button" onClick={turnSyncOff} disabled={syncBusy} className="min-h-11 underline text-link">{t("Stop and remove it")}</button>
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

/** @param {{ icon: any, label: string, children: any }} props */
function StatTile({ icon: Icon, label, children }) {
  return (
    <div className="rounded-2xl p-3 sm:p-4 min-w-0 bg-card-fill border border-card-edge shadow-surface">
      <p className="flex items-center gap-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-2">
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
