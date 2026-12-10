import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import * as Sentry from "@sentry/react";
import { invoke } from "@/api/functions";
import { Check, Loader2, ExternalLink, Copy, Smartphone, Search, CheckCheck, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useNavigate } from "react-router";
import { useMutationOptimistic } from "@/hooks/useMutationOptimistic";
import { trackDeviceAction } from "@/lib/deviceAnalytics";
import { isHostOf } from "@/lib/hostKey";
import { useLiveSplit } from "@/hooks/useLiveSplit";
import { rememberSplit } from "@/lib/splitHistory";
import RatingCapture from "@/components/RatingCapture";
import { sessionPath } from '@/lib/sessionLinks';
import { paymentNote } from '@/lib/paymentNote';
import { fairnessFor } from '@/lib/fairness';
import { shareCardLines, drawShareCard, shareCardImage } from '@/lib/shareCard';
import { logClientError } from "@/lib/clientLog";
import { countStep } from "@/lib/funnel";
import { rememberHandoff, readHandoff, clearHandoff, methodName } from "@/lib/paymentHandoff";
import { paymentLinks, MEMO_TYPED_BY_HAND } from "../../shared/payment-apps.js";
import { t } from "../../shared/i18n.js";
import LanguageSwitch from "@/components/LanguageSwitch";
import AvatarStack from "@/components/diner/AvatarStack";
import WhoIsJoining from "@/components/diner/WhoIsJoining";
import TableRing from "@/components/diner/TableRing";
import { tx } from "@/lib/tx";
import { SectionLabel } from "@/components/ui/section-label";

// The diner's way into a running tab with this table (one app: a meal split
// can become part of a group). Lazy: most diners never open it.
const AddToGroupSheet = lazy(() => import("@/components/groups/AddToGroupSheet"));

// Haptic feedback helper
const haptic = (pattern) => {
  if (navigator.vibrate) navigator.vibrate(pattern);
};

function calcMyShare(items, myId, tax, tip) {
  const subtotal = items.reduce((s, item) => s + (item.price * (item.quantity || 1)), 0);
  let mySubtotal = 0;
  items.forEach(item => {
    const claimed = item.claimed_by || [];
    if (claimed.includes(myId)) {
      mySubtotal += (item.price * (item.quantity || 1)) / claimed.length;
    }
  });
  if (subtotal === 0) return mySubtotal;
  const ratio = mySubtotal / subtotal;
  return mySubtotal + (tax || 0) * ratio + (tip || 0) * ratio;
}

/**
 * The same arithmetic as calcMyShare, kept in its parts so the guest can see
 * how their number was built instead of taking it on faith.
 */
function shareBreakdown(items, myId, tax, tip) {
  const subtotal = items.reduce((s, item) => s + (item.price * (item.quantity || 1)), 0);
  let mine = 0;
  items.forEach(item => {
    const claimed = item.claimed_by || [];
    if (claimed.includes(myId)) mine += (item.price * (item.quantity || 1)) / claimed.length;
  });
  const ratio = subtotal ? mine / subtotal : 0;
  return { items: mine, tax: (tax || 0) * ratio, tip: (tip || 0) * ratio, pct: ratio };
}

function calcEvenShare(totalAmount, participantCount) {
  if (participantCount === 0) return 0;
  return Math.round((totalAmount / participantCount) * 100) / 100;
}

