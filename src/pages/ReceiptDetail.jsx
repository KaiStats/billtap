import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { invoke } from "@/api/functions";
import { useNavigate } from "react-router";
import { CheckCircle2, Clock, Users, Receipt, QrCode, PartyPopper, Share2, BellRing } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import AppHeader from "@/components/AppHeader";
import { Avatar } from "@/components/groups/ui";
import AvatarStack from "@/components/diner/AvatarStack";
import ReceiptDetailSkeleton from "@/components/ReceiptDetailSkeleton";
import { useMutationOptimistic } from "@/hooks/useMutationOptimistic";
import { getHostKey } from "@/lib/hostKey";
import { useLiveSplit } from "@/hooks/useLiveSplit";
import { sessionPath, claimUrl } from '@/lib/sessionLinks';

import { settlementSummary, sessionStatusLabel } from '../../shared/settlement.js';
import { t } from "../../shared/i18n.js";
import { tx } from "@/lib/tx";

/*
 * Running Tab 2.0: carry this bill into a group. Loaded only when opened, so a
 * host settling one dinner downloads none of the Groups screens.
 */
const AddToGroupSheet = lazy(() => import("@/components/groups/AddToGroupSheet"));

/**
 * What each state means to a person, rather than what it is called in the
 * database. "pending_verification" was rendered raw on this screen, which asks
 * a host to parse a schema enum while their friends wait for their food.
 */
const PAYMENT_STATE = {
  unpaid: {
    cls: "bg-danger-muted text-danger-muted-foreground",
    label: t("Not paid yet"),
  },
  pending_verification: {
    cls: "bg-warning-muted text-warning-muted-foreground",
    label: t("Says they sent it"),
  },
  paid: {
    cls: "bg-success-muted text-success-muted-foreground",
    label: t("You confirmed it"),
  },
};

