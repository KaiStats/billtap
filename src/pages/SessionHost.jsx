import { useState, useEffect, useCallback, memo, useRef } from "react";
import { invoke } from "@/api/functions";
import { useNavigate } from "react-router";
import { getHostKey } from "@/lib/hostKey";
import { useLiveSplit } from "@/hooks/useLiveSplit";
import { settlementSummary } from "../../shared/settlement.js";
import { QRCodeSVG } from "qrcode.react";
import confetti from "canvas-confetti";
import { Copy, Check, Users, ArrowRight, MessageSquare, Mail, Share2, DollarSign, Settings } from "lucide-react";
import AvatarStack from "@/components/diner/AvatarStack";
import Money from "@/components/ui/money";
import { tableFairness } from '@/lib/fairness';
import { shareCardLines, drawShareCard, shareCardImage } from '@/lib/shareCard';
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import CustomSplitConfig from "@/components/CustomSplitConfig";
import { sessionPath, claimUrl as sessionClaimUrl } from '@/lib/sessionLinks';
import { PAYMENT_METHODS, HANDLE_PROMPT, methodName, normalizeHandle } from '../../shared/payment-apps.js';
import { t } from "../../shared/i18n.js";
import { tx } from "@/lib/tx";

function SessionHostComponent() {
  const navigate = useNavigate();

  /**
   * No sign-in gate.
   *
   * This screen used to bounce anyone unauthenticated to the landing page,
   * which meant the host of a table-tent split could never see it — and this is
   * where the QR code lives. They had made a split that nobody could be invited
   * to join, and no way to enter the Venmo handle everyone was meant to pay.
   *
   * Being the host is proven by the secret minted at creation, not by having an
   * account: every read and write below carries it, and the Worker answers 403
   * without it. See src/lib/hostKey.js.
   */
  const [session, setSession] = useState(null);
  /**
   * How full this split may get, from the endpoint that does the refusing.
   *
   * The eleventh guest already sees why they were turned away, and they are the
   * wrong person to show an upsell to — they cannot upgrade anything, they are
   * somebody's friend at dinner. This screen belongs to the person who can.
   */
  const [party, setParty] = useState(null);
  const [copied, setCopied] = useState(false);
  const [showPaymentSetup, setShowPaymentSetup] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentHandle, setPaymentHandle] = useState("");
  const [qrToken, setQrToken] = useState(null);
  const [showSplitConfig, setShowSplitConfig] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [customSplitData, setCustomSplitData] = useState(null);
  const [allPaidCelebrated, setAllPaidCelebrated] = useState(false);
  const [showSummaryCard, setShowSummaryCard] = useState(false);
  const celebratedRef = useRef(false);
  const qrTokenExpiryRef = useRef(null);

  const sessionId = new URLSearchParams(window.location.search).get("id");
  const participants = session?.participants || [];
  const totalItems = (session?.items || []).length;
  const claimedItems = (session?.items || []).filter(i => (i.claimed_by || []).length > 0).length;

  // Generate a fresh signed QR token (refreshes every 25 min)
  const refreshQrToken = useCallback(async () => {
    if (!sessionId) return;
    const res = await invoke("generateQRSignature", {
      session_id: sessionId,
      host_key: getHostKey(sessionId),
    });
    if (res.data?.qr_token) {
      setQrToken(res.data.qr_token);
      const expiry = Date.now() + 25 * 60 * 1000; // refresh before 30-min expiry
      /**
       * A ref, and only a ref.
       *
       * The refresh interval below reads this to check freshness without
       * taking a dependency on a value this function sets — which is what
       * made the effect re-run and re-fire itself. It was mirrored into state
       * as well, and nothing ever read that state: it bought a re-render
       * every twenty-five minutes and changed nothing on screen.
       */
      qrTokenExpiryRef.current = expiry;
    }
  }, [sessionId]);

  // Both encoded. The token is already base64url from b64url() in the Worker,
  // but a link builder that encodes one parameter and not the other is a link
  // builder somebody will extend wrongly. See src/lib/sessionLinks.js.
  const claimUrl = qrToken
    ? `${window.location.origin}/claim?${new URLSearchParams({ token: qrToken })}`
    : sessionClaimUrl(window.location.origin, sessionId);

  const fetchSession = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await invoke("getSessionAsHost", {
        session_id: sessionId,
        host_key: getHostKey(sessionId),
      });
      if (res.data?.session) {
        setSession(res.data.session);
        // Only the host view carries this. The scoped read below is what a
        // guest holding the link gets, and it says nothing about plans.
        setParty(res.data.party || null);
        return;
      }
    } catch {
      // Not the host, or the key is gone. Fall through to the scoped read that
      // anyone holding the link may make.
    }
    try {
      const res = await invoke("getSplitStatus", { session_id: sessionId });
      if (res.data?.session) setSession(res.data.session);
    } catch {
      // Nothing to show, and nothing useful to say about it here — the host
      // screen already renders its own empty state.
    }
  }, [sessionId]);

  useEffect(() => { fetchSession(); }, [fetchSession]);

  // Generate a signed QR token on mount, then refresh it shortly before expiry.
  //
  // qrTokenExpiry must NOT be a dependency here. refreshQrToken sets it, so
  // listing it meant: effect runs, mints a token, sets expiry, effect re-runs
  // because expiry changed, mints another token, and so on for as long as the
  // host page stayed open. Every iteration is a generateQRSignature invocation,
  // and the host page is the one people leave open on the table all evening.
  //
  // The interval reads the expiry from a ref instead, which is exactly the case
  // refs exist for: state the callback needs to see but must not re-subscribe
  // to.
  useEffect(() => {
    refreshQrToken();
    const interval = setInterval(() => {
      const expiry = qrTokenExpiryRef.current;
      if (!expiry || Date.now() > expiry) refreshQrToken();
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [refreshQrToken]);

  // Watching the table fill up: guests joining, items being claimed, payments
  // landing. Reads as the host, so the amounts are the real ones.
  useLiveSplit(sessionId, { hostKey: getHostKey(sessionId), onUpdate: setSession });

  // Celebrate when the host has confirmed every payment.
  //
  // This used to fire on pending_verification too — the state a diner reaches
  // by tapping "I've sent payment", which is an assertion, not an arrival. So
  // the confetti went off when everyone *said* they had paid, and the host was
  // told the bill was settled before a single transfer had been checked. On the
  // receipt screen the same table read 0 of 5. Only one of those was true.
  useEffect(() => {
    if (!session || celebratedRef.current) return;
    const ps = session.participants || [];
    if (ps.length > 0 && ps.every(p => p.payment_status === "paid")) {
      celebratedRef.current = true;
      setAllPaidCelebrated(true);
      if (navigator.vibrate) navigator.vibrate([50, 50, 100]);
      confetti({ particleCount: 120, spread: 80, origin: { y: 0.5 }, colors: ['#f0b429', '#4c8dff', '#8b6cf6', '#ff7eb6', '#ff9f43', '#1f9d57'] });
      setTimeout(() => confetti({ particleCount: 60, spread: 100, origin: { y: 0.3 } }), 400);
    }
  }, [session]);

  const copyLink = () => {
    navigator.clipboard.writeText(claimUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareViaText = () => {
    const msg = encodeURIComponent(t("Join me to split the bill on BillTap!\n{claimUrl}", { claimUrl }));
    window.location.href = `sms:?body=${msg}`;
  };

  const shareViaEmail = () => {
    const subject = encodeURIComponent(t("Split our bill with BillTap"));
    const body = encodeURIComponent(t("Hey! Join me to claim your items:\n{claimUrl}", { claimUrl }));
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  const shareNative = async () => {
    if (navigator.share) {
      await navigator.share({ title: t("Split bill with BillTap"), text: t("Join me to claim your items!"), url: claimUrl });
    } else {
      copyLink();
    }
  };

  /**
   * The finished split, as a picture.
   *
   * This used to share `summaryText` — three lines of plain text, offered
   * underneath a card that was already designed and already on screen. The
   * picture existed and was discarded at the exact moment of sharing.
   *
   * The headline is the table's fairness number rather than the total, because
   * "$284 split six ways" is a receipt and "$47 went back to the people who
   * did not order the wine" is a story. When there is no such number — a table
   * where everybody ordered much the same — the card says so instead of
   * inventing one. See src/lib/fairness.js and src/lib/shareCard.js.
   */
  const shareSummaryCard = async () => {
    const rows = session?.participants || [];
    const minutes = session?.created_date
      ? Math.max(1, Math.round((Date.now() - new Date(session.created_date).getTime()) / 60000))
      : null;
    const fairness = tableFairness({
      totalAmount: session?.total_amount,
      participants: rows,
      splitMode: session?.split_mode,
    });

    const lines = shareCardLines({
      title: session?.title,
      people: rows.length,
      total: session?.total_amount,
      minutes,
      fairness,
    });
    const blob = await drawShareCard(lines);
    await shareCardImage({
      blob,
      text: fairness
        ? t("Split dinner with BillTap — ${amount} went back to the people who actually ordered it.", { amount: fairness.moved.toFixed(2) })
        : t("Split dinner with BillTap — {length} people, everyone paid their own way.", { length: rows.length }),
    });
  };

  const saveSettings = (changes) =>
    invoke("updateSplitSettings", {
      session_id: sessionId,
      host_key: getHostKey(sessionId),
      ...changes,
    });

  const startClaiming = async () => {
    await saveSettings({ status: "claiming" });
    // To the claim screen, because the host is at the table eating too. From
    // there they can reach the who-has-paid screen. It used to go straight to
    // /receipt-detail with ?host=1, a flag that meant nothing to the server.
    navigate(sessionPath('/claim', sessionId));
  };

  const savePaymentInfo = async () => {
    // Nothing typed is a skip. A handle typed with no app picked is not: it
    // used to close the sheet as if it had saved, and the table found out at
    // the Pay button.
    if (!paymentHandle.trim()) { setShowPaymentSetup(false); return; }
    if (!paymentMethod) { setSaveError(t("Pick Venmo, Cash App, Zelle or PayPal.")); return; }
    // The same check the server makes, so a wrong shape is caught before the
    // round trip. The server's answer is still the one that counts.
    const checked = normalizeHandle(paymentMethod, paymentHandle);
    if ('error' in checked) { setSaveError(checked.error); return; }
    try {
      const res = await saveSettings({
        host_payment_info: { method: paymentMethod, handle: paymentHandle.trim() },
      });
      if (res.data?.session) setSession(res.data.session);
      setShowPaymentSetup(false);
    } catch (err) {
      // This is the one setting the whole table depends on — without it the
      // claim screen has nowhere to send anyone's money. Failing quietly here
      // would look like it saved.
      setSaveError(err?.message || "Could not save that. Check your connection and try again.");
    }
  };

  const saveCustomSplit = async () => {
    if (!customSplitData?.isValid || !customSplitData.finalAmounts) return;
    try {
      // Amounts only. The server applies them to the stored participants and
      // refuses a set that does not add up to the bill, rather than trusting a
      // participants array assembled in the browser.
      const res = await saveSettings({ custom_amounts: customSplitData.finalAmounts });
      if (res.data?.session) setSession(res.data.session);
      setShowSplitConfig(false);
    } catch (err) {
      setSaveError(err?.message || "Could not save those amounts.");
    }
  };

  const handleStartClaimingClick = () => {
    if (!session.host_payment_info) setShowPaymentSetup(true);
    else startClaiming();
  };

  if (!sessionId) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div><p className="text-lg font-semibold">{t("No session found")}</p><p className="text-sm mt-1">{t("Please create a new split first.")}</p></div>
    </div>
  );

  if (!session) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground" role="status" aria-live="polite" aria-busy="true">

      <div className="text-center flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-4 border-brand/20 border-t-brand rounded-full animate-spin" aria-hidden="true" />
        <span aria-hidden="true">{t("Loading session…")}</span>
      </div>
    </div>
  );



  return (
    <div
      className="min-h-screen flex items-center justify-center p-5 relative overflow-hidden"
      style={{ background: 'linear-gradient(165deg, hsl(var(--background)) 0%, hsl(var(--card)) 55%, hsl(var(--background)) 100%)' }}
    >
      {/* Glow blobs */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div style={{ position:'absolute', top:'-10%', left:'-15%', width:'60vw', height:'60vw', maxWidth:400, maxHeight:400, borderRadius:'50%', background:'radial-gradient(circle, hsl(var(--primary) / 0.35) 0%, transparent 70%)', filter:'blur(60px)' }} />
        <div style={{ position:'absolute', bottom:'-10%', right:'-15%', width:'55vw', height:'55vw', maxWidth:350, maxHeight:350, borderRadius:'50%', background:'radial-gradient(circle, hsl(var(--primary) / 0.28) 0%, transparent 70%)', filter:'blur(60px)' }} />
      </div>

      <div className="relative z-10 max-w-sm w-full space-y-5">
        {/* Header */}
        <div className="text-center">
          {/* BillTap 2.0: a gold seal, not a party emoji — this is the screen
              held up to a whole table, and it should read as done-and-correct. */}
          <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-glow" aria-hidden="true">
            <Check className="size-6" strokeWidth={3} />
          </span>
          <h1 className="text-2xl font-black text-ink tracking-tight">{t("Your bill is ready!")}</h1>
          <p className="text-ink-2 mt-1 text-sm">{session.title} ·{' '}
            <Money value={session.total_amount || 0} size="sm" className="font-bold" />
          </p>
        </div>

        {/* Main card */}
        <div
          className="rounded-3xl p-6 space-y-5 bg-card-fill border border-card-edge shadow-surface"
        >
          {/* Payment Setup Modal */}
          {showPaymentSetup && (
            <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50" onClick={() => setShowPaymentSetup(false)}>
              <Card className="w-full max-w-sm rounded-2xl" onClick={e => e.stopPropagation()}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <DollarSign className="w-5 h-5" />{" "}{t("How should guests pay you?")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    {PAYMENT_METHODS.map(m => (
                      <Button key={m} variant={paymentMethod === m ? "default" : "outline"} aria-pressed={paymentMethod === m} onClick={() => { setPaymentMethod(m); setSaveError(null); }} className={paymentMethod === m ? "bg-brand hover:bg-brand/90" : ""}>
                        {methodName(m)}
                      </Button>
                    ))}
                  </div>
                  <div>
                    <label htmlFor="payment-handle" className="text-xs text-muted-foreground mb-1 block">{(HANDLE_PROMPT[paymentMethod] || HANDLE_PROMPT.venmo).label}</label>
                    <Input id="payment-handle" value={paymentHandle} onChange={e => { setPaymentHandle(e.target.value); setSaveError(null); }} placeholder={(HANDLE_PROMPT[paymentMethod] || HANDLE_PROMPT.venmo).placeholder} inputMode={paymentMethod === "zelle" ? "email" : "text"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="rounded-xl" autoFocus />
                  </div>
                  {saveError && (
                    <p role="alert" className="text-sm text-danger-muted-foreground bg-danger-muted rounded-xl px-3 py-2">
                      {t(saveError)}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button onClick={savePaymentInfo} className="flex-1 bg-brand hover:bg-brand/90">{t("Continue")}</Button>
                    <Button variant="outline" onClick={() => setShowPaymentSetup(false)}>{t("Skip")}</Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Custom Split Configuration Modal */}
          {showSplitConfig && (
            <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto" onClick={() => setShowSplitConfig(false)}>
              <Card className="w-full max-w-lg rounded-2xl my-8" onClick={e => e.stopPropagation()}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Settings className="w-5 h-5" />{" "}{t("Configure Custom Split")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 max-h-[70vh] overflow-y-auto">
                  {participants.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <p className="font-semibold mb-2">{t("No guests yet")}</p>
                      <p className="text-sm">{t("Share the QR code first, then configure custom splits after guests join.")}</p>
                    </div>
                  ) : (
                    <>
                      <CustomSplitConfig
                        participants={participants}
                        totalAmount={session.total_amount || 0}
                        onChange={setCustomSplitData}
                      />
                      <div className="flex gap-2 pt-2">
                        <Button 
                          onClick={saveCustomSplit} 
                          disabled={!customSplitData?.isValid}
                          className="flex-1 bg-brand hover:bg-brand/90"
                        >
                          {t("Save Split")}
                        </Button>
                        <Button variant="outline" onClick={() => setShowSplitConfig(false)}>{t("Cancel")}</Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/*
            Where the money actually goes — asked before the QR, not after.

            ── What this fixes ────────────────────────────────────────────────

            The payment handle was only ever requested from
            handleStartClaimingClick, behind the "Claim My Items" button. A host
            who does the obvious thing -- show the QR, let the table scan --
            never saw it.

            So guests claimed their items, tapped "Pay $52.44", and were told
            "ask the host how they want to be paid". Then the split marked them
            as sent anyway, and the host got a confirmed list describing money
            that had never moved. The one thing the product exists to finish was
            the one thing it did not.

            Above the QR because that is the order the host works in: this
            screen exists to be held up to a table, and anything below the code
            is read after everyone has already scanned.

            A nudge and not a wall. A host who wants to share the code first, or
            who is collecting cash, must not be blocked by us -- the split still
            works without a handle, it just cannot tell anyone where to send
            money. See how the guest handles its absence in src/pages/Claim.jsx.
          */}
          {!session.host_payment_info && (
            <button
              type="button"
              onClick={() => setShowPaymentSetup(true)}
              className="w-full text-left rounded-2xl p-4 flex items-start gap-3 transition active:scale-[0.99] bg-warning-muted border border-notice-ink/30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <DollarSign className="w-5 h-5 shrink-0 mt-0.5 text-notice-ink" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-sm text-ink">
                  {t("Guests can't pay you yet")}
                </span>
                <span className="block text-xs mt-1 text-ink-2">
                  {t("Add your Venmo, Cash App, Zelle or PayPal so everyone knows where to send it.")}
                </span>
              </span>
              <span className="text-xs font-semibold shrink-0 mt-0.5 text-notice-ink">{t("Add →")}</span>
            </button>
          )}

          {/* QR Code */}
          <div className="flex flex-col items-center gap-3">
            <div className="bg-white p-4 rounded-2xl shadow-xl" role="img" aria-label={t("QR code to join: {title}", { title: session.title })}>
              <QRCodeSVG value={claimUrl} size={200} fgColor="#0a1120" level="H" includeMargin={false} title={t("QR code that opens this bill")} />
            </div>
            <p className="text-ink-2 font-medium text-sm text-center">{t("Have everyone at the table scan this")}</p>
          </div>

          {/* Link */}
          <div className="flex gap-2 items-center rounded-xl py-2 pl-3 pr-2 bg-secondary border border-card-edge">
            <span className="text-xs text-ink-2 font-mono flex-1 truncate">{claimUrl}</span>
            <Button size="sm" variant="outline" onClick={copyLink} className="rounded-lg shrink-0 h-9 px-3 bg-card">
              {copied
                ? <><Check className="w-3.5 h-3.5 text-owed" aria-hidden="true" /><span className="text-xs text-owed">{t("Copied!")}</span></>
                : <><Copy className="w-3.5 h-3.5" aria-hidden="true" /><span className="text-xs">{t("Copy")}</span></>}
            </Button>
          </div>

          {/* Live Participants */}
          {/* Who is here: the same faces, in the same colours, the diners see
              on their own claim screens (AvatarStack hashes the participant id). */}
          <div className="flex items-center justify-between gap-3 rounded-xl p-3 bg-card-fill border border-card-edge">
            <div className="flex items-center gap-2 text-ink font-semibold text-sm min-w-0">
              <Users className="w-4 h-4 shrink-0 text-ink-3" aria-hidden="true" />
              <span className="truncate">{participants.length === 0 ? t("Waiting for guests…") : t("{length} joined", { length: participants.length })}</span>
            </div>
            <AvatarStack
              people={participants.map((p, i) => ({ id: p.participant_id || `guest-${i}`, name: p.name || t("Guest") }))}
              size={30}
              max={6}
              className="shrink-0"
            />
          </div>

          {/*
            The table is as big as this plan allows.

            Shown at the limit rather than after somebody has been refused:
            being told at ten that the next person will not fit is worth more
            than being told at eleven that they did not. It is also the only
            warning that reaches the host at all — the refusal happens on a
            stranger's phone.

            Restaurant tables never see this. Their limit is the row ceiling,
            not a consumer tier, because the restaurant already pays $149.
          */}
          {party?.full && party.tier === "free" && (
            <div
              className="rounded-2xl p-4 flex items-start gap-3"
              style={{ background: "hsl(var(--primary) / .08)", border: "1px solid hsl(var(--primary) / .25)" }}
            >
              <Users className="w-5 h-5 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-foreground">
                  {t("That's {limit} people — the table is full", { limit: party.limit })}
                </p>
                <p className="text-xs mt-1 text-foreground/55">
                  {t("Anyone else who scans will be turned away. Pro lifts the limit for $3.99/month.")}
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/#pricing")}
                  className="mt-3 px-4 py-2 rounded-xl font-semibold text-xs bg-primary text-primary-foreground"
                >
                  {t("See Pro")}
                </button>
              </div>
            </div>
          )}

          {/* Configure Split Button (for custom mode or to switch to custom) */}
          {participants.length > 0 && (
            <Button
              variant="outline"
              onClick={() => setShowSplitConfig(true)}
              className="w-full h-12 rounded-xl border-foreground/20 text-foreground hover:bg-foreground/10"
            >
              <Settings className="w-4 h-4 mr-2" />
              {session.split_mode === "custom" ? t("Edit Custom Split") : t("Configure Custom Split")}
            </Button>
          )}

          {/* Split Mode Indicator */}
          {session.split_mode === "custom" && (
            <div className="rounded-xl p-3 bg-info-muted border border-info/20">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-info-muted-foreground font-semibold text-sm">
                  <Settings className="w-4 h-4" />
                  {t("Custom Split Active")}
                </div>
                <Button size="sm" variant="outline" onClick={() => setShowSplitConfig(true)} className="text-xs h-8">
                  {t("Edit")}
                </Button>
              </div>
            </div>
          )}

          {/* Payment Progress

              BillTap 2.0: one figure first — the money that is back — then the
              head count, then a bar in two parts: confirmed (green) and "says
              they sent it" (gold, still the host's to check). Every number is
              settlementSummary's, the same one the bill screen shows, so the two
              screens can never disagree. Text is ink-2/ink-3 (≥5.7:1); it was
              foreground at 40–60% opacity, nine axe contrast failures on white. */}
          {participants.length > 0 && (() => {
            const paidCount = participants.filter(p => p.payment_status === "paid").length;
            const awaitingCount = participants.filter(p => p.payment_status === "pending_verification").length;
            const pct = Math.round((paidCount / participants.length) * 100);
            const sentPct = Math.round((awaitingCount / participants.length) * 100);
            const allDone = paidCount === participants.length;
            const waitingForLast = paidCount === participants.length - 1 && participants.length > 1;
            const money = settlementSummary(session);
            const collectedTone = allDone ? "owed" : "default";
            return (
              <div className="space-y-3 rounded-2xl p-4 bg-secondary/60 border border-card-edge">
                <div className="flex items-end justify-between gap-3" data-testid="host-money">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-3">{t("Collected")}</p>
                    <p className="text-sm text-ink-2 mt-0.5">
                      {tx("{collected} of {total} back", {
                        collected: <Money key="c" value={money.collected} size="lg" tone={collectedTone} tick />,
                        total: <Money key="t" value={money.total} size="sm" className="font-medium text-ink-2" />,
                      })}
                    </p>
                  </div>
                  <span className={`mono text-sm font-semibold tabular-nums ${allDone ? "text-owed" : "text-ink-3"}`}>{pct}%</span>
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={paidCount}
                  aria-valuemin={0}
                  aria-valuemax={participants.length}
                  aria-label={t("{paidCount} of {length} payments confirmed", { paidCount, length: participants.length })}
                  className="flex w-full h-2.5 rounded-full overflow-hidden bg-card"
                >
                  <div className={`h-full bg-owed transition-[width] duration-700 ease-out-expo ${waitingForLast ? "animate-pulse motion-reduce:animate-none" : ""}`} style={{ width: `${pct}%` }} />
                  {sentPct > 0 && <div className="h-full bg-primary transition-[width] duration-700 ease-out-expo" style={{ width: `${sentPct}%` }} />}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className={`font-semibold ${allDone ? "text-owed" : "text-ink-2"}`}>
                    {allDone
                      ? t("Everyone paid!")
                      : awaitingCount > 0
                        ? t("{paidCount} of {length} confirmed · {awaitingCount} to check", { paidCount, length: participants.length, awaitingCount })
                        : t("{paidCount} of {length} confirmed", { paidCount, length: participants.length })}
                  </span>
                  {money.waiting > 0 && (
                    <span className="text-notice-ink font-medium">{t("${amount} sent, check it", { amount: money.waiting.toFixed(2) })}</span>
                  )}
                  {money.unclaimed > 0.01 && (
                    <span className="text-error-ink font-medium">{t("${amount} unclaimed", { amount: money.unclaimed.toFixed(2) })}</span>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Items claimed progress */}
          {session.status === "claiming" && totalItems > 0 && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium text-ink-2">
                <span>{t("Items claimed")}</span><span className="mono tabular-nums">{claimedItems}/{totalItems}</span>
              </div>
              <div role="progressbar" aria-valuenow={claimedItems} aria-valuemin={0} aria-valuemax={totalItems} aria-label={t("Items claimed")} className="w-full bg-secondary rounded-full h-2 overflow-hidden">
                <div className="h-2 rounded-full bg-primary transition-[width] duration-500 ease-out-expo" style={{ width: `${(claimedItems / totalItems) * 100}%` }} />
              </div>
            </div>
          )}

          {/* All paid celebration banner */}
          {allPaidCelebrated && (
            <div className="rounded-2xl p-4 text-center space-y-3 bg-success-muted border border-owed/25">
              <p className="text-owed font-black text-lg">{t("🎉 Everyone's paid! Enjoy your meal!")}</p>
              <button
                onClick={() => setShowSummaryCard(true)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-ink bg-card border border-card-edge transition-all active:scale-95"
              >
                {t("Share Split Summary ↗")}
              </button>
            </div>
          )}

          {/* Primary CTA */}
          <button
            onClick={handleStartClaimingClick}
            // Starts with the words on the button, so a voice-control user
            // saying what they can see actually hits it (WCAG 2.5.3).
            aria-label={session.status === "claiming"
              ? t("View Progress — see who has claimed and paid")
              : t("Claim My Items from the bill")}
            className="press w-full h-14 bg-primary text-primary-foreground font-bold rounded-2xl flex items-center justify-center gap-2 shadow-glow transition hover:brightness-110"
          >
            {session.status === "claiming" ? t("View Progress") : t("Claim My Items")}
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* Split Summary Modal */}
          {showSummaryCard && (() => {
            const minutesTaken = session.created_date ? Math.max(1, Math.round((Date.now() - new Date(session.created_date).getTime()) / 60000)) : null;
            // The table's fairness number, shown on the card the host is
            // looking at as well as on the one they share. See shareSummaryCard.
            const fairness = tableFairness({
              totalAmount: session.total_amount,
              participants,
              splitMode: session.split_mode,
            });
            return (
              <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-end justify-center p-4 z-50" onClick={() => setShowSummaryCard(false)}>
                <div
                  className="w-full max-w-sm rounded-3xl p-6 space-y-4 text-center"
                  onClick={e => e.stopPropagation()}
                  style={{ background: 'linear-gradient(165deg, hsl(var(--background)) 0%, hsl(var(--card)) 100%)', border: '1px solid hsl(var(--foreground) / 0.12)' }}
                >
                  <div className="text-4xl">🎉</div>
                  <div className="space-y-1">
                    <p className="text-foreground font-black text-lg">{t("BillTap split at")}</p>
                    <p className="text-brand font-black text-2xl">{session.title}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3 py-2">
                    {[
                      { label: t("People"), value: participants.length },
                      { label: t("Total"), value: `$${(session.total_amount || 0).toFixed(2)}` },
                      { label: minutesTaken ? `${minutesTaken}min ⚡` : t("Done"), value: t("Paid ✓") },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-xl p-3" style={{ background: 'hsl(var(--foreground) / 0.05)' }}>
                        <div className="mono text-foreground font-semibold text-lg tabular-nums">{value}</div>
                        <div className="text-ink-3 text-xs">{label}</div>
                      </div>
                    ))}
                  </div>

                  {/*
                    The line that makes this worth sharing.

                    "6 people, $284" is a receipt. "$47 went back to the people
                    who did not order the wine" is a story, and it is the same
                    data. Absent when the table ordered much the same — see
                    src/lib/fairness.js for why that case invents nothing.
                  */}
                  {fairness && (
                    <div className="rounded-xl py-3 px-4" style={{ background: 'hsl(var(--primary) / 0.1)', border: '1px solid hsl(var(--primary) / 0.25)' }}>
                      <div className="mono font-black text-xl tabular-nums" style={{ color: 'var(--money-owed)' }}>
                        ${fairness.moved.toFixed(2)}
                      </div>
                      <div className="text-ink-2 text-xs mt-0.5">
                        {fairness.spared === 1 ? t("went back to the 1 person who ordered less") : t("went back to the {n} people who ordered less", { n: fairness.spared })}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      onClick={shareSummaryCard}
                      className="press flex-1 h-12 rounded-xl font-bold bg-primary text-primary-foreground text-sm shadow-glow transition hover:brightness-110"
                    >
                      {t("Share Summary")}
                    </button>
                    <button onClick={() => setShowSummaryCard(false)} className="h-12 px-4 rounded-xl font-bold text-ink-2 text-sm bg-secondary">
                      {t("Close")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Share Options */}
          <div>
            <p className="text-center text-xs text-ink-3 mb-3">{t("Or share via")}</p>
            <div className="flex gap-2 justify-center">
              {[
                { label: t("Text"),  icon: MessageSquare, onClick: shareViaText },
                { label: t("Email"), icon: Mail,          onClick: shareViaEmail },
                { label: t("More"),  icon: Share2,        onClick: shareNative },
              ].map(({ label, icon: Icon, onClick }) => (
                <button key={label} onClick={onClick} className="flex-1 flex items-center justify-center gap-1.5 min-h-11 rounded-xl text-xs font-semibold text-ink-2 hover:text-ink bg-secondary border border-card-edge transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(SessionHostComponent);