export default function Claim() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const qrToken = params.get("token");
  const legacyId = params.get("id");
  const [sessionId, setSessionId] = useState(legacyId);
  const [tokenVerified, setTokenVerified] = useState(!qrToken);
  const [tokenError, setTokenError] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [session, setSession] = useState(null);
  const [myId] = useState(() => {
    let id = localStorage.getItem("billtap_participant_id") || localStorage.getItem("divvy_participant_id");
    if (!id) { id = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`; }
    localStorage.setItem("billtap_participant_id", id);
    return id;
  });
  const [myName, setMyName] = useState(() => localStorage.getItem("billtap_participant_name") || localStorage.getItem("divvy_participant_name") || "");
  const [nameInput, setNameInput] = useState(() => localStorage.getItem("billtap_participant_name") || localStorage.getItem("divvy_participant_name") || "");
  const [loading, setLoading] = useState(true);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRating, setShowRating] = useState(false);
  // The sheet for the apps whose memo is typed by hand: Zelle (no link at
  // all) and Cash App (a link, but no way to fill in "For").
  const [paySheetOpen, setPaySheetOpen] = useState(false);
  // Which copy button was last pressed, so it can say it worked.
  const [copied, setCopied] = useState(null);
  const copiedTimer = useRef(null);
  // Set when the diner leaves for Venmo or Cash App; asks how it went when
  // they come back. See src/lib/paymentHandoff.js.
  const [handoff, setHandoff] = useState(null);
  const [nameGateInput, setNameGateInput] = useState("");
  const [showNameGate, setShowNameGate] = useState(false);
  /**
   * They closed it, so stop asking.
   *
   * The gate is a full-screen opaque panel with no other control on it, so
   * without this the only way off it is to type a name — on a screen somebody
   * may well have opened just to see what the bill came to. Kept out of
   * localStorage on purpose: it is about this glance at this split, not a
   * standing refusal, and the header field is still there when they decide
   * they do want in.
   */
  const [nameGateDismissed, setNameGateDismissed] = useState(false);
  /** The item a guest reached for before we knew who they were. */
  const [pendingClaim, setPendingClaim] = useState(null);
  /**
   * The split was full when this guest tried to get in.
   *
   * Its own state rather than loadError: the split loaded fine and there is
   * nothing to retry. Retrying is what the other two error screens offer, and
   * offering it here would send an eleventh diner round a loop that cannot
   * succeed until somebody else acts.
   */
  const [partyFull, setPartyFull] = useState(null);
  /**
   * Counts a step of a guest joining (shared/funnel.js). Not for the host
   * looking at their own split: that is not a guest arriving.
   */
  const step = (name) => {
    if (sessionId && isHostOf(sessionId)) return;
    countStep(name, { sessionId, participantId: myId });
  };
  const [itemSearch, setItemSearch] = useState("");

  useEffect(() => {
    if (!qrToken) return;
    invoke("verifyQRToken", { qr_token: qrToken }).then(res => {
      if (res.data?.valid) {
        Sentry.addBreadcrumb({ category: 'qr', message: 'QR code scanned by participant', level: 'info' });
        setSessionId(res.data.session_id);
        setTokenVerified(true);
      } else {
        const err = new Error(res.data?.error || t("Invalid or expired QR code"));
        Sentry.captureException(err, { tags: { feature: 'qr_verify' } });
        setTokenError(res.data?.error || t("Invalid or expired QR code"));
      }
    }).catch(err => {
      // Without this the promise rejected into nothing: tokenVerified stayed
      // false, so fetchSession returned early and never cleared loading, and
      // the guest sat on a spinner for as long as they were willing to. On a
      // restaurant's wifi that is the single most likely failure at the table.
      Sentry.captureException(err, { tags: { feature: 'qr_verify' } });
      setTokenError("Couldn't check this code. Check your connection and try again.");
    });
  }, [qrToken]);

  /**
   * The first read of the split, through the same function the live poll uses.
   *
   * This was a direct entity read, which handed the browser the raw row: every
   * other diner's amount_owed, and the host key hash with it. getSplitStatus
   * returns the scoped view instead — names, who has settled, your own share —
   * so the opening read and every refresh afterwards now agree about what a
   * diner is allowed to see, rather than the first one being more generous.
   */
  const fetchSession = useCallback(async () => {
    if (!sessionId || !tokenVerified) return;
    try {
      const res = await invoke("getSplitStatus", { session_id: sessionId, participant_id: myId });
      const found = res.data?.session;
      if (found) {
        setSession(found);
        step("guest_opened");
        const existing = (found.participants || []).find(p => p.participant_id === myId);
        if (existing && existing.name) setMyName(existing.name);
      } else {
        step("guest_not_found");
        setLoadError(t("This split couldn't be found. It may have expired."));
      }
    } catch (err) {
      // A split that is gone is not a connection problem, and telling someone
      // to check their wifi when the bill has expired sends them to look in the
      // wrong place. The entity read used to answer an empty list for this; the
      // function answers 404.
      if (err?.status === 404) {
        step("guest_not_found");
        setLoadError(t("This split couldn't be found. It may have expired."));
        return;
      }
      step("guest_load_failed");
      Sentry.captureException(err, { tags: { feature: 'claim_fetch' } });
      setLoadError(t("Couldn't load this split. Check your connection and try again."));
    } finally {
      // In a finally: setLoading(false) used to be the last statement of the
      // happy path, so any throw above it left the spinner up permanently.
      setLoading(false);
    }
  }, [sessionId, myId, tokenVerified]);

  useEffect(() => {
    if (!sessionId) return;
    // This session's name first, then whatever name this person used last time.
    //
    // Only the per-session key was read, so a regular retyped their name on
    // every visit. At a table of six that is six people typing before anyone
    // can claim anything — most of the thirty seconds the product is sold on.
    // handleNameGateSubmit has always written the global key; nothing read it.
    //
    // divvy_ is the pre-rename key, checked so someone who used the app before
    // the rename is not asked again either.
    const stored =
      localStorage.getItem(`billtap-guest-name-${sessionId}`) ||
      localStorage.getItem("billtap_participant_name") ||
      localStorage.getItem("divvy_participant_name");

    if (stored && stored.trim().length >= 2) {
      const name = stored.trim();
      setMyName(name);
      setNameInput(name);
      // Pin it to this session as well, so renaming here later changes only
      // this split rather than the name they carry everywhere.
      localStorage.setItem(`billtap-guest-name-${sessionId}`, name);
    }
    /**
     * No name gate on arrival, deliberately.
     *
     * This used to open the moment the page loaded: a guest scanned the QR
     * expecting to see the check and got "What's your name?" on an otherwise
     * empty screen, before they knew what they were joining or what they owed.
     * A cold ask, at the one moment they had least reason to answer it.
     *
     * They see the bill first now, and the ask moves to the moment they claim
     * something -- by which point they have picked their steak and the
     * question answers itself. See toggleClaim.
     */
  }, [sessionId]);

  useEffect(() => { if (tokenVerified) fetchSession(); }, [fetchSession, tokenVerified]);

  /**
   * On an even or custom split there is nothing to tap, so the ask has to come
   * on arrival after all.
   *
   * ── The hole this closes ────────────────────────────────────────────────
   *
   * Moving the name question from page load to the moment somebody claims an
   * item was right for an itemized bill and stranded everyone on the other two
   * modes: toggleClaim is only reachable from the item list, and that list is
   * rendered `splitMode === "itemized"` only. A guest on an even split was
   * therefore never asked, never joined, and never appeared in
   * session.participants — so they were shown the whole bill as their share
   * instead of their fraction of it, the host never saw them, and marking
   * themselves paid answered 404 'Participant not found in session'.
   *
   * Waits for the session because split_mode lives on it; before it loads there
   * is no way to know which kind of bill this is. Itemized keeps the better
   * behaviour — bill first, name at the moment they reach for their steak.
   */
  useEffect(() => {
    if (!session || myName || showNameGate || nameGateDismissed) return;
    if ((session.split_mode || 'itemized') === 'itemized') return;
    setShowNameGate(true);
  }, [session, myName, showNameGate, nameGateDismissed]);

  // Counted when the name question actually appears, from either path (on
  // arrival for even splits, on the first tap for itemized ones).
  useEffect(() => {
    if (showNameGate) step("join_asked");
    // step is redefined every render; showNameGate is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNameGate]);

  /**
   * Finish the tap that asked the question.
   *
   * A guest reaches for their steak, is asked who they are, and answers. Doing
   * nothing with the item they tapped would make the name feel like a toll
   * rather than part of claiming it — they would have to find the steak again.
   *
   * Waits for the server to confirm the join, not merely for the name to be
   * set, and that distinction is the whole correctness of this effect.
   *
   * ── The race it removes ─────────────────────────────────────────────────
   *
   * handleNameGateSubmit calls setMyName and only then awaits ensureJoined.
   * React flushes the state update first, so gating on `myName` ran this effect
   * while the very first joinSession was still in flight — and toggleClaim
   * issues its own join. Two requests for one brand-new participant, neither
   * holding a participant_key yet, so the server minted a key on both. The
   * first won the compare-and-swap and its hash was stored; the second lost,
   * retried, kept the stored hash — but still answered with its own key, and
   * being the later response it was the one the browser wrote to localStorage.
   *
   * From then on the device held a key the server had never seen. Every call as
   * that diner failed isParticipant: taps rolled back with a toast, and
   * "I've Sent Payment" 403'd forever with nothing on screen explaining why.
   *
   * Membership in session.participants can only appear after ensureJoined's
   * response has been written into state, so this condition cannot be true
   * while a join is still open. It also fails closed: if the join was refused —
   * a full party, a dead connection — the pending tap simply never fires,
   * rather than firing a claim on behalf of somebody who is not in the split.
   *
   * Cleared before claiming so a re-render cannot fire it twice.
   */
  useEffect(() => {
    if (!pendingClaim || !session) return;
    const joined = (session.participants || []).some(p => p.participant_id === myId);
    if (!joined) return;
    const itemId = pendingClaim;
    setPendingClaim(null);
    toggleClaim(itemId);
    // toggleClaim is redefined every render and depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingClaim, session, myId]);

  /**
   * Live, at last.
   *
   * This was a Session.subscribe() that could never fire for a guest — the
   * socket is anonymous and Session's read rule does not match them — so the
   * ticks beside everyone's name only ever showed what was true when the page
   * loaded. It also wrote event.data straight into state, which is the raw row:
   * every other diner's amount_owed, and the host key hash along with it.
   */
  useLiveSplit(sessionId, {
    participantId: myId,
    onUpdate: (fresh) => {
      setSession(fresh);
      // Every diner keeps their own record of a bill they ate at, not only the
      // person who photographed it. Written from the live read so the summary
      // on the history screen is the last thing that was actually true.
      rememberSplit({
        id: fresh.id,
        title: fresh.title,
        total: fresh.total_amount,
        status: fresh.status,
        participants: (fresh.participants || []).length,
        paid: (fresh.participants || []).filter((p) => p.payment_status === "paid").length,
        role: isHostOf(sessionId) ? "host" : "guest",
      });
    },
    enabled: Boolean(sessionId) && tokenVerified,
  });

  const ensureJoined = async (name) => {
    step("join_sent");
    try {
      const res = await invoke("joinSession", {
        session_id: sessionId,
        participant_id: myId,
        name: name || "Anonymous",
      });
      if (res.data?.session) setSession(res.data.session);
      const inSplit = (res.data?.session?.participants || []).some((p) => p.participant_id === myId);
      step(inSplit ? "join_ok" : "join_failed");
    } catch (err) {
      /**
       * Caught, because this used to throw into nothing.
       *
       * ensureJoined is awaited from the name gate with no catch anywhere
       * above it, so a refusal surfaced as an unhandled rejection: the gate
       * closed, the guest was never added, and the screen sat there looking
       * like it had worked. That was true of every failure this call can
       * produce, and the party limit added a new one that a guest will
       * actually hit.
       */
      const code = /** @type {any} */ (err)?.data?.code;
      if (code === "party_limit" || code === "session_full") {
        step("join_full");
        setPartyFull(/** @type {any} */ (err)?.data?.error || t("This split is full."));
        return;
      }
      step("join_failed");
      logClientError("join a split", err, { feature: "claim_join" });
      setLoadError(/** @type {any} */ (err)?.message || "Could not join this split.");
    }
  };

  const handleNameGateSubmit = async () => {
    const name = nameGateInput.trim();
    if (name.length < 2) return;
    localStorage.setItem(`billtap-guest-name-${sessionId}`, name);
    localStorage.setItem("billtap_participant_name", name);
    setMyName(name);
    setNameInput(name);
    setShowNameGate(false);
    await ensureJoined(name);
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'guest_joined', { session_id: sessionId });
    }
  };

  const handleNameBlur = async () => {
    const name = nameInput.trim();
    if (name !== myName) {
      localStorage.setItem("billtap_participant_name", name);
      setMyName(name);
      await ensureJoined(name);
    }
  };

  const claimMutation = useMutationOptimistic(
    async ({ optimisticItems, optimisticParticipants }) => {
      const res = await invoke("joinSession", {
        session_id: sessionId,
        participant_id: myId,
        name: nameInput.trim() || myName || "Anonymous",
        items: optimisticItems,
        participants: optimisticParticipants,
      });
      return res.data?.session;
    },
    {
      onOptimisticState: () => session,
      onRollback: (snapshot) => setSession(snapshot),
      onSuccess: (updated) => setSession(updated),
    }
  );

  /**
   * "Somebody else grabbed that one."
   *
   * Not an error — it is the expected outcome of six people claiming from the
   * same list at the same time, which is the product working. It was an
   * alert(), which froze the phone of the person who lost the race and made a
   * normal event feel like a fault. A transient line instead, polite rather
   * than assertive, so a screen reader finishes announcing the item before
   * mentioning it.
   */
  // The summary at the bottom grows with what it has to say (a pay sheet, a
  // finish card, the keep-tracking card); the page reserves exactly its height
  // so the last dish can always scroll clear of it.
  const pageRef = useRef(null);
  const summaryRef = useRef(null);
  useEffect(() => {
    const bar = summaryRef.current;
    const page = pageRef.current;
    if (!bar || !page || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { page.style.paddingBottom = `${bar.offsetHeight + 16}px`; });
    ro.observe(bar);
    return () => ro.disconnect();
  });
  const [taken, setTaken] = useState(null);
  const takenTimer = useRef(null);

  const announceTaken = (message) => {
    setTaken(message);
    clearTimeout(takenTimer.current);
    takenTimer.current = setTimeout(() => setTaken(null), 4000);
  };

  // Another diner's tap, said out loud: "Alice took Onion Soup". Diffed from
  // the live read, so only claims that arrive from someone else are named.
  const seenClaims = useRef(null);
  useEffect(() => {
    const list = session?.items;
    if (!Array.isArray(list)) return;
    const now = new Map(list.map((it) => [it.id, it.claimed_by || []]));
    const before = seenClaims.current;
    seenClaims.current = now;
    if (!before) return;
    for (const it of list) {
      const was = before.get(it.id) || [];
      const by = (it.claimed_by || []).find((pid) => pid !== myId && !was.includes(pid));
      if (!by) continue;
      const who = (session.participants || []).find((p) => p.participant_id === by)?.name;
      announceTaken(who ? t("{name} took {item}", { name: who, item: it.name }) : t("Someone took {item}", { item: it.name }));
      break;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.items]);

  // Without this a pending timer fires on an unmounted component when somebody
  // navigates away mid-claim.
  useEffect(() => () => clearTimeout(takenTimer.current), []);

  const toggleClaim = async (itemId) => {
    if (!session) return;
    /**
     * The name, asked here rather than at the door.
     *
     * The item they tapped is remembered and claimed for them as soon as they
     * give it, so answering the question is not a detour -- they land back on
     * exactly the thing they reached for.
     */
    if (!myName) {
      setPendingClaim(itemId);
      setShowNameGate(true);
      return;
    }
    const item = session.items.find(i => i.id === itemId);
    if (!item) return;
    const currentlyClaimed = item.claimed_by || [];
    const isMine = currentlyClaimed.includes(myId);
    if (isMine) {
      haptic([30]);
      const optimisticItems = session.items.map(i => i.id !== itemId ? i : { ...i, claimed_by: currentlyClaimed.filter(id => id !== myId) });
      const optimisticParticipants = (session.participants || []).map(p => ({ ...p, amount_owed: Math.round(calcMyShare(optimisticItems, p.participant_id, session.tax, session.tip) * 100) / 100 }));
      claimMutation.mutate({ optimisticItems, optimisticParticipants });
      return;
    }
    /**
     * The one item that cannot be joined, caught before the round trip.
     *
     * The button for this is already disabled, so reaching here means somebody
     * settled in the moment between the last render and this tap. Answering it
     * on the phone keeps the `item_settled` refusal in
     * worker/routes/functions.js as the backstop it should be rather than the
     * thing the diner actually meets.
     */
    if (currentlyClaimed.length > 0) {
      const settledClaimer = (session.participants || []).find(
        p => currentlyClaimed.includes(p.participant_id) && p.payment_status === "paid",
      );
      if (settledClaimer) {
        announceTaken(settledClaimer.name ? t("{name} already paid for that one.", { name: settledClaimer.name }) : t("Someone already paid for that one."));
        return;
      }
    }

    /**
     * Joining an item somebody else already tapped splits it, rather than
     * bouncing off it.
     *
     * This used to announce "someone just grabbed that one" and return, so the
     * shared plate went entirely onto whoever was quickest. The `÷N` badge and
     * the "You: $x" line further down the file were written for this and could
     * never appear.
     *
     * The array is appended to, not replaced: replacing it would drop the
     * existing claimers on the floor optimistically and then snap back when
     * the server answered with them still attached.
     */
    haptic([50]);
    const optimisticItems = session.items.map(i => i.id !== itemId ? i : { ...i, claimed_by: [...currentlyClaimed, myId] });
    const optimisticParticipants = (session.participants || []).map(p => ({ ...p, amount_owed: Math.round(calcMyShare(optimisticItems, p.participant_id, session.tax, session.tip) * 100) / 100 }));
    claimMutation.mutate({ optimisticItems, optimisticParticipants });
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'item_claimed', { item_name: item.name, amount: item.price });
    }
  };

  const expandItem = async (itemId) => {
    if (!session) return;
    const item = session.items.find(i => i.id === itemId);
    if (!item || !item.quantity || item.quantity <= 1) return;
    haptic([50]);
    const expandedItems = [];
    for (let i = 0; i < item.quantity; i++) {
      expandedItems.push({
        ...item,
        id: `${item.id}-${i}`,
        quantity: 1,
        claimed_by: [],
      });
    }
    const optimisticItems = session.items
      .filter(i => i.id !== itemId)
      .concat(expandedItems);
    const optimisticParticipants = (session.participants || []).map(p => ({ ...p, amount_owed: Math.round(calcMyShare(optimisticItems, p.participant_id, session.tax, session.tip) * 100) / 100 }));
    claimMutation.mutate({ optimisticItems, optimisticParticipants });
  };

  const claimAll = () => {
    if (!session) return;
    haptic([50, 30, 100]);
    const optimisticItems = session.items.map(i => {
      const claimed = i.claimed_by || [];
      // Only claim unclaimed items
      if (claimed.length === 0) return { ...i, claimed_by: [myId] };
      return i;
    });
    const optimisticParticipants = (session.participants || []).map(p => ({ ...p, amount_owed: Math.round(calcMyShare(optimisticItems, p.participant_id, session.tax, session.tip) * 100) / 100 }));
    claimMutation.mutate({ optimisticItems, optimisticParticipants });
    setItemSearch("");
  };

  const paidMutation = useMutationOptimistic(
    async () => {
      const res = await invoke("markMePaid", {
        session_id: sessionId,
        participant_id: myId,
      });
      return res.data?.session;
    },
    { onOptimisticState: () => session, onRollback: (s) => setSession(s), onSuccess: (u) => { setSession(u); step("paid_reported"); } }
  );

  // Pick up a handoff left before the tab was reloaded or discarded.
  useEffect(() => {
    if (sessionId && myId) setHandoff(readHandoff(sessionId, myId));
  }, [sessionId, myId]);

  const markMePaid = () => {
    clearHandoff(sessionId, myId);
    setHandoff(null);
    haptic([100]);
    trackDeviceAction('payment_completed');
    paidMutation.mutate();
    setShowPaymentModal(false);
    // Restaurant sessions only: catch the guest while they're still at the table.
    if (session.restaurant_id) setShowRating(true);
  };

  /** The line the host reads in their feed. See src/lib/paymentNote.js. */
  const myPaymentNote = () => paymentNote(myName, session?.title);

  /**
   * Copies, and says so. A copy button that gives no sign it did anything gets
   * pressed three times and then distrusted. Best-effort: an insecure context
   * or a refused permission just leaves the text on screen to read.
   */
  const copy = (what, text) => {
    Promise.resolve()
      .then(() => navigator.clipboard?.writeText(text))
      .catch(() => {});
    setCopied(what);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(null), 2000);
  };

  /**
   * Hands the diner to Venmo or Cash App with the amount filled in, and
   * remembers it so the split can ask how it went. See shared/payment-apps.js.
   */
  const openPaymentApp = () => {
    const hostInfo = session.host_payment_info;
    const links = paymentLinks(hostInfo, myShare, myPaymentNote());
    if (!links) return;

    setHandoff(rememberHandoff(sessionId, myId, { method: hostInfo.method, amount: myShare }));
    window.location.href = links.app;
    if (links.web === links.app) return;

    // The web page only when the app did not take over. Opened regardless, it
    // was waiting in a second tab every time a diner came back from Venmo.
    let left = false;
    const onHide = () => { if (document.visibilityState === 'hidden') left = true; };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    setTimeout(() => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      if (!left && document.visibilityState === 'visible') window.open(links.web, '_blank');
    }, 2000);
  };

  const handlePaymentClick = () => {
    const hostInfo = session.host_payment_info;
    if (!hostInfo) { setShowPaymentModal(true); return; }

    Sentry.addBreadcrumb({ category: 'payment', message: `Payment handoff: ${hostInfo.method}`, level: 'info' });
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'payment_initiated', { amount: myShare, method: hostInfo.method });
    }

    // Cash App and Zelle: the memo has to be shown, because neither can be
    // handed it. Venmo carries it in the link, so it opens straight away.
    if (MEMO_TYPED_BY_HAND[hostInfo.method]) { setPaySheetOpen(true); return; }
    if (paymentLinks(hostInfo, myShare, '')) { openPaymentApp(); return; }

    setShowPaymentModal(true);
  };

  // Derived state — must be above all early returns (Rules of Hooks).
  //
  // These two are memoised on the array identity rather than written as plain
  // `|| []` fallbacks: every `useMemo` below depends on them, and a fresh `[]`
  // on each render would invalidate all of them on every render, which is the
  // opposite of what those memos are for.
  const items = useMemo(() => session?.items || [], [session?.items]);
  const participants = useMemo(() => session?.participants || [], [session?.participants]);
  const splitMode = session?.split_mode || "itemized";
  const isExpired = session?.expires_at && session.expires_at < Date.now();

  const claimedCount = useMemo(
    () => items.filter(i => (i.claimed_by || []).length > 0).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    if (!itemSearch.trim()) return items;
    const q = itemSearch.toLowerCase();
    return items.filter(i => i.name?.toLowerCase().includes(q));
  }, [items, itemSearch]);

  const unclaimedCount = useMemo(
    () => items.filter(i => (i.claimed_by || []).length === 0).length,
    [items]
  );

  const myMyClaimed = useMemo(
    () => splitMode === "itemized" ? items.filter(i => (i.claimed_by || []).includes(myId)) : [],
    [items, myId, splitMode]
  );

  const myShare = useMemo(() => {
    if (!session) return 0;
    if (splitMode === "even") return calcEvenShare(session.total_amount || 0, participants.length);
    if (splitMode === "custom") return participants.find(p => p.participant_id === myId)?.amount_owed || 0;
    return calcMyShare(items, myId, session.tax, session.tip);
  }, [session, splitMode, participants, items, myId]);

  const breakdown = useMemo(
    () => (session && splitMode === "itemized" ? shareBreakdown(items, myId, session.tax, session.tip) : null),
    [session, splitMode, items, myId],
  );

  /**
   * What "just split it evenly" would have cost this diner.
   *
   * The emotional core of the product, and until now the app delivered it
   * silently: a total, with no sign that anything had been avoided. Somebody
   * who did not drink pays $18 on a bill where six ways would have taken $31
   * off them, and nothing on the screen said so.
   *
   * Null for even and custom splits, and for a difference small enough to be
   * rounding noise. See src/lib/fairness.js — including why a diner who
   * ordered more than the average is never told they lost.
   */
  const fairness = useMemo(
    () => fairnessFor({
      totalAmount: session?.total_amount,
      people: participants.length,
      myShare,
      splitMode,
    }),
    [session, participants.length, myShare, splitMode],
  );

  /**
   * The diner's own saving, as a picture.
   *
   * Falls all the way back to the clipboard rather than doing nothing — see
   * shareCardImage. A tap that appears to have no effect is the worst
   * available outcome for a button somebody pressed on purpose.
   */
  const shareMySaving = async () => {
    if (!fairness) return;
    const lines = shareCardLines({
      title: session?.title,
      people: participants.length,
      total: session?.total_amount,
      fairness,
    });
    const blob = await drawShareCard(lines);
    const result = await shareCardImage({
      blob,
      text: t("Split dinner with BillTap — I paid ${amount} instead of ${amount2}.", { amount: fairness.actual.toFixed(2), amount2: fairness.even.toFixed(2) }),
    });
    if (result === "copied") announceTaken(t("Copied — paste it anywhere."));
  };

  const meParticipant = participants.find(p => p.participant_id === myId);
  const payStatus = meParticipant?.payment_status;
  // markMePaid writes "pending_verification", never "paid" — only the host
  // confirming does that. Checking for "paid" alone meant the guest tapped
  // "I've Sent Payment", nothing changed, and the button stayed live and
  // re-opened Venmo prefilled with the same amount. Someone pays twice.
  // SessionHost already treats both as settled; this now matches it.
  const paymentSent = payStatus === "paid" || payStatus === "pending_verification";
  const [keepTab, setKeepTab] = useState(false);
  const alreadyPaid = paymentSent;
  const awaitingHost = payStatus === "pending_verification";

  if (tokenError) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div>
        <p className="text-lg font-semibold">{t("QR code expired or invalid")}</p>
        <p className="text-sm mt-1">{tokenError}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 px-6 py-3 rounded-2xl font-bold bg-brand text-foreground"
        >
          {t("Try again")}
        </button>
      </div>
    </div>
  );

  if (partyFull) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div>
        <p className="text-lg font-semibold text-foreground">{t("This split is full")}</p>
        <p className="text-sm mt-2 max-w-xs">{partyFull}</p>
        {/* No retry. Nothing this guest can do makes room -- the person who
            started the split has to upgrade or start a second one -- and a
            button that fails every time is worse than no button. */}
      </div>
    </div>
  );

  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div>
        <p className="text-lg font-semibold">{t("Couldn't load this split")}</p>
        <p className="text-sm mt-1">{t(loadError)}</p>
        <button
          onClick={() => { setLoadError(null); setLoading(true); fetchSession(); }}
          className="mt-6 px-6 py-3 rounded-2xl font-bold bg-brand text-foreground"
        >
          {t("Try again")}
        </button>
      </div>
    </div>
  );

  if (!sessionId && !qrToken) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div><p className="text-lg font-semibold">{t("No session found")}</p><p className="text-sm mt-1">{t("Please scan the QR code again.")}</p></div>
    </div>
  );

  if (!tokenVerified) return (
    <div className="min-h-screen flex items-center justify-center" role="status" aria-live="polite">
      <Loader2 className="w-8 h-8 animate-spin text-brand" aria-label={t("Verifying QR code")} />
      <span className="sr-only">{t("Verifying QR code")}</span>
    </div>
  );

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" role="status" aria-live="polite" aria-busy="true">
      <Loader2 className="w-8 h-8 animate-spin text-brand" aria-label={t("Loading session")} />
      <span className="sr-only">{t("Loading your split session")}</span>
    </div>
  );

  if (!session) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">{t("Session not found.")}</div>;
  if (isExpired) return (
    <div className="min-h-screen flex items-center justify-center text-muted-foreground text-center px-6">
      <div><p className="text-lg font-semibold">{t("This session has expired")}</p><p className="text-sm mt-1">{t("Sessions are active for 30 days.")}</p></div>
    </div>
  );

  const getName = (pid) => {
    if (pid === myId) return t("You");
    const p = participants.find(x => x.participant_id === pid);
    return p ? p.name : "Someone";
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-background" style={{ paddingBottom: "calc(8rem + env(safe-area-inset-bottom))" }}>
      {/* Sticky Header */}
      {/* BillTap 2.0 (Figma "05 · Claim your items"): flat paper, not a
          gradient, so the gold of a claimed row is the only colour up here. */}
      <div className="sticky top-0 z-10 border-b border-card-edge bg-background/95 px-4 py-3 backdrop-blur">
        <div className="max-w-lg mx-auto space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-bold leading-tight text-ink">{session.title}</h1>
                {participants.length > 1 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-muted px-2 py-0.5 text-xs font-bold text-success-muted-foreground">
                    <span aria-hidden="true" className="animate-live-dot h-1.5 w-1.5 rounded-full bg-success" />{t("Live")}
                  </span>
                )}
              </div>
              <p className="text-sm text-ink-2">
                {splitMode === "itemized" ? t("Tap what you ordered 👆") : splitMode === "even" ? t("Split equally among guests") : t("Custom split")}
              </p>
            </div>
            {splitMode === "itemized" && (
              <div className="text-right">
                <div className="text-xs font-semibold text-ink-2">{t("{claimedCount}/{length} claimed", { claimedCount: claimedCount, length: items.length })}</div>
                <div role="progressbar" aria-valuenow={claimedCount} aria-valuemin={0} aria-valuemax={items.length} aria-label={t("Items claimed")} className="w-24 bg-secondary rounded-full h-1.5 mt-1">
                  <div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: `${items.length > 0 ? (claimedCount / items.length) * 100 : 0}%` }} />
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="participant-name" className="text-sm text-ink-2 shrink-0">{t("Your name:")}</label>
            <input
              id="participant-name"
              value={nameInput}
              onChange={e => setNameInput(e.target.value)}
              onBlur={handleNameBlur}
              onKeyDown={e => e.key === "Enter" && /** @type {HTMLElement} */ (e.target).blur()}
              placeholder={t("optional")}
              autoComplete="nickname"
              aria-label={t("Your name (optional)")}
              // min-w-0: an <input> will not shrink below its default ~20
              // characters, so at 16px the row (label + input + Español) ran
              // 28px past a 390px phone and widened the whole page.
              className="flex-1 min-w-0 h-9 rounded-lg border border-input bg-card-fill px-3 text-sm text-ink placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              style={{ minHeight: "44px", fontSize: "16px" }}
            />
            <LanguageSwitch compact />
          </div>
        </div>
      </div>

      {/* Items - Only for itemized mode */}
      {splitMode === "itemized" && (
        <div className="max-w-lg mx-auto px-4 py-4 space-y-2">
          {/*
            Reserved space is deliberate: appearing and disappearing text that
            reflows the list would move the next item out from under a thumb
            that is already on its way down.
          */}
          {/* A floating pill, so another diner's tap never reflows the list
              under a thumb that is already on its way down. */}
          <div role="status" aria-live="polite">
            {taken && (
              <p key={taken} className="animate-toast-in fixed left-1/2 top-4 z-40 flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white shadow-float" style={{ transform: "translateX(-50%)" }}>
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span className="truncate">{taken}</span>
              </p>
            )}
          </div>

          {splitMode === "itemized" && items.length > 0 && <TableRing session={session} />}

          {/* The table, before the dishes: who is here, what each owes so
              far, and whose money is in. Was a row of chips under the last
              item, where nobody scrolled to it. */}
          {(participants || []).length > 1 && (
            <WhoIsJoining participants={participants} myId={myId} />
          )}

          {/* Search + Claim All toolbar, with what is still on nobody's tab
              (the design's "Still unclaimed" heading). Counted, not sorted
              into its own section: a row that jumped sections on the tap
              would move out from under the thumb that tapped it. */}
          <div className="flex gap-2 items-center pb-1">
            {items.length >= 8 && (
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-3 pointer-events-none" aria-hidden="true" />
                <input
                  value={itemSearch}
                  onChange={e => setItemSearch(e.target.value)}
                  placeholder={t("Search items…")}
                  aria-label={t("Search items")}
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-input bg-card-fill text-sm text-ink placeholder:text-ink-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ fontSize: "16px" }}
                />
              </div>
            )}
            {unclaimedCount > 0 && (
              <button
                onClick={claimAll}
                aria-label={t("Claim all unclaimed items")}
                className="flex items-center gap-1.5 px-3 h-11 rounded-xl text-sm font-bold text-ink whitespace-nowrap shrink-0 transition-all active:scale-95 bg-card-fill border border-card-edge shadow-surface"
              >
                <CheckCheck className="w-4 h-4" aria-hidden="true" />
                {t("Claim All")}
              </button>
            )}
          </div>

          {filteredItems.map(item => {
            const claimed = item.claimed_by || [];
            const isMine = claimed.includes(myId);
            const itemTotal = item.price * (item.quantity || 1);
            const myCost = isMine ? itemTotal / claimed.length : 0;
            /**
             * What tapping this would cost — one more way than it is split now.
             *
             * Shown before the tap, not after. "Share — $6.00" answers the
             * question the diner actually has when reaching for a plate two
             * other people are already on.
             */
            const costIfJoined = itemTotal / (claimed.length + 1);
            const sharedByOthers = claimed.length > 0 && !isMine;
            /**
             * The only unjoinable item: one whose claimer has already settled.
             *
             * Their amount is frozen server-side, so it cannot be recomputed
             * to make room — joining would have the table collect more than
             * the plate cost. Matches the `item_settled` refusal in
             * worker/routes/functions.js.
             */
            const lockedBySettled = sharedByOthers && claimed.some(
              pid => (participants || []).find(p => p.participant_id === pid)?.payment_status === "paid",
            );

            /*
             * The Expand control sits beside the claim button, not inside it. It
             * used to be a <button> nested in this <button>, which HTML does not
             * allow and screen readers announce unpredictably. An invisible copy
             * inside keeps the card the height it always was; the real one is
             * laid over that spot. `edge` is padding (16px) plus this card's
             * border, which is 2px when claimed or locked and 1px otherwise.
             */
            const canExpand = item.quantity > 1;
            const edge = 16 + (isMine || lockedBySettled || claimed.length === 0 ? 2 : 1);

            return (
              <div key={item.id} className="relative">
              <button
                onClick={() => !lockedBySettled && toggleClaim(item.id)}
                // The price is part of the label: aria-label replaces the row's
                // text, so without it a screen reader never says what a dish costs.
                aria-label={`${
                  isMine
                    ? t("Remove yourself from {name}", { name: item.name })
                    : lockedBySettled
                    ? t("{name} is already paid for", { name: item.name })
                    : sharedByOthers
                    ? t("Share {name}, {value} ways, ${amount} each", { name: item.name, value: claimed.length + 1, amount: costIfJoined.toFixed(2) })
                    : t("Claim {name}", { name: item.name })
                }, $${itemTotal.toFixed(2)}`}
                aria-pressed={isMine}
                disabled={lockedBySettled}
                className={`w-full text-left p-4 rounded-3xl transition-[transform,border-color,background-color] duration-200 ease-out-expo enabled:active:scale-[0.98] ${
                  isMine
                    ? "border-2 border-primary bg-primary/10 shadow-surface"
                    : lockedBySettled
                    // Was opacity-50 plus a strikethrough, which made the one
                    // fact this row exists to say — who paid, and for what —
                    // the hardest thing on the screen to read. It reads as done
                    // through the badge and the quieter card now, not by fading.
                    // disabled:opacity-100 beats the global button:disabled fade
                    // in index.css; this row is information, not a dead control.
                    ? "cursor-not-allowed border-2 border-transparent bg-secondary/60 disabled:opacity-100"
                    // Nobody's yet: the design's coral "needs a claim" tint, so
                    // what is left is what the eye lands on.
                    : claimed.length === 0
                    ? "border-2 border-dashed border-primary/70 bg-card-fill/60 hover:bg-card-fill"
                    : "border border-card-edge bg-card-fill hover:border-primary/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  {/* min-w-0 down this chain lets a long list of names truncate
                      instead of pushing the price off the card and widening
                      the page on a phone. */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isMine ? "bg-primary border-primary" : sharedByOthers ? "bg-secondary border-ink-3/40" : "border-ink-3/50 bg-card-fill"
                    }`}>
                      {isMine && <Check className="animate-pop w-3.5 h-3.5 text-primary-foreground" aria-hidden="true" />}
                      {/* Someone else is on it: the faces below say who, so the
                          circle says what a tap does — join them. */}
                      {sharedByOthers && !lockedBySettled && <Plus className="w-3.5 h-3.5 text-ink-2" aria-hidden="true" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`font-semibold text-base ${lockedBySettled ? "text-ink-2" : "text-ink"}`}>
                        {item.quantity > 1 ? `${item.quantity}× ` : ""}{item.name}
                      </div>
                      {claimed.length === 0 && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-card-fill px-2 py-0.5 text-xs font-semibold text-error-ink">
                          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-destructive" />{t("Unclaimed")}
                        </span>
                      )}
                      {/* Who is on this dish: their faces, then their names.
                          The faces are for a glance across the table; the
                          names are what a diner actually reads. The stack is
                          aria-hidden here because the names follow in text. */}
                      {claimed.length > 0 && (
                        <div className="flex items-center gap-1.5 mt-1 min-w-0" data-testid="claimers">
                          <span aria-hidden="true" className="inline-flex shrink-0">
                            <AvatarStack people={claimed.map(pid => ({ id: pid, name: (participants || []).find(p => p.participant_id === pid)?.name || getName(pid) }))} size={22} max={4} />
                          </span>
                          <span className="text-sm text-ink-2 truncate">
                            {claimed.map(getName).join(", ")}
                            {claimed.length > 1 && <span className="tabular-nums"> · ÷{claimed.length}</span>}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className={`text-right shrink-0 ml-2 flex flex-col items-end gap-1 ${canExpand ? "self-stretch justify-between" : ""}`}>
                    <div className={`mono font-bold text-base tabular-nums ${lockedBySettled ? "text-ink-2" : "text-ink"}`}>${itemTotal.toFixed(2)}</div>
                    {isMine && claimed.length > 1 && <div className="mono text-xs text-notice-ink font-semibold tabular-nums">{t("You: ${value}", { value: myCost.toFixed(2) })}</div>}
                    {/* The offer, before the tap: what this costs if you join. */}
                    {sharedByOthers && !lockedBySettled && (
                      <div className="mono text-xs text-notice-ink font-semibold tabular-nums">{t("Share: ${value}", { value: costIfJoined.toFixed(2) })}</div>
                    )}
                    {lockedBySettled && (
                      <div className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold bg-success-muted text-success-muted-foreground">
                        <Check className="w-3 h-3" aria-hidden="true" />{t("Paid")}
                      </div>
                    )}
                    {canExpand && (
                      // .tappable gives it the 48px every button gets (index.css), so it
                      // holds exactly the room the real button below needs.
                      <span aria-hidden="true" className="tappable invisible inline-flex items-center text-xs font-semibold py-1">{t("Expand ↓")}</span>
                    )}
                  </div>
                </div>
              </button>
              {canExpand && (
                <button
                  onClick={() => expandItem(item.id)}
                  // Exempt from the desktop 40px cap so it stays the stand-in's height.
                  data-no-constraint
                  className="absolute text-xs font-semibold text-link hover:underline transition-colors py-1"
                  style={{ right: edge, bottom: edge }}
                  aria-label={t("Expand {name} into {quantity} individual items", { name: item.name, quantity: item.quantity })}
                >
                  {t("Expand ↓")}
                </button>
              )}
              </div>
            );
          })}

          {/* "+ Add Item" was here. Its onClick was a TODO, so every guest who
              opened a split without a QR token (the table page's "Join a split
              already started", a pasted link) saw a button that did nothing.
              Items are added and edited on /new-receipt's "Check it" step,
              before the split is shared. */}

          {/* Guest-only notice */}
          {qrToken && (
            <div className="mt-4 p-3 rounded-xl bg-info-muted border border-info/20 text-info-muted-foreground text-sm space-y-1">
              <p className="font-semibold">{t("🔒 Guest Mode")}</p>
              <p>{t("You're claiming items from this bill. Only the host can add or edit items.")}</p>
            </div>
          )}

        </div>
      )}

      {/* Even/Custom Split Info */}
      {splitMode !== "itemized" && (
        <div className="max-w-lg mx-auto px-4 py-6">
          <div className="rounded-2xl p-6 text-center bg-card-fill border border-card-edge shadow-surface">
            <div className="text-5xl mb-4">{splitMode === "even" ? "⚖️" : "📊"}</div>
            <h2 className="font-display text-xl font-bold text-ink mb-2">
              {splitMode === "even" ? t("Even Split") : t("Custom Split")}
            </h2>
            <p className="text-muted-foreground text-sm">
              {splitMode === "even" 
                ? (participants.length === 1 ? t("The total bill of {amount} is split equally among 1 participant.", { amount: `$${(session.total_amount || 0).toFixed(2)}` }) : t("The total bill of {amount} is split equally among {n} participants.", { amount: `$${(session.total_amount || 0).toFixed(2)}`, n: participants.length }))
                : t("Your share has been set by the host.")
              }
            </p>
            <div className="mt-6 p-4 rounded-xl bg-secondary border border-card-edge">
              <SectionLabel className="mb-1">{t("Your share")}</SectionLabel>
              <p className="mono text-4xl font-bold tabular-nums text-ink">${myShare.toFixed(2)}</p>
            </div>
          </div>
          {/* The same table row an itemized split opens with, so an even
              split shows who is in it and whose money has arrived too. */}
          {participants.length > 1 && (
            <div className="mt-4">
              <WhoIsJoining participants={participants} myId={myId} />
            </div>
          )}
        </div>
      )}

      {/* Name Gate Modal */}
      {showNameGate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'linear-gradient(165deg, hsl(var(--background)) 0%, hsl(var(--card)) 100%)' }}>
          <div className="w-full max-w-sm space-y-6 text-center">
            <div className="flex justify-center">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center font-black text-2xl text-primary-foreground bg-primary shadow-glow">
                BT
              </div>
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-black text-foreground">{t("What's your name?")}</h1>
              <p className="text-sm text-foreground/50">{t("The host wants to know who's paying for what 👀")}</p>
            </div>
            <input
              autoFocus
              value={nameGateInput}
              onChange={e => setNameGateInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && nameGateInput.trim().length >= 2 && handleNameGateSubmit()}
              placeholder={t("First name is fine")}
              autoComplete="given-name"
              className="w-full h-14 rounded-2xl border border-foreground/10 bg-foreground/5 px-4 text-center text-lg text-foreground placeholder:text-foreground/30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
              style={{ fontSize: "16px" }}
            />
            <button
              onClick={handleNameGateSubmit}
              disabled={nameGateInput.trim().length < 2}
              className="press w-full h-14 rounded-2xl font-bold bg-primary text-primary-foreground text-lg shadow-glow transition hover:brightness-110 disabled:opacity-30 disabled:cursor-not-allowed disabled:shadow-none"
            >
              {t("Join the Split →")}
            </button>
            <button
              onClick={() => { setShowNameGate(false); setNameGateDismissed(true); setPendingClaim(null); }}
              className="w-full text-sm text-foreground/40 underline underline-offset-4 hover:text-foreground/70"
            >
              {t("Just looking at the bill")}
            </button>
          </div>
        </div>
      )}

      {/* Cash App / Zelle sheet: the memo is typed by hand, so show it */}
      {paySheetOpen && session.host_payment_info && (
        // BillTap 2.0 (Figma "06 · Pay the host"). Still a sheet over the
        // claim screen rather than its own page: the claim list is where a
        // diner checks the number, and closing this puts them back on it.
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 z-50" onClick={() => setPaySheetOpen(false)}>
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-sheet-title"
            data-testid="pay-sheet"
            className="w-full max-w-sm rounded-2xl bg-card-fill border-card-edge shadow-surface"
            onClick={e => e.stopPropagation()}
          >
            <CardHeader className="pb-2">
              <OwePill />
              <CardTitle id="pay-sheet-title" className="font-display text-xl font-bold text-ink">{t("Send via {name}", { name: methodName(session.host_payment_info.method) })}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-card-edge bg-secondary p-4">
                <SectionLabel className="mb-1">{t("Send to:")}</SectionLabel>
                <div className="flex items-center justify-between gap-1">
                  <p className="text-lg font-bold text-ink break-all">{session.host_payment_info.handle}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("Copy {handle}", { handle: session.host_payment_info.handle })}
                    onClick={() => copy('handle', session.host_payment_info.handle)}
                  >
                    {copied === 'handle' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
                <p className="mono text-4xl font-bold tabular-nums text-ink mt-1">${myShare.toFixed(2)}</p>
                <ShareSentence breakdown={splitMode === "itemized" ? breakdown : null} />
              </div>

              {/*
                The memo, because neither app can be handed it.
                Venmo gets the note attached to its link. Zelle has no link at
                all, and Cash App's link fills in the amount but not "For", so
                the one line that tells the host which payment this is has to
                be visible and copyable rather than assumed.
              */}
              <div className="rounded-xl p-3 border border-card-edge bg-background">
                <p className="text-xs text-ink-2 mb-1">
                  {session.host_payment_info.method === 'cashapp' ? t("Put this in the “For” line so your host knows it's you:") : t("Put this in the memo so your host knows it's you:")}
                </p>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-ink truncate flex-1">{myPaymentNote()}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("Copy the payment memo")}
                    onClick={() => copy('memo', myPaymentNote())}
                  >
                    {copied === 'memo' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
              <p aria-live="polite" className="sr-only">{copied ? t("Copied") : ''}</p>

              {session.host_payment_info.method === 'cashapp' ? (
                <Button
                  onClick={() => { copy('memo', myPaymentNote()); setPaySheetOpen(false); openPaymentApp(); }}
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold rounded-xl h-12"
                >
                  {t("Copy memo & open Cash App")}
                </Button>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-ink-2 text-center">
                    {t("Open your bank's app and send it with Zelle, then come back here.")}
                  </p>
                  <Button onClick={() => { setPaySheetOpen(false); markMePaid(); }} className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold rounded-xl h-12">
                    {t("I've Sent Payment")}
                  </Button>
                </div>
              )}
              <p className="text-xs text-ink-2 text-center">{t("{handle} confirms it when the money arrives.", { handle: session.host_payment_info.handle })}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4 z-50" onClick={() => setShowPaymentModal(false)}>
          <Card className="w-full max-w-sm rounded-2xl bg-card-fill border-card-edge shadow-surface" onClick={e => e.stopPropagation()}>
            <CardHeader className="pb-2">
              <CardTitle className="font-display text-xl font-bold text-ink flex items-center gap-2"><Smartphone className="w-5 h-5 text-ink-2" aria-hidden="true" />{" "}{t("Payment")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-card-edge bg-secondary p-4">
                <OwePill />
                <p className="mono text-4xl font-bold tabular-nums text-ink mt-2">${myShare.toFixed(2)}</p>
                <ShareSentence breakdown={splitMode === "itemized" ? breakdown : null} />
              </div>
              {session.host_payment_info ? (
                <>
                  <p className="text-sm text-ink-2 text-center">
                    {tx("Send to {handle} via {app}", { handle: <strong className="text-ink">{session.host_payment_info.handle}</strong>, app: methodName(session.host_payment_info.method) })}
                  </p>
                  <Button onClick={markMePaid} className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold rounded-xl h-12">{t("✓ I've Sent Payment")}</Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-ink-2 text-center">{t("Ask the host how they want to be paid")}</p>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => navigator.clipboard.writeText(t("I owe ${amount} for {title}", { amount: myShare.toFixed(2), title: session.title }))} className="flex-1 h-12 rounded-xl border-card-edge bg-card-fill text-ink">
                      <Copy className="w-4 h-4 mr-2" />{" "}{t("Copy Total")}
                    </Button>
                    <Button onClick={markMePaid} className="flex-1 h-12 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">{t("Mark as Sent")}</Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sticky Bottom Bar */}
      <div
        ref={summaryRef}
        role="region"
        aria-label={t("Your bill summary")}
        className="fixed bottom-0 left-0 right-0 px-3 pt-6 bg-linear-to-t from-background via-background/90 to-transparent"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <div className="max-w-lg mx-auto space-y-3 rounded-[28px] border border-card-edge bg-card-fill/95 p-3 shadow-float backdrop-blur">
          {paymentSent ? (
            <FinishCard
              awaitingHost={awaitingHost}
              share={myShare}
              paid={meParticipant?.paid_amount}
              payInfo={session.host_payment_info}
            />
          ) : splitMode === "itemized" ? (
            myMyClaimed.length > 0 ? (
              <div className="flex justify-between items-center gap-3 rounded-[22px] bg-ink p-4 text-white">
                <div>
                  <SectionLabel as="div" className="text-white/75">{t("You owe")}</SectionLabel>
                  {/* Never make a guest guess how the total was built: items, tax
                      and tip each on their own line (BillTap 2.0, step 4). The
                      tip is the one the host chose for the table; BillTap adds
                      none of its own. */}
                  <ShareLines onInk rows={[
                    [t("Items"), breakdown.items],
                    [t("Tax"), breakdown.tax],
                    [t("Tip"), breakdown.tip],
                  ]} />
                  <div className="text-xs text-white/75">
                    {t("Tax and tip from the receipt, shared by what you ordered ({value}%)", { value: Math.round(breakdown.pct * 100) })}
                  </div>
                  {/*
                    The comparison, right beside the number it is about.
                    "You owe $18" is a utility. "$18 — $13 less than an even
                    split would have taken" is the thing somebody repeats to
                    a friend, and it is one subtraction away from data the
                    session already holds.
                  */}
                  {fairness?.notable && (
                    <div className="text-xs font-semibold mt-1 text-success-muted">
                      {t("${value} less than splitting evenly", { value: fairness.saved.toFixed(2) })}
                    </div>
                  )}
                </div>
                <div key={myShare.toFixed(2)} className="mono text-3xl font-bold tabular-nums animate-value-tick" style={{ color: "hsl(var(--primary))" }}>${myShare.toFixed(2)}</div>
              </div>
            ) : (
              <p className="py-1 text-center text-ink-2 text-sm">{t("Tap items above to claim them")}</p>
            )
          ) : (
            <div className="flex justify-between items-center gap-3 rounded-[22px] bg-ink p-4 text-white">
              <div>
                <SectionLabel as="div" className="text-white/75">{t("You owe")}</SectionLabel>
                <div className="text-xs text-white/75">
                  {splitMode === "even"
                    ? t("{amount} ÷ {n}, tax & tip included", { amount: `$${(session.total_amount || 0).toFixed(2)}`, n: participants.length })
                    : t("Custom amount set by your host")}
                </div>
                {/* What the whole bill's tax and tip were, when the receipt
                    said. An even split typed in by hand has neither recorded,
                    and a "$0.00" there would claim there was none. */}
                {splitMode === "even" && ((session.tax || 0) > 0 || (session.tip || 0) > 0) && (
                  <ShareLines onInk rows={[
                    ...((session.tax || 0) > 0 ? [[t("Tax on the bill"), session.tax]] : []),
                    ...((session.tip || 0) > 0 ? [[t("Tip on the bill"), session.tip]] : []),
                  ]} />
                )}
              </div>
              <div key={myShare.toFixed(2)} className="mono text-3xl font-bold tabular-nums animate-value-tick" style={{ color: "hsl(var(--primary))" }}>${myShare.toFixed(2)}</div>
            </div>
          )}
          {handoff && !alreadyPaid ? (
            /*
              Back from Venmo or Cash App. Ask, instead of showing "Pay" again:
              a second tap on "Pay" reopened the app with the same amount, and
              there was no other way to say the money had gone.
            */
            <div className="space-y-2" data-testid="payment-followup">
              <p className="text-base text-ink font-bold text-center">
                {t("Did your {name} payment go through?", { name: methodName(handoff.method) })}
              </p>
              {Math.abs(handoff.amount - myShare) > 0.009 && (
                <p className="text-xs font-semibold text-notice-ink text-center">
                  {t("Your share is now ${value}. You opened {name} for ${amount}.", { value: myShare.toFixed(2), name: methodName(handoff.method), amount: handoff.amount.toFixed(2) })}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  variant="white" size="cta"
                  onClick={() => { clearHandoff(sessionId, myId); setHandoff(null); }}
                  className="flex-1 px-0 text-sm"
                >
                  {t("No, I didn't pay")}
                </Button>
                <button
                  onClick={markMePaid}
                  className="press flex-[1.4] h-12 rounded-xl font-semibold bg-primary text-primary-foreground shadow-surface"
                >
                  {t("✓ Yes, I sent")}{" "}<span className="mono tabular-nums">${handoff.amount.toFixed(2)}</span>
                </button>
              </div>
              <button
                onClick={handlePaymentClick}
                className="w-full text-sm font-semibold text-link underline underline-offset-2 py-1"
              >
                {t("Open {name} again", { name: methodName(handoff.method) })}
              </button>
            </div>
          ) : session.host_payment_info && (splitMode === "itemized" ? myMyClaimed.length > 0 : true) && !alreadyPaid ? (
            <button
              onClick={handlePaymentClick}
              disabled={splitMode === "itemized" && myMyClaimed.length === 0}
              aria-label={t("Pay ${amount} via {name}", { amount: myShare.toFixed(2), name: methodName(session.host_payment_info.method) })}
              className="press w-full h-12 bg-primary text-primary-foreground font-semibold rounded-xl flex items-center justify-center gap-2 shadow-surface transition hover:brightness-105 disabled:opacity-50"
            >
              {t("Pay")}{" "}<span className="mono tabular-nums">${myShare.toFixed(2)}</span> <ExternalLink className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={markMePaid}
              // Disabled once sent, whatever the split mode. Previously the
              // guard only applied to itemized, so on an even or custom split
              // the button stayed tappable after payment and fired markMePaid
              // again.
              disabled={paymentSent || (splitMode === "itemized" && myMyClaimed.length === 0)}
              aria-label={awaitingHost ? t("Payment sent, waiting for the host to confirm") : paymentSent ? t("Payment confirmed by the host") : t("Pay ${amount}", { amount: myShare.toFixed(2) })}
              // Full strength only for the "sent" states. With nothing claimed the
              // button is disabled too, and it has to look it: a gold "Pay $0.00"
              // that ignores the tap reads as broken.
              className={`press w-full h-12 font-semibold rounded-xl flex items-center justify-center gap-2 transition ${awaitingHost ? "bg-card-fill border border-card-edge text-ink-2 shadow-none disabled:opacity-100" : paymentSent ? "bg-success text-white shadow-none disabled:opacity-100" : "bg-primary text-primary-foreground shadow-surface hover:brightness-105 disabled:opacity-50"}`}
            >
              {/* Waiting is a quiet card, not green: green is kept for the host's
                  confirmation (BillTap 2.0, "never show done before it is").
                  "Marked as Paid" was the same words for both states. A diner
                  who had merely tapped the button and one whose host had
                  actually confirmed the transfer read the identical screen. */}
              {awaitingHost ? t("✓ Sent — waiting for host") : paymentSent ? t("✓ Confirmed by host") : t("Pay ${amount}", { amount: myShare.toFixed(2) })}
            </button>
          )}

          {/*
            The two seconds after paying, which is the only moment this is
            worth saying.

            They have just watched the app take $13 off what six-ways would
            have cost them. That is the sentence people repeat, and it has
            never been offered to them in a form they could send. The share
            hands over a picture rather than a paragraph — see
            src/lib/shareCard.js.

            Deliberately not an install prompt. PWAInstallPrompt already asks
            on a *second* visit, on the reasoning that a diner mid-meal should
            not be interrupted, and that reasoning is right. This is a line and
            a link, not a takeover.
          */}
          {/*
            Paid, so this is the moment the same people might want one tab
            instead of a new split every dinner. Any diner can start it, not
            just the host: no account, and the bill comes along with who paid.
          */}
          {paymentSent && meParticipant?.name && (
            <button
              type="button"
              onClick={() => setKeepTab(true)}
              className="press w-full rounded-2xl p-4 text-left"
              style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}
            >
              <span className="block text-sm font-bold text-foreground">{t("Keep tracking with this table")}</span>
              <span className="block text-xs text-muted-foreground mt-0.5">{t("Put this bill on a running tab with these people and settle up once, not after every dinner.")}</span>
            </button>
          )}
          {keepTab && (
            <Suspense fallback={null}>
              <AddToGroupSheet open={keepTab} onClose={() => setKeepTab(false)} session={session} guestName={meParticipant?.name} />
            </Suspense>
          )}

          {paymentSent && fairness?.notable && (
            <div className="rounded-2xl p-4" style={{ background: "hsl(var(--primary) / 0.08)", border: "1px solid hsl(var(--primary) / 0.25)" }}>
              <div className="text-sm font-bold" style={{ color: "var(--money-owed)" }}>
                {t("You paid ${value} instead of ${value2}", { value: fairness.actual.toFixed(2), value2: fairness.even.toFixed(2) })}
              </div>
              <div className="text-xs mt-0.5 text-foreground/50">
                {t("An even split would have cost you ${value} more.", { value: fairness.saved.toFixed(2) })}
              </div>
              <button
                onClick={shareMySaving}
                className="mt-3 w-full h-11 rounded-xl font-bold text-sm bg-primary text-primary-foreground active:scale-[0.99] transition"
              >
                {t("Share this")}
              </button>
              <button
                onClick={() => navigate("/new-receipt")}
                className="mt-2 w-full h-10 rounded-xl font-semibold text-xs text-foreground/50"
              >
                {t("Next time, you start it →")}
              </button>
            </div>
          )}

          {/* The person who made this split is at the table eating too, so they
              land here like everyone else. This is their way to the screen that
              lists who has paid — without it a table-tent host, who has no
              account and so never sees /session-host, had no route to it at
              all. */}
          {isHostOf(sessionId) && (
            <button
              onClick={() => navigate(sessionPath('/receipt-detail', sessionId))}
              className="w-full h-12 rounded-2xl font-semibold text-sm bg-foreground/6 border border-foreground/12 text-foreground active:scale-[0.99] transition-all"
            >
              {t("Who's paid? →")}
            </button>
          )}
        </div>
      </div>
      {showRating && session?.restaurant_id && (
        <RatingCapture
          restaurantId={session.restaurant_id}
          sessionId={sessionId}
          onDismiss={() => setShowRating(false)}
        />
      )}
    </div>
  );
}

/** The design's red "You owe" chip, over the amount on the pay sheets. */
function OwePill() {
  return (
    <span className="inline-flex w-max items-center gap-1.5 rounded-full bg-danger-muted px-2.5 py-0.5 text-xs font-bold text-ink">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-destructive" />{t("You owe")}
    </span>
  );
}

/**
 * How the amount on a pay sheet was built, in one line under it: what the
 * diner had, then their part of the tax and the tip. Itemized splits only; an
 * even split's line is on the bar behind the sheet.
 */
function ShareSentence({ breakdown }) {
  if (!breakdown) return null;
  return (
    <p className="mt-1 text-sm text-ink-2">
      {t("Items ${items}, tax ${tax}, tip ${tip}", { items: Number(breakdown.items || 0).toFixed(2), tax: Number(breakdown.tax || 0).toFixed(2), tip: Number(breakdown.tip || 0).toFixed(2) })}
    </p>
  );
}

/** Money lines, one per row, label left and amount right. */
function ShareLines({ rows, onInk = false }) {
  return (
    <dl className={`mt-1 grid grid-cols-[auto_auto] gap-x-4 text-xs w-max ${onInk ? "text-white/75" : "text-ink-2"}`} data-testid="share-lines">
      {rows.map(([label, amount]) => (
        <div key={label} className="contents">
          <dt>{label}</dt>
          <dd className="mono tabular-nums text-right">${Number(amount || 0).toFixed(2)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Step 5, Finish (BillTap 2.0 spec): what this guest's part of the bill came
 * to once they have paid. Replaces "You owe" — there is nothing owed to show
 * — with what happened and what is left:
 *
 *  - sent, not yet confirmed: who it went to and on what, and that the host
 *    confirms it. "Sent $17.89 to @kai on Venmo."
 *  - confirmed and the share still matches: done.
 *  - confirmed, but the share grew after (they claimed more): what is still
 *    to send. The host's screen already says so; now the guest's does too.
 *
 * The only place a guest is pointed at keeping the bill, and only once it is
 * paid. The link goes to History, which already lists the bills on this phone
 * and offers an account to keep them; this screen itself never asks whether
 * anyone is signed in (src/auth.test.mjs: no guest screen branches on it).
 */
function FinishCard({ awaitingHost, share, paid, payInfo }) {
  const handle = payInfo?.handle;
  const app = payInfo?.method ? methodName(payInfo.method) : null;
  const sent = Number.isFinite(Number(paid)) && paid !== null && paid !== undefined ? Number(paid) : share;
  const left = Math.round((share - sent) * 100) / 100;

  let title, line;
  if (awaitingHost) {
    title = handle && app
      ? t("Sent ${amount} to {handle} on {app}", { amount: sent.toFixed(2), handle, app })
      : t("You marked ${amount} as sent", { amount: sent.toFixed(2) });
    line = handle
      ? t("{handle} confirms it when the money arrives.", { handle })
      : t("Your host confirms it when the money arrives.");
  } else if (left > 0.01) {
    title = t("${value} still to send", { value: left.toFixed(2) });
    line = t("You paid ${paid}. Your share is now ${share}.", { paid: sent.toFixed(2), share: share.toFixed(2) });
  } else {
    title = t("Paid. You're all done");
    line = handle
      ? t("{handle} confirmed your ${amount}.", { handle, amount: sent.toFixed(2) })
      : t("Your host confirmed your ${amount}.", { amount: sent.toFixed(2) });
  }
  const done = !awaitingHost && left <= 0.01;

  return (
    // Green only once the host has confirmed it. Sent-but-unconfirmed was
    // green too, which read as done before anyone had seen the money; it is
    // amber now, with a waiting dot (Figma "06 · Pay the host").
    <div data-testid="finish" role="status" className={`relative overflow-hidden rounded-[22px] p-4 border ${done ? "bg-success-muted border-success/20" : "bg-warning-muted border-warning/25"}`}>
      {done && <SettledBurst />}
      <div className="relative flex items-start justify-between gap-3">
        <p className={`flex items-center gap-2 text-base font-bold ${done ? "text-success-muted-foreground" : "text-warning-muted-foreground"}`}>
          {done
            ? <span aria-hidden="true" className="animate-pop grid h-7 w-7 shrink-0 place-items-center rounded-full bg-success text-white shadow-[0_0_0_6px_color-mix(in_srgb,var(--money-owed)_15%,transparent)]"><Check className="w-4 h-4" strokeWidth={3} /></span>
            : <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />}
          {title}
        </p>
        {awaitingHost && <span className="mono font-bold tabular-nums text-ink">${sent.toFixed(2)}</span>}
      </div>
      <p className="relative text-sm text-ink-2 mt-1">{line}</p>
      {!awaitingHost && left <= 0.01 && (
        <a href="/dashboard" className="relative inline-block mt-2 text-sm font-semibold underline underline-offset-2 text-link">
          {t("Keep this bill in your History")}
        </a>
      )}
    </div>
  );
}

const CONFETTI = [
  [6, 0, "bg-primary"], [18, 0.35, "bg-success"], [31, 0.15, "bg-ink"], [44, 0.5, "bg-primary"],
  [57, 0.05, "bg-destructive"], [69, 0.4, "bg-success"], [81, 0.2, "bg-primary"], [93, 0.55, "bg-ink"],
];

/** A short fall of paper over a share the host has confirmed. Decorative. */
function SettledBurst() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      {CONFETTI.map(([left, delay, color]) => (
        <span
          key={left}
          className={`animate-confetti absolute top-0 h-2.5 w-1.5 rounded-[2px] ${color}`}
          style={{ left: `${left}%`, animationDelay: `${delay}s` }}
        />
      ))}
    </span>
  );
}