export default function ReceiptDetail() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isHost, setIsHost] = useState(false);
  const [addToGroup, setAddToGroup] = useState(false);

  const sessionId = new URLSearchParams(window.location.search).get("id");

  /**
   * Load the split, and find out whether this device is the host while doing it.
   *
   * getSessionAsHost accepts either proof: the secret minted at creation, or a
   * signed-in owner. Both answer 403 if neither holds, and then we fall back to
   * the ordinary read that Base44's rules allow.
   *
   * The previous version asked `?host=1` in the URL. That is not authorization,
   * it is a suggestion — any diner could add it, see "Mark Paid" appear next to
   * everyone's name, and tap it. The write itself was refused by Base44's
   * update rule for an owned split, so nothing was actually forged; what they
   * got was a button that silently did nothing. For a table-tent split, which
   * has no owner at all, the same rule refused the *real* host too, so the one
   * person who needed the button was equally unable to use it.
   */
  const fetchSession = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await invoke("getSessionAsHost", {
        session_id: sessionId,
        host_key: getHostKey(sessionId),
      });
      if (res.data?.session) {
        setSession(res.data.session);
        setIsHost(true);
        return;
      }
    } catch {
      // 403 is the ordinary answer for a diner opening their own receipt.
    }
    try {
      // No participant id, matching the live poll below: this screen does not
      // know which diner is looking, so it asks for the view that names nobody's
      // share. It used to be a direct entity read, which returned the raw row —
      // every amount and the host key hash — to whoever opened the link.
      const res = await invoke("getSplitStatus", { session_id: sessionId });
      setSession(res.data?.session || null);
    } catch {
      setSession(null);
    }
    setIsHost(false);
  }, [sessionId]);

  useEffect(() => { fetchSession().finally(() => setLoading(false)); }, [fetchSession]);

  // The host watching payments arrive. Only polls as the host when this device
  // holds the key; a diner reading their own receipt gets the scoped view.
  useLiveSplit(sessionId, {
    hostKey: isHost ? getHostKey(sessionId) : undefined,
    onUpdate: setSession,
  });

  /**
   * Confirming, and taking it back.
   *
   * Names one participant and lets the server patch that row against stored
   * data. It replaces a Session.update that sent the whole participants array
   * from the browser — the same shape of bug the audit found in joinSession,
   * where two saves at once meant one was silently erased and a crafted client
   * could rewrite every amount in the split.
   */
  const confirmMutation = useMutationOptimistic(
    async ({ participantId, action }) => {
      const res = await invoke("confirmPayment", {
        session_id: sessionId,
        participant_id: participantId,
        host_key: getHostKey(sessionId),
        action,
      });
      return res.data?.session;
    },
    {
      onOptimisticState: () => session,
      onRollback: (snapshot) => {
        setSession(snapshot);
        toast({ description: t("Could not save that — check your connection and try again.") });
      },
      onSuccess: (updated) => { if (updated) setSession(updated); },
    }
  );

  const handleShareBillTap = async () => {
    const shareData = {
      title: t("BillTap — Split bills the fair way"),
      text: t("Just split a restaurant bill with BillTap — everyone paid exactly what they ordered. Try it free:"),
      url: "https://billtap.app",
    };
    if (navigator.share) {
      await navigator.share(shareData);
    } else {
      await navigator.clipboard.writeText("https://billtap.app");
      toast({ description: t("Link copied — share billtap.app with your friends") });
    }
  };

  const confirmPaid = (participantId) => confirmMutation.mutate({ participantId, action: "confirm" });
  const undoPaid = (participantId) => confirmMutation.mutate({ participantId, action: "undo" });
  /**
   * Everyone who has said they sent it, in one tap.
   *
   * The host has just read their Venmo or Zelle feed and seen four payments
   * land. Making them come back and match four names to four buttons is where
   * a table of six loses someone. This settles exactly the diners showing as
   * "sent" — never the ones who have claimed items and sent nothing.
   */
  const confirmAllReported = () => confirmMutation.mutate({ action: "confirm_reported" });

  if (loading) return (
    <div className="min-h-screen bg-background">
      <AppHeader title="" />
      <ReceiptDetailSkeleton />
    </div>
  );
  if (!session) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">{t("Session not found.")}</div>;

  const participants  = session.participants || [];
  const items         = session.items || [];
  const paid          = participants.filter(p => p.payment_status === "paid").length;
  const awaiting      = participants.filter(p => p.payment_status === "pending_verification").length;
  // What the one-tap confirm would settle. Shown on the button, because "got
  // everyone's" is a claim about money and the host should see the number
  // before agreeing to it.
  const awaitingTotal = participants
    .filter(p => p.payment_status === "pending_verification")
    .reduce((s, p) => s + (p.amount_owed || 0), 0);
  const total         = participants.length;
  const claimedCount  = items.filter(i => (i.claimed_by || []).length > 0).length;
  const allPaid       = participants.length > 0 && participants.every(p => p.payment_status === "paid");
  const paidPct       = total > 0 ? Math.round((paid / total) * 100) : 0;

  // Money in versus money owed. The counts say how many people are settled;
  // this says whether the bill is. They can disagree — someone confirmed at $26
  // whose share later grew is one person "paid" and still short — and when they
  // do, the host should see it rather than a reassuring 5 of 5.
  // One summary for every host screen (shared/settlement.js), so this one and
  // the QR screen cannot disagree about the same bill.
  const money     = settlementSummary(session);
  const collected = money.collected;
  const billTotal = money.total;
  const shortfall = money.remaining;

  // Who has not even said they sent it. "Sent, waiting for you" is the host's
  // move (confirm it), not theirs, so they are not nudged.
  const unpaid = participants.filter(p => p.payment_status !== "paid" && p.payment_status !== "pending_verification" && (p.amount_owed || 0) > 0);

  /**
   * Step 5 for the host: one message for the table's group chat listing who
   * still has to pay and how much, with the link back to the bill. BillTap
   * has no one's phone number and sends nothing itself; the host's own share
   * sheet does, so it reaches whoever they choose.
   */
  const nudgeUnpaid = async () => {
    const who = unpaid.map(p => `${p.name} $${(p.amount_owed || 0).toFixed(2)}`).join(", ");
    const text = t("Still to pay for {title}: {who}", { title: session.title || t("Receipt"), who });
    const url = claimUrl(window.location.origin, sessionId);
    if (navigator.share) {
      try { await navigator.share({ text, url }); return; } catch (e) { if (e?.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast({ description: t("Copied — paste it in your group chat.") });
    } catch {
      toast({ description: t("Could not copy. Share the bill's QR code instead.") });
    }
  };

  const getName = (pid) => {
    const p = participants.find(x => x.participant_id === pid);
    return p ? p.name : "?";
  };

  // The host's headline: what is still out there, and whose it is. The same
  // two buckets the money breakdown below calls "Sent, check it arrived" and
  // "Not paid yet", added together — so the big number and the small ones
  // can never disagree.
  const stillOut = Math.round((money.unpaid + money.waiting) * 100) / 100;
  const stillOwing = participants.filter(p => p.payment_status !== "paid" && (p.amount_owed || 0) > 0);

  const rightAction = isHost ? (
    <button
      onClick={() => navigate(sessionPath('/session-host', sessionId))}
      className="w-11 h-11 flex items-center justify-center rounded-xl text-ink active:bg-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t("Show QR code")}
    >
      <QrCode className="w-5 h-5" aria-hidden="true" />
    </button>
  ) : null;

  return (
    <div className="min-h-screen bg-background pb-8">
      <AppHeader title={session.title || t("Bill Details")} backTo="/dashboard" rightAction={rightAction} />

      {/* Hero Summary. BillTap 2.0 (Figma "07 · Host settle-up"): flat paper,
          no glow, so the green of confirmed money is the loudest thing here. */}
      <div className="px-5 pt-5 pb-5">
        <div className="max-w-2xl mx-auto">
          {/* All Settled Banner. Gated on the money adding up as well as the
              rows being ticked — a celebration over a short bill is worse than
              no celebration. */}
          {allPaid && shortfall <= 0.01 && (
            <div className="mb-4 space-y-3">
              <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-success-muted border border-success/20">
                <PartyPopper className="w-5 h-5 text-success-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="font-bold text-success-muted-foreground text-sm">{t("All Settled! 🎉")}</p>
                  <p className="text-xs text-ink-2">{t("Everyone has paid their share")}</p>
                </div>
              </div>
              <Button
                onClick={handleShareBillTap}
                variant="outline"
                className="w-full border-card-edge bg-card-fill text-ink hover:bg-secondary rounded-xl h-12 font-semibold"
              >
                <Share2 className="w-4 h-4 mr-2" aria-hidden="true" />
                {t("Share BillTap with friends")}
              </Button>
            </div>
          )}

          {/*
            "You're owed" first, the way every money app opens: one number the
            host is carrying, and the faces of who it is waiting on. Host only —
            a guest looking at the bill is not owed anything.
          */}
          {isHost && stillOut > 0.009 && (
            <div className="mb-5 rounded-2xl p-5 bg-card-fill border border-card-edge shadow-surface" data-testid="still-owed">
              {/* The design's two numbers: what has come back, and what is still
                  out. "Confirmed" means the host said so, never that a diner
                  tapped "sent". */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("Confirmed")}</p>
                  <p className="mono text-3xl font-bold tabular-nums text-success-muted-foreground mt-1">${collected.toFixed(2)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">{t("Still owed to you")}</p>
                  <p key={stillOut.toFixed(2)} className="mono text-3xl font-bold tabular-nums text-notice-ink mt-1 animate-value-tick">${stillOut.toFixed(2)}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-end gap-3 flex-wrap">
                {stillOwing.length > 0 && (
                  <AvatarStack
                    people={stillOwing.map(p => ({ id: p.participant_id, name: p.name }))}
                    size={32}
                    max={5}
                    label={t("Waiting on {names}", { names: stillOwing.map(p => p.name).join(", ") })}
                  />
                )}
              </div>
              {money.waiting > 0.009 && (
                <p className="mt-2 text-sm text-notice-ink">
                  {t("${amount} of it says it's on the way — check it arrived.", { amount: money.waiting.toFixed(2) })}
                </p>
              )}
            </div>
          )}

          <div className="flex items-start justify-between mb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-3 text-ink-2 text-sm flex-wrap">
                <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" aria-hidden="true" />{" "}{t("{total} people", { total: total })}</span>
                <span className="flex items-center gap-1"><Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="mono text-ink font-bold tabular-nums">${(session.total_amount || 0).toFixed(2)}</span>
                </span>
              </div>
              <div className="flex items-center gap-3 text-sm flex-wrap">
                {/* "Confirmed", not "paid". The difference is the whole point of
                    this screen: a diner saying they sent money and the money
                    having arrived are two different facts, and only the second
                    one settles a bill. */}
                <span className="text-success-muted-foreground font-semibold">{t("{paid}/{total} confirmed", { paid: paid, total: total })}</span>
                {awaiting > 0 && (
                  <span className="text-notice-ink font-semibold">{t("{awaiting} waiting on you", { awaiting: awaiting })}</span>
                )}
                <span className="text-ink-2">{t("{claimedCount}/{length} items claimed", { claimedCount: claimedCount, length: items.length })}</span>
              </div>
            </div>
            <span className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs font-bold ${session.status === "completed" ? "bg-success-muted text-success-muted-foreground border border-success/20" : "bg-card-fill text-ink-2 border border-card-edge"}`}>
              {sessionStatusLabel(session.status)}
            </span>
          </div>

          {/* Money in, against the bill. The counts above say how many people
              are settled; this says whether the bill is, which is the number
              the host is actually carrying. */}
          <div>
            <div className="flex justify-between text-sm text-ink-2 mb-1">
              <span>
                {tx("{collected} of {total} collected", { collected: <span className="mono text-ink font-semibold tabular-nums">${collected.toFixed(2)}</span>, total: <span className="mono tabular-nums">${billTotal.toFixed(2)}</span> })}
              </span>
              <span className="font-semibold">{paidPct}%</span>
            </div>
            <div role="progressbar" aria-valuenow={paid} aria-valuemin={0} aria-valuemax={total} aria-label={t("{paid} of {total} payments confirmed", { paid, total })} className="w-full bg-secondary rounded-full h-2">
              <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${paidPct}%` }} />
            </div>
            {/* Where every dollar of the bill stands. The four add up to the
                total, so nothing the host is carrying can hide between them. */}
            {participants.length > 0 && (
              <dl className="grid grid-cols-2 gap-2 mt-3 text-xs" data-testid="money-breakdown">
                <div className="rounded-xl px-3 py-2 bg-card-fill border border-card-edge">
                  <dt className="text-ink-2">{t("Back to you")}</dt>
                  <dd className="mono text-success-muted-foreground font-bold text-base tabular-nums">${money.collected.toFixed(2)}</dd>
                </div>
                <div className="rounded-xl px-3 py-2 bg-card-fill border border-card-edge">
                  <dt className="text-ink-2">{t("Sent, check it arrived")}</dt>
                  <dd className="mono text-notice-ink font-bold text-base tabular-nums">${money.waiting.toFixed(2)}</dd>
                </div>
                <div className="rounded-xl px-3 py-2 bg-card-fill border border-card-edge">
                  <dt className="text-ink-2">{t("Not paid yet")}</dt>
                  <dd className="mono text-ink font-bold text-base tabular-nums">${money.unpaid.toFixed(2)}</dd>
                </div>
                <div className="rounded-xl px-3 py-2 bg-card-fill border border-card-edge">
                  <dt className="text-ink-2">{t("Nobody has claimed")}</dt>
                  <dd className={`mono font-semibold text-base tabular-nums ${money.unclaimed > 0.01 ? "text-error-ink" : "text-ink-2"}`}>${money.unclaimed.toFixed(2)}</dd>
                </div>
              </dl>
            )}
            {isHost && money.unclaimed > 0.01 && (
              <p className="text-sm text-error-ink mt-2">
                {money.unclaimedItems === 1
                  ? t("1 item has not been claimed by anyone. Unless someone claims it, that {amount} stays with you.", { amount: `$${money.unclaimed.toFixed(2)}` })
                  : t("{n} items have not been claimed by anyone. Unless someone claims them, that {amount} stays with you.", { n: money.unclaimedItems, amount: `$${money.unclaimed.toFixed(2)}` })}
              </p>
            )}

            {/* Everyone ticked off and the bill still not covered. It happens
                when a diner claims more after being confirmed, and it is the
                one case where the tally would otherwise lie to the host. */}
            {isHost && allPaid && shortfall > 0.01 && (
              <p className="text-sm text-notice-ink mt-2">
                {t("Everyone is confirmed, but ${value} of the bill is still uncovered.", { value: shortfall.toFixed(2) })}
              </p>
            )}

            {/*
              The one tap that replaces four.

              Only the diners who have themselves tapped "I've sent it" — so
              this stays an agreement between two people rather than a host
              marking the table settled. The amount is on the button because
              the host is asserting they received it.
            */}
            {isHost && awaiting > 0 && (
              <Button
                onClick={confirmAllReported}
                disabled={confirmMutation.isPending}
                aria-label={t("Got all {awaiting} payments totalling ${amount} — confirm them", { awaiting, amount: awaitingTotal.toFixed(2) })}
                className="w-full h-12 mt-3 text-sm font-semibold bg-ink hover:bg-ink/90 text-white rounded-xl"
              >
                <CheckCircle2 className="w-4 h-4 mr-2" aria-hidden="true" />
                {t("Got all {awaiting} — ${value}", { awaiting: awaiting, value: awaitingTotal.toFixed(2) })}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-5 py-5 space-y-4">

        {/* Receipt image */}
        {session.image_url && (
          <div className="rounded-2xl overflow-hidden border border-card-edge">
            <img src={session.image_url} alt={t("Receipt for {title}", { title: session.title })} loading="lazy" decoding="async" className="w-full max-h-64 object-contain bg-muted" />
          </div>
        )}

        {/* Items */}
        {items.length > 0 && (
          <div className="rounded-2xl overflow-hidden bg-card-fill border border-card-edge shadow-surface">
            <div className="px-5 pt-4 pb-2">
              <h2 className="font-display text-lg font-bold text-ink">{t("Items")}</h2>
            </div>
            <div className="px-5 pb-5 space-y-2">
              {items.map((item, i) => {
                const claimed = item.claimed_by || [];
                return (
                  <div key={i} className="flex justify-between text-sm items-start py-1">
                    <div className="min-w-0">
                      <span className="text-ink font-medium">{item.quantity > 1 ? `${item.quantity}× ` : ""}{item.name}</span>
                      {claimed.length > 0 && (
                        <div className="flex items-center gap-1.5 mt-1 min-w-0">
                          <span aria-hidden="true" className="inline-flex shrink-0">
                            <AvatarStack people={claimed.map(pid => ({ id: pid, name: getName(pid) }))} size={20} max={4} />
                          </span>
                          <span className="text-xs text-ink-2 truncate">{claimed.map(getName).join(", ")}</span>
                        </div>
                      )}
                    </div>
                    <span className="mono font-semibold text-ink shrink-0 ml-4 tabular-nums">${(item.price * (item.quantity || 1)).toFixed(2)}</span>
                  </div>
                );
              })}
              {session.tax > 0 && (
                <div className="flex justify-between text-sm text-ink-2 pt-2 border-t border-card-edge">
                  <span>{t("Tax")}</span><span className="mono tabular-nums">${session.tax.toFixed(2)}</span>
                </div>
              )}
              {session.tip > 0 && (
                <div className="flex justify-between text-sm text-ink-2">
                  <span>{t("Tip")}</span><span className="mono tabular-nums">${session.tip.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base text-ink pt-2 border-t border-card-edge">
                <span>{t("Total")}</span><span className="mono text-ink tabular-nums">${(session.total_amount || 0).toFixed(2)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Participants */}
        <div className="rounded-2xl overflow-hidden bg-card-fill border border-card-edge shadow-surface">
          <div className="px-5 pt-4 pb-2">
            <h2 className="font-display text-lg font-bold text-ink">{t("Who owes what")}</h2>
          </div>
          {isHost && unpaid.length > 0 && (
            <div className="px-5 pb-3">
              <Button variant="outline" onClick={nudgeUnpaid} className="w-full h-12 rounded-xl font-semibold border-card-edge bg-card-fill text-ink" data-testid="nudge">
                <BellRing className="w-4 h-4 mr-2" aria-hidden="true" />
                {unpaid.length === 1
                  ? t("Nudge {name}", { name: unpaid[0].name })
                  : t("Nudge the {n} who haven't paid", { n: unpaid.length })}
              </Button>
            </div>
          )}
          <div className="px-5 pb-5 space-y-3">
            {participants.length === 0 ? (
              <p className="text-ink-2 text-sm text-center py-4">{t("No one has joined yet. Share the QR code!")}</p>
            ) : participants.map((p) => {
              const state = PAYMENT_STATE[p.payment_status] || PAYMENT_STATE.unpaid;
              const settled = p.payment_status === "paid";
              // What they were confirmed for, against what they owe now. These
              // part company when someone claims more after being confirmed,
              // and the host is the only person who can put that right.
              const owes = p.amount_owed || 0;
              const drift = settled && p.paid_amount != null
                ? Math.round((owes - p.paid_amount) * 100) / 100
                : 0;

              return (
                <div
                  key={p.participant_id}
                  // Says they sent it: the design's amber row, because the
                  // next move is the host's.
                  className={`p-4 rounded-xl space-y-3 border ${p.payment_status === "pending_verification" ? "bg-warning-muted border-warning/25" : "bg-card-fill border-card-edge"}`}
                >
                  {/* Wraps instead of squeezing: with large text (200%, phase 6
                      sweep) the badge pushed the name and amount down to a few
                      pixels wide. Now the badge drops under them. */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-44 flex items-start gap-3">
                      <Avatar id={p.participant_id} name={p.name} size={40} />
                      <div className="min-w-0 flex-1">
                      <div className="font-semibold text-ink break-words">{p.name}</div>
                      <div className="mono text-ink font-bold text-xl mt-0.5 tabular-nums">
                        ${(settled ? (p.paid_amount ?? owes) : owes).toFixed(2)}
                      </div>
                      {drift > 0 && (
                        <p className="text-xs text-warning-muted-foreground mt-1">
                          {t("Claimed ${value} more after paying — still owes it.", { value: drift.toFixed(2) })}
                        </p>
                      )}
                      </div>
                    </div>
                    <Badge className={state.cls}>
                      {settled
                        ? <><CheckCircle2 className="w-3 h-3 mr-1" aria-hidden="true" />{state.label}</>
                        : <><Clock className="w-3 h-3 mr-1" aria-hidden="true" />{state.label}</>}
                    </Badge>
                  </div>

                  {/*
                    The accessible name has to start with the words on the
                    button. Someone driving the phone by voice says what they
                    can see — "got twenty one forty from Alice" — and if the
                    aria-label reads "Confirm Alice paid $21.40" instead, the
                    command matches nothing (WCAG 2.5.3, Label in Name).
                  */}
                  {isHost && (
                    settled ? (
                      <Button
                        variant="outline"
                        onClick={() => undoPaid(p.participant_id)}
                        data-no-constraint
                        className="w-full h-auto min-h-11 py-2 whitespace-normal text-sm rounded-xl border-card-edge bg-card-fill text-ink-2"
                      >
                        {t("Undo — {name} has not paid", { name: p.name })}
                      </Button>
                    ) : (
                      <Button
                        onClick={() => confirmPaid(p.participant_id)}
                        aria-label={t("Got ${amount} from {name} — confirm this payment", { amount: owes.toFixed(2), name: p.name })}
                        data-no-constraint
                        // Gold only where the diner says it is sent: that row is the
                        // host's move. Everyone else gets a quiet button, so a
                        // table of six is not six gold bars.
                        className={`w-full h-auto min-h-12 py-2 whitespace-normal text-sm font-semibold rounded-xl ${p.payment_status === "pending_verification" ? "bg-primary hover:bg-primary/90 text-primary-foreground shadow-surface" : "bg-card-fill hover:bg-secondary text-ink border border-card-edge"}`}
                      >
                        <CheckCircle2 className="w-4 h-4 mr-2" aria-hidden="true" />
                        {t("Got ${value} from {name}", { value: owes.toFixed(2), name: p.name })}
                      </Button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {isHost && participants.length > 0 && (
          <div className="rounded-2xl p-5 space-y-3 bg-card-fill border border-card-edge">
            <div>
              <h2 className="font-display text-base font-bold text-ink">{t("Same people next week?")}</h2>
              <p className="text-sm text-ink-2 mt-1">{t("Put this bill on a running tab with them and settle up once, instead of after every meal.")}</p>
            </div>
            <Button variant="outline" onClick={() => setAddToGroup(true)} className="w-full h-12 rounded-xl font-semibold border-card-edge bg-card-fill text-ink">
              {t("Add this bill to a group")}
            </Button>
          </div>
        )}
      </div>
      {addToGroup && (
        <Suspense fallback={null}>
          <AddToGroupSheet open={addToGroup} onClose={() => setAddToGroup(false)} session={session} />
        </Suspense>
      )}
    </div>
  );
}