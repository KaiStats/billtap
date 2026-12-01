import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { QRCodeSVG } from "qrcode.react";
import { Download, Save, Loader2, AlertTriangle, Users, TrendingUp, Link2, CreditCard, Lock, Star } from "lucide-react";
import { invoke } from "@/api/functions";
import { planSummary } from "@/lib/plan";
import { reviewLift } from "@/lib/reviewLift";
import { shareCardLines, drawShareCard, shareCardImage } from "@/lib/shareCard";
import { accessToken } from "@/lib/supabase";
import { setRoom } from "@/lib/room";
import FinanceModule from "@/components/FinanceModule";
import StatTile from "@/components/owner/StatTile";
import IssueCard from "@/components/owner/IssueCard";
import EmptyState from "@/components/owner/EmptyState";
import OwnerShell, { OWNER_SECTIONS } from "@/components/owner/OwnerShell";
import TrendChart from "@/components/owner/TrendChart";
import { whenMs, weeklyAverage, trendSummary } from "@/lib/ownerTrend";
import { hasModule, TIERS } from "../../shared/finance.js";
import { summarizeRecovery, worstPeriod, returnVisits, issueLabel } from "../../shared/guest-recovery.js";
import RestaurantReport from "@/components/RestaurantReport";

const GOLD = "#f0b429";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The slug is minted server-side by saveMyRestaurant and never recomputed here.
// It has to be checked for collisions against every restaurant, which is a read
// this browser is not allowed to do, and it must not follow a rename — the old
// slugify() lived here and turned "Harry's" into harry-s besides.

export default function RestaurantDashboard() {
  const [loading, setLoading] = useState(true);
  const [restaurant, setRestaurant] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  // rating_threshold three, matching DEFAULT_RATING_THRESHOLD in
  // worker/routes/functions.js. A form that opens on the wrong number quietly
  // saves it the first time an operator presses Save for any other reason.
  // service_style 'table', matching DEFAULT_SERVICE_STYLE in
  // worker/routes/functions.js and the column default in migration 0026. A
  // form that opens on the wrong one quietly saves it the first time an
  // operator presses Save for any other reason — and this one decides which
  // screen their guests land on.
  const [form, setForm] = useState({ name: "", google_review_url: "", alert_email: "", alert_phone: "", rating_threshold: 3, google_review_count: "", google_rating: "", service_style: "table" });
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const [billing, setBilling] = useState(null); // null | "starting" | "verifying" | "cancelled" | "failed"
  const [recoveryBusy, setRecoveryBusy] = useState(null); // rating id being saved
  const [testAlert, setTestAlert] = useState(null); // null | "sending" | result
  // The alert email links here with ?rating=<id>, so the manager lands on the
  // card for the guest they were paged about.
  const [focusRating] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("rating"); } catch { return null; }
  });
  // Where each unhappy guest sat, from the same load (keyed by rating id).
  const [tickets, setTickets] = useState({});

  // Which of the seven sections is showing. The route decides; every section
  // reads the one load below, so moving between them fetches nothing.
  const location = useLocation();
  const navigate = useNavigate();
  const here = location.pathname.replace(/\/+$/, "") || "/";
  const section = (OWNER_SECTIONS.find((x) => x.path === here) || OWNER_SECTIONS[0]).id;

  /** A real alert to this restaurant's own contacts, with the answer shown. */
  const sendTest = useCallback(async () => {
    setTestAlert("sending");
    try {
      const res = await invoke("sendTestAlert", {});
      setTestAlert(res?.data || { ok: false, email: { ok: false, reason: "no_response" } });
    } catch {
      setTestAlert({ ok: false, email: { ok: false, reason: "request_failed" } });
    }
  }, []);

  /**
   * "I'm handling it", then the outcome. Applied locally on success so the card
   * updates without reloading every rating and contact.
   */
  const setRecovery = useCallback(async (ratingId, status) => {
    setRecoveryBusy(ratingId);
    try {
      const res = await invoke("updateGuestRecovery", { rating_id: ratingId, status });
      const d = res?.data;
      if (d?.ok) {
        setRatings((all) => all.map((r) => (r.id === ratingId
          ? { ...r, recovery_status: d.recovery_status, recovery_claimed_at: d.recovery_claimed_at, recovery_updated_at: d.recovery_updated_at }
          : r)));
      }
    } catch {
      /* The card keeps its last state; the manager can tap again. */
    }
    setRecoveryBusy(null);
  }, []);
  const handledCheckout = useRef(null);

  /**
   * Everything this screen shows, from one call.
   *
   * getRestaurantDashboardData re-derives ownership from the signed-in user
   * rather than accepting an id — GuestRating and GuestContact as open reads
   * let anyone on the internet enumerate every restaurant's guest list — and it
   * now returns an allow-listed view of the restaurant row alongside them. That
   * row is what the settings form populates from, so the form shows what is
   * actually set instead of blank inputs.
   */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invoke("getRestaurantDashboardData", {});
      const r = res?.data?.restaurant || null;
      setRestaurant(r);
      if (r) {
        setForm({
          name: r.name || "",
          google_review_url: r.google_review_url || "",
          alert_email: r.alert_email || "",
          alert_phone: r.alert_phone || "",
          rating_threshold: r.rating_threshold ?? 3,
          service_style: r.service_style || "table",
          // Blank rather than 0 when unset: a zero in these boxes reads as a
          // real reading of zero reviews, which is a different claim.
          google_review_count: r.google_review_count ?? "",
          google_rating: r.google_rating ?? "",
        });
      }
      setRatings(res?.data?.ratings || []);
      setContacts(res?.data?.contacts || []);
      setTickets(res?.data?.tickets || {});
    } catch {
      setRestaurant(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);


  // Returning from Stripe Checkout. The session id is proof of nothing on its
  // own — the endpoint asks Stripe directly before we mark the plan active.
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("checkout");
    if (!param || !restaurant) return;

    // Claim the session id synchronously. Verifying calls load(), which changes
    // `restaurant` and re-runs this effect — without this guard that second run
    // starts before the URL param is cleared and verifies the same payment twice.
    if (handledCheckout.current === param) return;
    handledCheckout.current = param;

    const clearParam = () =>
      window.history.replaceState({}, document.title, window.location.pathname);

    if (param === "cancelled") { setBilling("cancelled"); clearParam(); return; }
    // `plan`, not stripe_subscription_id: the dashboard read is allow-listed
    // and the Stripe ids stay on the Worker. This guard was reading undefined
    // and never firing.
    if (!param.startsWith("cs_") || restaurant.plan === "active") { clearParam(); return; }

    let alive = true;
    (async () => {
      setBilling("verifying");
      try {
        /**
         * With the bearer, because both billing routes now check ownership.
         *
         * create-checkout used to take restaurant_id straight from the request
         * body, so anyone could start a checkout naming anyone's restaurant and
         * the paid session would overwrite that row's stripe_subscription_id.
         * Both ends answer "who is this for" from the session now, and without
         * this header the Worker sees an anonymous caller and refuses — which
         * is the right answer to the request and a baffling one to look at.
         */
        const token = await accessToken();
        const res = await fetch("/api/verify-checkout", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ session_id: param }),
        });
        const data = await res.json();
        if (!alive) return;

        // The plan is already active by the time this answers. /api/verify-checkout
        // asks Stripe and writes the row itself now — this used to read "paid"
        // and then write plan: "active" from the browser, which meant the client
        // that could write the row did not really have to ask.
        // A room's checkout is paid on its main restaurant (create-checkout),
        // so either id confirms this payment.
        if (data.paid && (data.restaurant_id === restaurant.id
          || (restaurant.parent_restaurant_id && data.restaurant_id === restaurant.parent_restaurant_id))) {
          setBilling(null);
          await load();
        } else {
          setBilling("failed");
        }
      } catch {
        if (alive) setBilling("failed");
      }
      clearParam();
    })();
    return () => { alive = false; };
  }, [restaurant, load]);

  const startCheckout = async (tier = "guest_recovery") => {
    setBilling("starting");
    try {
      const token = await accessToken();
      const res = await fetch("/api/create-checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ restaurant_id: restaurant.id, email: restaurant.alert_email, tier }),
      });
      const data = await res.json();
      if (data.url) { window.location.href = data.url; return; }
      // Distinguished, because "that restaurant is not on your account" sends
      // somebody to look somewhere completely different from a Stripe outage.
      setBilling(data.code === "not_yours" || data.code === "unauthorized" ? "not_yours" : "failed");
    } catch {
      setBilling("failed");
    }
  };

  // Stripe's customer portal: cancel, change card, invoices. Self-serve.
  const openPortal = async () => {
    setBilling("portal");
    try {
      const token = await accessToken();
      const res = await fetch("/api/billing-portal", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ restaurant_id: restaurant.id }),
      });
      const data = await res.json();
      if (data.url) { window.location.href = data.url; return; }
      setBilling(data.code === "not_yours" || data.code === "unauthorized" ? "not_yours" : "portal_failed");
    } catch {
      setBilling("portal_failed");
    }
  };

  /**
   * The two counts are no longer complements of each other, and should not be.
   *
   * `routed_to_google` used to be written at rating time as `stars > threshold`
   * — a record of which guests the app was willing to let review the place, so
   * every rating fell into exactly one of these buckets. It now records the
   * guest's own tap, which most happy guests will not make, and the low queue
   * comes off the alert threshold instead. A rating can sit in both (a two-star
   * guest who posted anyway) or in neither, and both of those are real.
   */
  const stats = useMemo(() => {
    const n = ratings.length;
    const avg = n ? ratings.reduce((s, r) => s + (r.stars || 0), 0) / n : 0;
    const routed = ratings.filter((r) => r.routed_to_google).length;
    // The same number the guest's screen and the alert both read. Three matches
    // DEFAULT_RATING_THRESHOLD in worker/routes/functions.js.
    const alertAt = restaurant?.rating_threshold ?? 3;
    const low = ratings.filter((r) => (r.stars || 0) <= alertAt);
    // The owner's own clock, so "Friday dinner" means their Friday.
    let tz = "America/Los_Angeles";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch { /* default */ }
    return { n, avg, routed, low, recovery: summarizeRecovery(low), worst: worstPeriod(low, tz), back: returnVisits(ratings, contacts, alertAt) };
  }, [ratings, contacts, restaurant]);

  // The Overview's trend and its "today" line.
  const trend = useMemo(() => weeklyAverage(ratings, 8), [ratings]);
  const today = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const alertAt = restaurant?.rating_threshold ?? 3;
    const rows = ratings.filter((r) => whenMs(r) >= start.getTime());
    return { n: rows.length, low: rows.filter((r) => (r.stars || 0) <= alertAt).length, google: rows.filter((r) => r.routed_to_google).length };
  }, [ratings, restaurant]);

  // One source for the header line and the billing card, so the two cannot say
  // different things about the same row — which is what they did. See
  // src/lib/plan.js for the two ways that went wrong in production.
  const plan = useMemo(() => planSummary(restaurant), [restaurant]);
  // Financial Intelligence, when it is switched on for this restaurant
  // (migration 0028). Without it the dashboard renders exactly as before: no
  // tab bar, Guest Recovery is the whole page.
  const financeOn = hasModule(restaurant, "finance");
  const recoveryOn = hasModule(restaurant, "guest_recovery");

  /**
   * An alert link (/restaurant-dashboard?rating=<id>, in every alert already
   * sent) is about one guest, so it opens Guest Recovery with that guest on
   * top. The link's address does not change; the page moves itself, replacing
   * the history entry so Back does not bounce. Once only — a later reload of
   * the restaurant (saving settings) must not pull them back.
   */
  const openedOnAlert = useRef(false);
  useEffect(() => {
    if (!focusRating || !restaurant || openedOnAlert.current) return;
    openedOnAlert.current = true;
    if (recoveryOn && section !== "recovery") {
      navigate(`/restaurant-dashboard/recovery?rating=${encodeURIComponent(focusRating)}`, { replace: true });
    }
  }, [focusRating, restaurant, recoveryOn, section, navigate]);

  // Bring the paged-about card into view once the ratings have arrived and
  // Guest Recovery is showing.
  useEffect(() => {
    if (!focusRating || loading || section !== "recovery") return;
    document.getElementById(`rating-${focusRating}`)?.scrollIntoView({ block: "center" });
  }, [focusRating, loading, section]);
  const [financeTrial, setFinanceTrial] = useState(null); // null | "starting" | "failed"
  const startFinanceTrial = async () => {
    setFinanceTrial("starting");
    try {
      const res = await invoke("startFinanceTrial", {});
      setRestaurant((r) => ({ ...r, modules: res.data.modules }));
      setFinanceTrial(null);
    } catch {
      setFinanceTrial("failed");
    }
  };
  // The outcome, not the activity. Null when there is no baseline to compare
  // against — see src/lib/reviewLift.js.
  const lift = useMemo(() => reviewLift(restaurant), [restaurant]);

  /**
   * The results, as something an operator can hand to another operator.
   *
   * Restaurants talk to restaurants, and this panel is the artifact that
   * conversation needs. A GM who can only describe it from memory refers
   * nobody; a GM with a picture on their phone refers the place next door.
   *
   * The card names the restaurant, because a peer's first question is "whose
   * numbers are these" and an anonymous chart answers nothing.
   */
  const shareLift = async () => {
    if (!lift) return;
    const lines = shareCardLines({
      title: restaurant?.name,
      fairness: null,
    });
    lines.headline = `+${lift.countDelta} Google reviews`;
    lines.sub = lift.ratingDelta
      ? `${lift.countStart} → ${lift.countNow} reviews, ${lift.ratingStart?.toFixed(1)} → ${lift.ratingNow?.toFixed(1)} stars.`
      : `${lift.countStart} → ${lift.countNow} reviews since we started using BillTap.`;
    lines.stats = [
      { label: "Before", value: String(lift.countStart) },
      { label: "Now", value: String(lift.countNow) },
      ...(lift.ratingNow !== null ? [{ label: "Stars", value: lift.ratingNow.toFixed(1) }] : []),
    ];

    const blob = await drawShareCard(lines);
    await shareCardImage({
      blob,
      text: `${restaurant?.name || "We"} went from ${lift.countStart} to ${lift.countNow} Google reviews with BillTap.`,
    });
  };
  const { tone: billingTone, heading: billingHeading, detail: billingDetail } = plan;

  /**
   * The message from a rejected write, or a fallback.
   *
   * The Worker's refusals are the useful half here — "that has to be an https
   * link to Google" tells an operator what to type next, and a generic "save
   * failed" does not. invoke() attaches the parsed body as `data`, so this
   * takes the server's sentence when there is one.
   *
   * Deliberately not error.message: on a dropped connection that is "Failed to
   * fetch", which is a browser's words for a problem the operator can do
   * nothing about and reads like the input was rejected.
   */
  const reason = (error, fallback) => {
    const message = /** @type {any} */ (error)?.data?.error;
    return typeof message === "string" && message ? message : fallback;
  };

  /**
   * Both writes go through saveMyRestaurant, and both surface what it says.
   *
   * These used to write Restaurant rows straight from the browser through the
   * Base44 SDK; deleting Base44 took that path with it and for a while these
   * two functions refused instead, which is why the settings pane has been
   * telling operators to send an email.
   *
   * The failure mode being avoided is not an error nobody reads — it is the
   * opposite. An operator who types a new alert email and sees "Saved" stops
   * watching for alerts that will never arrive, so a write that did not land
   * has to say so, in the words the server used.
   */
  const createRestaurant = async () => {
    const name = form.name.trim();
    if (!name) { setFormError("Give the restaurant a name."); return; }
    if (form.alert_email.trim() && !EMAIL_RE.test(form.alert_email.trim())) {
      setFormError("That alert email doesn't look right.");
      return;
    }
    setCreating(true);
    setFormError("");
    try {
      // No id and no slug: the Worker derives ownership from the session and
      // mints the slug itself.
      await invoke("saveMyRestaurant", {
        name,
        alert_email: form.alert_email.trim(),
      });
      await load();
    } catch (error) {
      setFormError(reason(error, "Couldn't create that. Try again in a moment."));
    }
    setCreating(false);
  };

  const save = async () => {
    if (form.alert_email.trim() && !EMAIL_RE.test(form.alert_email.trim())) {
      setFormError("That alert email doesn't look right.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const res = await invoke("saveMyRestaurant", {
        name: form.name.trim(),
        google_review_url: form.google_review_url.trim(),
        alert_email: form.alert_email.trim(),
        alert_phone: form.alert_phone.trim(),
        rating_threshold: Number(form.rating_threshold),
        service_style: form.service_style,
        /**
         * Omitted when blank, never sent as zero.
         *
         * restaurantPatch treats a present key as a reading, and Number("")
         * is 0 — so sending the empty box would record "this restaurant has
         * zero Google reviews", which is a real claim and a false one. Worse,
         * it would become the baseline on the first save and permanently
         * report every existing review as BillTap's doing.
         */
        ...(String(form.google_review_count).trim() !== ""
          ? { google_review_count: Number(form.google_review_count) }
          : {}),
        ...(String(form.google_rating).trim() !== ""
          ? { google_rating: Number(form.google_rating) }
          : {}),
      });
      // Only after the write is acknowledged. "Saved" appearing on an optimistic
      // update is the exact lie this endpoint exists to stop telling.
      setSavedAt(Date.now());
      if (res?.data?.restaurant) setRestaurant(res.data.restaurant);
      await load();
    } catch (error) {
      setSavedAt(null);
      setFormError(reason(error, "Save failed. Try again."));
    }
    setSaving(false);
  };

  const exportCsv = () => {
    const header = "email,name,visits,first_seen,last_seen\n";
    const rows = contacts
      .map((c) => {
        // Quote every field so commas in names can't shift columns.
        const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        return [
          q(c.email),
          q(c.name),
          q(c.visits ?? 1),
          q(c.first_seen ? new Date(c.first_seen).toISOString() : ""),
          q(c.last_seen ? new Date(c.last_seen).toISOString() : ""),
        ].join(",");
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${restaurant.slug}-guests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const field = "w-full rounded-xl px-4 py-3 text-foreground text-sm";
  const fieldStyle = { background: "var(--card-fill)", border: "1px solid hsl(var(--input))" };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "hsl(var(--background))" }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--notice-text)" }} />
      </div>
    );
  }

  // ── First run: no restaurant yet ───────────────────────────
  if (!restaurant) {
    return (
      <div className="min-h-screen px-5 py-16" style={{ background: "hsl(var(--background))", color: "var(--text-primary)" }}>
        <div className="max-w-md mx-auto">
          <h1 className="text-3xl font-black">Set up your restaurant</h1>
          <p className="mt-3 text-sm" style={{ color: "var(--text-secondary)" }}>
            Two fields now, the rest whenever. Your 30-day trial starts today.
          </p>
          <div className="mt-8 space-y-4">
            <div>
              <label htmlFor="rn" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>Restaurant name</label>
              <input id="rn" className={field} style={fieldStyle} value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Rosewood Kitchen" />
            </div>
            <div>
              <label htmlFor="ae" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>Where should alerts go?</label>
              <input id="ae" className={field} style={fieldStyle} type="email" value={form.alert_email}
                onChange={(e) => setForm({ ...form, alert_email: e.target.value })} placeholder="you@restaurant.com" />
            </div>
            {formError && <p className="text-sm" style={{ color: "var(--error-text)" }} role="alert">{formError}</p>}
            <button onClick={createRestaurant} disabled={creating}
              className="w-full py-4 rounded-2xl font-black flex items-center justify-center gap-2 disabled:opacity-60"
              style={{ background: GOLD, color: "var(--text-primary)" }}>
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              Start my trial
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tableUrl = `${window.location.origin}/r/${restaurant.slug}`;
  /**
   * The code for a room that never presents a check.
   *
   * Every restaurant gets it, whichever style they are set to. A dining room
   * with a takeout window wants the tent on the tables and this on the bags,
   * and one flag on the row cannot describe both halves of that building —
   * see the note on `ratingFirst` in src/pages/TableEntry.jsx.
   */
  const ratingUrl = `${tableUrl}/rate`;
  const counter = restaurant.service_style === "counter";

  /**
   * The two codes, in the order this room needs them.
   *
   * The placement lines are the whole training, and they are the part an
   * operator gets wrong on their own. At a table the app can watch for the
   * moment a guest is finished, because they mark their share paid. At a
   * counter there is no such moment to observe, so the code has to already be
   * sitting on whatever they are holding when they get there. Put it at the
   * register instead and you collect ratings of the queue.
   */
  const codes = [
    {
      key: "rating",
      url: ratingUrl,
      label: "Rating code",
      where: "Put it where the meal ends: the order-number tent, the cup, the takeout bag, the receipt footer, a sticker by the bins on the way out. It opens straight on the stars — no bill, no app, nothing to type.",
    },
    {
      key: "tent",
      url: tableUrl,
      label: "Table tent code",
      where: "Split the check, join a split, or rate. This is the one printed on the tents.",
    },
  ];
  // An operator should not have to scroll past a card for somebody else's kind
  // of restaurant to reach the one they are about to send to the printer.
  if (!counter) codes.reverse();

  // Stripe sends the owner back to /restaurant-dashboard (Overview), so the
  // answer about their payment has to show there, not only under Settings.
  const billingNews = ["verifying", "cancelled", "failed", "not_yours", "portal_failed"].includes(billing);
  const openLow = stats.low.filter((r) => !r.recovery_status).sort((a, b) => whenMs(b) - whenMs(a));
  const latest = ratings.slice().sort((a, b) => whenMs(b) - whenMs(a));

  return (
    <OwnerShell
      name={restaurant.name}
      switcher={<RoomSwitcher currentId={restaurant.id} />}
      subline={plan.headline}
      current={section}
      locked={(id) => (id === "finance" && !financeOn) || (id === "recovery" && !recoveryOn)}
    >
      {section === "overview" && (<>
        {billingNews && (<>
        {/* Billing */}
        <section className="mt-12">
          <div className="p-6 rounded-2xl flex flex-wrap gap-5 items-center justify-between"
            style={{ background: `${billingTone}12`, border: `1px solid ${billingTone}47` }}>
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <CreditCard className="w-4 h-4" style={{ color: billingTone }} />
                {billingHeading}
              </h2>
              <p className="mt-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                {billingDetail}
              </p>
              {billing === "cancelled" && (
                <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                  Checkout cancelled — nothing was charged.
                </p>
              )}
              {billing === "failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  We couldn't confirm that payment. Nothing was charged twice — call (702) 844-0938.
                </p>
              )}
              {/* Its own message: a signed-out session and a Stripe outage send
                  somebody to look in completely different places. */}
              {billing === "not_yours" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  You're signed in to a different account than this restaurant belongs to.
                  Sign in as its owner and try again — nothing was charged.
                </p>
              )}
              {billing === "portal_failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  Couldn't open billing just now. Email hello@billtap.app or call (702) 844-0938 and we'll handle it the same day.
                </p>
              )}
            </div>

            {(restaurant.plan === "active" || restaurant.plan === "past_due") && (
              <button onClick={openPortal} disabled={billing === "portal"}
                className="px-6 py-3 rounded-2xl font-bold flex items-center gap-2 disabled:opacity-60"
                style={{ border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
                {billing === "portal" && <Loader2 className="w-4 h-4 animate-spin" />}
                Manage billing or cancel
              </button>
            )}

            {restaurant.plan !== "active" && restaurant.plan !== "past_due" && (
              <div className="flex flex-col gap-2">
                {/* One button per plan. Guest Recovery stays first and gold: it is
                    the plan every existing page and email has sold. */}
                {TIERS.map((t, i) => (
                  <button key={t.id} onClick={() => startCheckout(t.id)} disabled={billing === "starting" || billing === "verifying"}
                    className="px-6 py-3 rounded-2xl font-black flex items-center justify-between gap-4 disabled:opacity-60"
                    style={i === 0 ? { background: GOLD, color: "var(--text-primary)" } : { border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
                    <span>{billing === "verifying" ? "Confirming" : t.label}</span>
                    <span className="flex items-center gap-2">
                      {(billing === "starting" || billing === "verifying") && <Loader2 className="w-4 h-4 animate-spin" />}
                      ${t.price}/mo
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        </>)}
        {/* Numbers */}
        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label="Average rating" tone="brand"
            value={stats.n ? stats.avg.toFixed(1) : "—"}
            hint={`${stats.n} rating${stats.n === 1 ? "" : "s"}`} />
          <StatTile label="Went to Google" tone="good" value={stats.routed} hint="Tapped through to your listing" />
          <StatTile label="Paged you" tone="bad" value={stats.low.length} hint="Heard before they left" />
          <StatTile label="Guest emails" tone="info" value={contacts.length} hint="Your list" />
        </div>

        {/*
          What actually happened to their listing.

          The four numbers above are activity — how many guests rated, how many
          tapped through. This is the outcome, and it is the one an operator
          decides renewal on. See src/lib/reviewLift.js for why it renders
          nothing at all rather than assuming a baseline.
        */}
        {lift ? (
          <div className="mt-3 p-5 rounded-2xl" style={{ background: "hsl(var(--success) / .07)", border: "1px solid hsl(var(--success) / .2)" }}>
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <div className="text-sm font-semibold text-foreground">Your Google listing since BillTap</div>
                <div className="mt-2 flex items-baseline gap-3 flex-wrap">
                  {lift.countDelta !== null && (
                    <span className="text-3xl font-black" style={{ color: lift.countDelta < 0 ? "var(--error-text)" : "var(--money-owed)" }}>
                      {lift.countDelta > 0 ? "+" : ""}{lift.countDelta} review{Math.abs(lift.countDelta) === 1 ? "" : "s"}
                    </span>
                  )}
                  {lift.ratingDelta !== null && lift.ratingDelta !== 0 && (
                    <span className="text-lg font-bold" style={{ color: lift.ratingDelta < 0 ? "var(--error-text)" : "var(--money-owed)" }}>
                      {lift.ratingDelta > 0 ? "+" : ""}{lift.ratingDelta.toFixed(1)} stars
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  {lift.countDelta !== null && <>{lift.countStart} → {lift.countNow} reviews. </>}
                  {lift.ratingDelta !== null && <>{lift.ratingStart?.toFixed(1)} → {lift.ratingNow?.toFixed(1)} stars. </>}
                </div>
              </div>
              {/* Stale is not hidden. A hand-typed number that nobody has
                  refreshed in a month should say so rather than be presented
                  as though it were live. */}
              {lift.stale && (
                <div className="text-xs px-3 py-1.5 rounded-full" style={{ background: "rgba(240,180,41,.15)", color: "var(--notice-text)" }}>
                  {lift.ageDays === null ? "Update your numbers" : `${lift.ageDays} days old — update below`}
                </div>
              )}
            </div>

            {/*
              Operators talk to operators.

              This panel is the artifact one GM shows another, and until now it
              could only be described from memory. Exporting it turns a happy
              restaurant into a referral without anyone from BillTap in the
              room — which is the only B2B channel that scales without more
              door-knocking.

              Only offered once there is something real to show: a stale or
              flat result exported to a peer is worse than no export at all.
            */}
            {lift.countDelta > 0 && !lift.stale && (
              <button
                onClick={shareLift}
                className="mt-4 h-10 px-4 rounded-xl font-semibold text-xs"
                style={{ background: "hsl(var(--success) / .15)", color: "var(--money-owed)", border: "1px solid hsl(var(--success) / .3)" }}
              >
                Share these results
              </button>
            )}
          </div>
        ) : null}


        {/* Who needs you right now */}
        {recoveryOn && (
          <section className="mt-10">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" style={{ color: "var(--error-text)" }} /> Needs you now
              </h2>
              <Link to="/restaurant-dashboard/recovery" className="text-sm font-semibold underline" style={{ color: "var(--link-color)" }}>
                All of Guest Recovery
              </Link>
            </div>
            {openLow.length === 0 ? (
              <EmptyState className="mt-3">No unhappy guest is waiting on you. When one rates you low, they land here and you&apos;re paged.</EmptyState>
            ) : (
              <div className="mt-4 space-y-3">
                {openLow.slice(0, 3).map((r) => (
                  <IssueCard key={r.id} rating={r} ticket={tickets[r.id]}
                    busy={recoveryBusy === r.id} onSetStatus={setRecovery} />
                ))}
                {openLow.length > 3 && (
                  <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    {openLow.length - 3} more waiting in <Link to="/restaurant-dashboard/recovery" className="underline font-semibold" style={{ color: "var(--link-color)" }}>Guest Recovery</Link>.
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* How guests feel, and what happened today */}
        <section className="mt-10 grid lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" aria-hidden="true" style={{ color: "var(--notice-text)" }} /> How guests feel
            </h2>
            <div className="mt-3">
              <TrendChart points={trend} title="Average rating" unit="stars" summary={trendSummary(trend)} />
            </div>
          </div>
          <div className="p-5 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-lg font-bold">Today</h2>
              <Link to="/restaurant-dashboard/activity" className="text-sm font-semibold underline" style={{ color: "var(--link-color)" }}>Live Activity</Link>
            </div>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {today.n === 0 ? "No ratings yet today." : `${today.n} rating${today.n === 1 ? "" : "s"} today: ${today.low} paged you, ${today.google} went to Google.`}
            </p>
            <ActivityList ratings={latest.slice(0, 5)} tickets={tickets} threshold={restaurant.rating_threshold ?? 3} compact />
          </div>
        </section>

        {/* The money */}
        {financeOn ? (
          <FinanceModule view="overview" ratings={ratings} threshold={restaurant?.rating_threshold ?? 3} />
        ) : (
          <LockedSection title="Financial Intelligence">
            <p>See your food, labor and prime cost beside your guest ratings, from the P&amp;L you already get.</p>
        {!financeOn && restaurant.plan === "trial" && !restaurant.demo && (
          <div className="mt-6 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
            style={{ background: "rgba(240,180,41,.08)", border: "1px solid rgba(240,180,41,.3)" }}>
            <p className="text-sm">
              <strong>New: Financial Intelligence.</strong>{" "}
              <span style={{ color: "var(--text-secondary)" }}>Upload your P&amp;L and see your costs beside your guest ratings. Free for the rest of your trial.</span>
            </p>
            <button type="button" onClick={startFinanceTrial} disabled={financeTrial === "starting"}
              className="text-sm font-semibold px-4 py-2 rounded-full" style={{ background: GOLD, color: "var(--text-primary)" }}>
              {financeTrial === "starting" ? "Turning on…" : "Try it"}
            </button>
            {financeTrial === "failed" && <p className="w-full text-xs" style={{ color: "var(--error-text)" }}>Couldn&apos;t turn it on. Try again, or call (702) 844-0938.</p>}
          </div>
        )}
        {!financeOn && (restaurant.plan === "active" || restaurant.plan === "past_due") && !restaurant.demo && (
          <p className="mb-4 text-sm" style={{ color: "var(--text-secondary)" }}>
            Want Financial Intelligence too? Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll move your plan over.
          </p>
        )}
          </LockedSection>
        )}

        {/* What changed this month, computed on the server (plan step 4.2). */}
        <RestaurantReport />
      </>)}

      {section === "recovery" && (recoveryOn ? (<>
        {/* Needs attention */}
        <section className="mt-8">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" style={{ color: "var(--error-text)" }} /> Needs attention
          </h2>
          {stats.low.length > 0 && (
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <StatTile label="Unhappy guests caught" value={stats.recovery.low} tone="bad"
                hint={stats.recovery.pickupMinutes !== null ? `Median pick-up ${stats.recovery.pickupMinutes} min` : "Tap “I’m handling it” to start the clock"} />
              <StatTile label="Tables saved" value={stats.recovery.tablesSaved}
                hint={stats.recovery.partial ? `+${stats.recovery.partial} partly recovered` : "Recorded as recovered"} tone="good" />
              <StatTile label="Recovery rate"
                value={stats.recovery.recoveryRate === null ? "—" : `${Math.round(stats.recovery.recoveryRate * 100)}%`}
                hint={stats.recovery.resolved ? `of ${stats.recovery.resolved} with an outcome` : "Mark outcomes below"} />
              <StatTile label="Top problem" value={stats.recovery.topIssues[0]?.count ?? "—"}
                hint={stats.recovery.topIssues[0]?.label || "Guests can now pick one"} />
              <StatTile label="When it happens" value={stats.worst?.count ?? "—"}
                hint={stats.worst ? stats.worst.label : "Shows once a shift repeats"} />
              <StatTile label="Unhappy guests who came back" tone="good"
                value={stats.back.unhappyTracked ? `${stats.back.unhappyReturned} of ${stats.back.unhappyTracked}` : "—"}
                hint="Counted when they leave an email and rate again" />
              <StatTile label="Returning guests" value={stats.back.returning} hint="On your list, more than one visit" />
            </div>
          )}
          {stats.low.length === 0 ? (
            <EmptyState className="mt-3">
              Nothing yet. Low ratings land here the moment they happen, and you&apos;re paged at the same time.
            </EmptyState>
          ) : (
            <div className="mt-4 space-y-3">
              {stats.low.slice()
                .sort((a, b) => Number(b.id === focusRating) - Number(a.id === focusRating) || whenMs(b) - whenMs(a))
                .slice(0, 12).map((r) => (
                <div key={r.id}>
                  {r.id === focusRating && (
                    <p className="mb-1.5 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--notice-text)" }}>From your alert</p>
                  )}
                  <IssueCard rating={r} ticket={tickets[r.id]} focused={r.id === focusRating}
                    busy={recoveryBusy === r.id} onSetStatus={setRecovery} />
                </div>
              ))}
            </div>
          )}
        </section>

      </>) : (
        <LockedSection title="Guest Recovery isn't on your plan">
          {/* Was "…and keep it off Google". Promising to keep reviews off Google is
              the review suppression the FTC rule and Google's policy prohibit,
              and it is not what the product does: every guest is offered the
              same Google link (RatingCapture). The value is the second chance. */}
          <p>Guest Recovery pages you the moment a guest rates you low, so you can make it right while they&apos;re still at the table.</p>
          <p className="mt-2">Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll add it, or pick a plan under <Link to="/restaurant-dashboard/settings" className="underline font-semibold" style={{ color: "var(--link-color)" }}>Settings</Link>.</p>
        </LockedSection>
      ))}

      {section === "activity" && (
        <section className="mt-8">
          <h2 className="text-lg font-bold">Live Activity</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>Every rating, newest first. Refresh to see new ones.</p>
          {latest.length === 0 ? (
            <EmptyState className="mt-3">No ratings yet. They appear here as guests rate you.</EmptyState>
          ) : (
            <ActivityList ratings={latest.slice(0, 100)} tickets={tickets} threshold={restaurant.rating_threshold ?? 3} />
          )}
        </section>
      )}

      {section === "finance" && (financeOn ? (
        <FinanceModule view="finances" ratings={ratings} threshold={restaurant?.rating_threshold ?? 3} />
      ) : (
        <LockedSection title="Financial Intelligence">
          <p>Upload your monthly P&amp;L. BillTap reads it, you check the numbers, and your prime cost, labor and margin sit beside what guests said that month.</p>
        {!financeOn && restaurant.plan === "trial" && !restaurant.demo && (
          <div className="mt-6 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
            style={{ background: "rgba(240,180,41,.08)", border: "1px solid rgba(240,180,41,.3)" }}>
            <p className="text-sm">
              <strong>New: Financial Intelligence.</strong>{" "}
              <span style={{ color: "var(--text-secondary)" }}>Upload your P&amp;L and see your costs beside your guest ratings. Free for the rest of your trial.</span>
            </p>
            <button type="button" onClick={startFinanceTrial} disabled={financeTrial === "starting"}
              className="text-sm font-semibold px-4 py-2 rounded-full" style={{ background: GOLD, color: "var(--text-primary)" }}>
              {financeTrial === "starting" ? "Turning on…" : "Try it"}
            </button>
            {financeTrial === "failed" && <p className="w-full text-xs" style={{ color: "var(--error-text)" }}>Couldn&apos;t turn it on. Try again, or call (702) 844-0938.</p>}
          </div>
        )}
        {!financeOn && (restaurant.plan === "active" || restaurant.plan === "past_due") && !restaurant.demo && (
          <p className="mb-4 text-sm" style={{ color: "var(--text-secondary)" }}>
            Want Financial Intelligence too? Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll move your plan over.
          </p>
        )}
        </LockedSection>
      ))}

      {section === "reports" && (<>
        <RestaurantReport />
        {/* Guest list */}
        <section className="mt-12">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: "hsl(var(--info-muted-foreground))" }} /> Your guest list
            </h2>
            <button onClick={exportCsv} disabled={!contacts.length}
              className="text-sm font-semibold px-4 py-2 rounded-full flex items-center gap-2 disabled:opacity-40"
              style={{ background: "hsl(var(--secondary))" }}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
          {contacts.length === 0 ? (
            <p className="mt-3 text-sm" style={{ color: "var(--text-tertiary)" }}>
              Emails collect themselves as guests split checks.
            </p>
          ) : (
            <div className="mt-4 rounded-xl overflow-hidden" style={{ border: "1px solid var(--card-edge)" }}>
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Your guest list (scrolls sideways)">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ background: "var(--card-fill)" }}>
                      <th className="text-left px-4 py-3 font-semibold">Email</th>
                      <th className="text-left px-4 py-3 font-semibold">Visits</th>
                      <th className="text-left px-4 py-3 font-semibold">Last seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.slice(0, 50).map((c) => (
                      <tr key={c.id} style={{ borderTop: "1px solid var(--card-edge)" }}>
                        <td className="px-4 py-3">{c.email}</td>
                        <td className="px-4 py-3">{c.visits ?? 1}</td>
                        <td className="px-4 py-3" style={{ color: "var(--text-secondary)" }}>
                          {c.last_seen ? new Date(c.last_seen).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contacts.length > 50 && (
                <p className="px-4 py-3 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Showing 50 of {contacts.length}. Export for the full list.
                </p>
              )}
            </div>
          )}
        </section>

      </>)}

      {section === "locations" && (<>
        <RoomsPanel />
        <p className="mt-6 text-sm" style={{ color: "var(--text-tertiary)" }}>
          Staff accounts — letting a manager in without your login — are coming later.
        </p>
      </>)}

      {section === "settings" && (<>
        {/* Billing */}
        <section className="mt-12">
          <div className="p-6 rounded-2xl flex flex-wrap gap-5 items-center justify-between"
            style={{ background: `${billingTone}12`, border: `1px solid ${billingTone}47` }}>
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <CreditCard className="w-4 h-4" style={{ color: billingTone }} />
                {billingHeading}
              </h2>
              <p className="mt-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                {billingDetail}
              </p>
              {billing === "cancelled" && (
                <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                  Checkout cancelled — nothing was charged.
                </p>
              )}
              {billing === "failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  We couldn't confirm that payment. Nothing was charged twice — call (702) 844-0938.
                </p>
              )}
              {/* Its own message: a signed-out session and a Stripe outage send
                  somebody to look in completely different places. */}
              {billing === "not_yours" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  You're signed in to a different account than this restaurant belongs to.
                  Sign in as its owner and try again — nothing was charged.
                </p>
              )}
              {billing === "portal_failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  Couldn't open billing just now. Email hello@billtap.app or call (702) 844-0938 and we'll handle it the same day.
                </p>
              )}
            </div>

            {(restaurant.plan === "active" || restaurant.plan === "past_due") && (
              <button onClick={openPortal} disabled={billing === "portal"}
                className="px-6 py-3 rounded-2xl font-bold flex items-center gap-2 disabled:opacity-60"
                style={{ border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
                {billing === "portal" && <Loader2 className="w-4 h-4 animate-spin" />}
                Manage billing or cancel
              </button>
            )}

            {restaurant.plan !== "active" && restaurant.plan !== "past_due" && (
              <div className="flex flex-col gap-2">
                {/* One button per plan. Guest Recovery stays first and gold: it is
                    the plan every existing page and email has sold. */}
                {TIERS.map((t, i) => (
                  <button key={t.id} onClick={() => startCheckout(t.id)} disabled={billing === "starting" || billing === "verifying"}
                    className="px-6 py-3 rounded-2xl font-black flex items-center justify-between gap-4 disabled:opacity-60"
                    style={i === 0 ? { background: GOLD, color: "var(--text-primary)" } : { border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
                    <span>{billing === "verifying" ? "Confirming" : t.label}</span>
                    <span className="flex items-center gap-2">
                      {(billing === "starting" || billing === "verifying") && <Loader2 className="w-4 h-4 animate-spin" />}
                      ${t.price}/mo
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* The codes + settings */}
        <section className="mt-12 grid lg:grid-cols-2 gap-6">
          {/*
            ── Two codes, and the order they are printed in matters ─────────

            The tent code opens on the check. The rating code opens on the
            question. Which one an operator needs first is not a preference,
            it is a fact about their room: a place that takes the money before
            the food has no check to present, so a tent that leads with "Start
            the split" is a card their guests are right to ignore.

            Both are always shown. A dining room with a takeout window needs
            the tent on the tables and the rating sticker on the bags, and the
            style setting below only decides which of the two a bare scan of
            /r/<slug> opens on.

            Where each one goes is in `codes` above, and it is the half an
            operator gets wrong on their own.
          */}
          <div className="p-6 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Link2 className="w-4 h-4" style={{ color: "var(--notice-text)" }} /> Your codes
            </h2>
            <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
              {counter
                ? "You take the money first, so the rating code is the one that matters. Print it big."
                : "The tent goes on the tables. The rating code is for anything a guest carries out."}
            </p>

            <div className="mt-5 space-y-5">
              {codes.map(({ key, url, label, where }) => (
                <div key={key} className="flex items-start gap-5">
                  <div className="p-3 rounded-xl bg-white shrink-0">
                    <QRCodeSVG value={url} size={112} level="M" title={`QR code: ${label}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{label}</p>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-tertiary)" }}>{where}</p>
                    <p className="mt-2 text-xs break-all" style={{ color: "var(--text-secondary)" }}>{url}</p>
                    <button
                      onClick={() => navigator.clipboard?.writeText(url)}
                      className="mt-3 text-sm font-semibold px-4 py-2 rounded-full"
                      style={{ background: "hsl(var(--secondary))" }}>
                      Copy link
                    </button>
                    <a href={`/tent/${restaurant.slug}${key === "rating" ? "?rate=1" : ""}`} target="_blank" rel="noreferrer"
                      className="mt-3 ml-2 inline-block text-sm font-semibold px-4 py-2 rounded-full"
                      style={{ background: GOLD, color: "var(--text-primary)" }}>
                      Print table tent
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-6 rounded-2xl" style={{ background: "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4" style={{ color: "var(--money-owed)" }} /> Settings
            </h2>
            <div className="mt-5 space-y-4">
              {/*
                The one setting that changes what a guest sees before they have
                done anything.

                Asked as a question about the room rather than as a mode,
                because that is the fact the operator has and "counter service"
                is a phrase they may or may not use about themselves. What it
                controls is stated plainly underneath: the default screen for a
                bare scan, and nothing else. The rating code above works at
                every restaurant either way, which is what keeps this from
                being a switch anybody can lose reviews by getting wrong.
              */}
              <div>
                <label htmlFor="ss" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  How do guests pay?
                </label>
                <select id="ss" className={field} style={fieldStyle} value={form.service_style}
                  onChange={(e) => setForm({ ...form, service_style: e.target.value })}>
                  <option value="table" style={{ background: "hsl(var(--background))" }}>We bring the check at the end</option>
                  <option value="counter" style={{ background: "hsl(var(--background))" }}>They pay at the counter first</option>
                </select>
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Sets which screen a plain scan of your link opens on. Pay-first rooms
                  get the stars straight away — there is no check to split, and asking at
                  the register would be asking about a meal nobody has eaten yet.
                </p>
              </div>

              <div>
                <label htmlFor="g" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Google review link
                </label>
                <input id="g" className={field} style={fieldStyle} value={form.google_review_url}
                  onChange={(e) => setForm({ ...form, google_review_url: e.target.value })}
                  placeholder="https://g.page/r/.../review" />
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Happy guests go straight here. Without it, the handoff button stays disabled.
                </p>
              </div>

              {/*
                The two numbers that make the panel at the top mean anything.

                Asked for as "what does your listing say right now" rather than
                as a baseline, because the first reading becomes the baseline
                server-side and an operator should never have to know the word.
                Blank is a legitimate answer and stays blank — the save omits
                an empty box rather than sending it as a zero.
              */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="grc" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                    Google reviews today
                  </label>
                  <input id="grc" className={field} style={fieldStyle} type="number" inputMode="numeric"
                    min="0" step="1"
                    value={form.google_review_count}
                    onChange={(e) => setForm({ ...form, google_review_count: e.target.value })}
                    placeholder="89" />
                </div>
                <div>
                  <label htmlFor="grs" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                    Star average
                  </label>
                  <input id="grs" className={field} style={fieldStyle} type="number" inputMode="decimal"
                    min="0" max="5" step="0.1"
                    value={form.google_rating}
                    onChange={(e) => setForm({ ...form, google_rating: e.target.value })}
                    placeholder="4.1" />
                </div>
                <p className="col-span-2 -mt-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Open your Google listing and copy what it says. The first time you save these
                  we remember them as your starting point, so the panel above can show what
                  BillTap actually earned you. Update them whenever you like.
                </p>
              </div>

              <div>
                <label htmlFor="a" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>Alert email</label>
                <input id="a" className={field} style={fieldStyle} type="email" value={form.alert_email}
                  onChange={(e) => setForm({ ...form, alert_email: e.target.value })} />
              </div>
              <div>
                <label htmlFor="p" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Alert phone (text messages)
                </label>
                <input id="p" className={field} style={fieldStyle} type="tel" inputMode="tel"
                  value={form.alert_phone} placeholder="(702) 555-0134"
                  onChange={(e) => setForm({ ...form, alert_phone: e.target.value })} />
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Leave blank for email only.
                </p>
              </div>
              <div>
                <label htmlFor="t" className="block text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                  Alert me at or below
                </label>
                <select id="t" className={field} style={fieldStyle} value={form.rating_threshold}
                  onChange={(e) => setForm({ ...form, rating_threshold: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n} style={{ background: "hsl(var(--background))" }}>{n} star{n > 1 ? "s" : ""}</option>
                  ))}
                </select>
                {/*
                  Spelled out because this setting used to do a second thing
                  nobody was told about: below it, the guest was never shown the
                  Google link. An operator who set it to 4 to get more alerts
                  was, without knowing, switching off four-star reviews.
                */}
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
                  Sets when we page you, nothing else. Every guest is shown your
                  Google link either way.
                </p>
              </div>
              {formError && <p className="text-sm" style={{ color: "var(--error-text)" }} role="alert">{formError}</p>}
              <button onClick={save} disabled={saving}
                className="w-full py-3.5 rounded-2xl font-black flex items-center justify-center gap-2 disabled:opacity-60"
                style={{ background: GOLD, color: "var(--text-primary)" }}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {savedAt && !saving ? "Saved" : "Save settings"}
              </button>

              {/* Prove the alert reaches a phone before the restaurant relies on
                  it. Save first: it uses the saved email and phone. */}
              <div className="pt-4" style={{ borderTop: "1px solid var(--card-edge)" }}>
                <button onClick={sendTest} disabled={testAlert === "sending"}
                  className="w-full py-3 rounded-2xl font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ background: "hsl(var(--secondary))", color: "var(--text-primary)" }}>
                  {testAlert === "sending" ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertTriangle className="w-4 h-4" />}
                  Send a test alert
                </button>
                {testAlert && testAlert !== "sending" && (
                  <div className="mt-3 text-sm space-y-1" role="status">
                    {[["Email", testAlert.email], ["Text", testAlert.sms]].filter(([, r]) => r).map(([label, r]) => (
                      <p key={label} style={{ color: r.ok ? "var(--money-owed)" : "var(--error-text)" }}>
                        {r.ok
                          ? `✓ ${label} sent to ${r.to}. Check it arrived.`
                          : `✗ ${label}: ${{
                            no_alert_email: "no alert email saved",
                            no_alert_phone: "no alert phone saved (optional)",
                            email_not_configured: "email isn't set up on the server",
                            sms_not_configured: "texting isn't set up on the server",
                            email_send_failed: "the email service refused it",
                            suppressed_outside_production: "test site: nothing is sent",
                            bad_phone_number: "that phone number isn't valid",
                            sms_send_failed: "the text service refused it",
                            daily_budget: "today's text limit is reached; try again tomorrow",
                          }[r.reason] || r.reason || "failed"}`}
                      </p>
                    ))}
                    {testAlert.email?.ok && (
                      <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        Not in your inbox within a minute? Check Spam, and mark it &ldquo;Not spam&rdquo;.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>      </>)}
    </OwnerShell>
  );
}

/**
 * For an owner with more than one room: pick which one this dashboard shows.
 * Hidden for everyone with a single restaurant, which is almost everyone.
 */
/**
 * Every room's last 30 days side by side, and self-serve "Add a room".
 * Adding a room on a paid plan puts the $99/month room line on the
 * subscription (worker/lib/rooms.js); during the trial it is free until
 * checkout, which bills the rooms from the first invoice.
 */
function RoomsPanel() {
  const [summary, setSummary] = useState(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState(null); // null | "adding" | { error } | { added }
  const load = useCallback(() => {
    setSummaryFailed(false);
    invoke("getRoomsSummary", {})
      .then((res) => setSummary(res?.data || null))
      // Adding a room waits on this: it says whether a room is charged now,
      // and guessing "free" would skip the charge warning for a paying owner.
      .catch(() => setSummaryFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim() || !summary) return;
    if (paying && !window.confirm(`Add "${name.trim()}"? $99/month is added to your subscription, prorated for this month.`)) return;
    setStatus("adding");
    try {
      const res = await invoke("addRoom", { name: name.trim() });
      setStatus({ added: res?.data?.room?.name || name.trim(), id: res?.data?.room?.id });
      setName("");
      load();
    } catch (err) {
      setStatus({ error: err?.message || "Could not add the room." });
    }
  };

  const rooms = summary?.rooms || [];
  // From the server, so the warning matches what addRoom will charge.
  const paying = Boolean(summary?.paying);
  const line = (x) => `${x.ratings} rating${x.ratings === 1 ? "" : "s"}${x.average != null ? ` · ${x.average}★` : ""} · ${x.low} low · ${x.google} to Google`;
  return (
    <section className="mt-12">
      <h2 className="text-lg font-bold">Rooms and locations</h2>
      {rooms.length > 1 && (
        <div className="mt-4 rounded-xl overflow-hidden" style={{ border: "1px solid var(--card-edge)" }}>
          <table className="w-full text-sm">
            <caption className="sr-only">Last 30 days, every room</caption>
            <thead>
              <tr style={{ background: "var(--card-fill)" }}>
                <th className="text-left px-4 py-3 font-semibold">Room</th>
                <th className="text-left px-4 py-3 font-semibold">Last 30 days</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((x) => (
                <tr key={x.id} style={{ borderTop: "1px solid var(--card-edge)" }}>
                  <td className="px-4 py-3">{x.name}{x.main ? " (main)" : ""}</td>
                  <td className="px-4 py-3" style={{ color: "var(--text-secondary)" }}>{line(x)}</td>
                </tr>
              ))}
              {summary?.totals && (
                <tr style={{ borderTop: "1px solid hsl(var(--input))" }}>
                  <td className="px-4 py-3 font-semibold">All rooms</td>
                  <td className="px-4 py-3 font-semibold">{line(summary.totals)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={add} className="mt-4 flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Add a room or location
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60}
            placeholder="Patio, Bar, Downtown…"
            className="rounded-lg px-3 py-2 text-sm"
            style={{ background: "var(--card-fill)", color: "var(--text-primary)", border: "1px solid hsl(var(--input))" }} />
        </label>
        <button type="submit" disabled={status === "adding" || !name.trim() || !summary}
          className="px-5 py-2 rounded-xl font-bold flex items-center gap-2 disabled:opacity-60"
          style={{ border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
          {status === "adding" && <Loader2 className="w-4 h-4 animate-spin" />}
          Add room
        </button>
      </form>
      {summaryFailed && (
        <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
          Couldn&apos;t load your rooms.{" "}
          <button type="button" className="underline font-semibold" onClick={load}>Try again</button>
        </p>
      )}
      <p className="mt-2 text-xs" style={{ color: "var(--text-tertiary)" }}>
        Each room gets its own QR codes, alerts and ratings. $99/month per room{!summary ? "." : paying ? ", added to your subscription." : ", free during your trial and billed when you subscribe."}
      </p>
      {status?.added && (
        <p className="mt-2 text-sm" role="status" style={{ color: "var(--money-owed)" }}>
          Added {status.added}.{" "}
          {status.id && (
            <button type="button" className="underline font-semibold"
              onClick={() => { setRoom(status.id); window.location.reload(); }}>
              Open it to print its QR codes
            </button>
          )}
        </p>
      )}
      {status?.error && (
        <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>{status.error}</p>
      )}
    </section>
  );
}

function RoomSwitcher({ currentId }) {
  const [rooms, setRooms] = useState([]);
  useEffect(() => {
    let live = true;
    invoke("listMyRooms", {})
      .then((res) => { if (live) setRooms(res?.data?.rooms || []); })
      .catch(() => { /* the switcher is a convenience; the dashboard still works */ });
    return () => { live = false; };
  }, []);
  if (rooms.length < 2) return null;
  const choose = (id) => {
    if (id === currentId) return;
    // Stored even for a main restaurant: an owner can have more than one.
    setRoom(id);
    window.location.reload();
  };
  return (
    <label className="mt-2 inline-flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
      Room
      <select value={currentId} onChange={(e) => choose(e.target.value)}
        aria-label="Which room to show"
        className="rounded-lg px-3 py-1.5 text-sm font-semibold"
        style={{ background: "var(--card-fill)", color: "var(--text-primary)", border: "1px solid hsl(var(--input))" }}>
        {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{r.main ? " (main)" : ""}</option>)}
      </select>
    </label>
  );
}

/** Ratings as a list: stars, when, where they sat, what they said. */
function ActivityList({ ratings, tickets = {}, threshold = 3, compact = false }) {
  return (
    <ul className={compact ? "mt-3 space-y-2" : "mt-4 space-y-2"}>
      {ratings.map((r) => {
        const t = tickets[r.id];
        const where = t ? [t.table && `Table ${t.table}`, t.server && `Server ${t.server}`].filter(Boolean).join(" · ") : "";
        const low = (r.stars || 0) <= threshold;
        return (
          <li key={r.id} data-activity={r.id} className="p-3 rounded-xl" style={{ background: compact ? "transparent" : "var(--card-fill)", border: "1px solid var(--card-edge)" }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-0.5" role="img" aria-label={`${r.stars} of 5 stars`}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5" aria-hidden="true"
                    style={{ color: i < r.stars ? "#f0b429" : "var(--text-placeholder)", fill: i < r.stars ? "#f0b429" : "transparent" }} />
                ))}
              </span>
              <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>{whenMs(r) ? new Date(whenMs(r)).toLocaleString() : ""}</span>
              {where && <span className="text-xs" style={{ color: "var(--text-secondary)" }}>{where}</span>}
              {low && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-danger-muted text-danger-muted-foreground">Alert sent</span>}
              {r.routed_to_google && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-success-muted text-success-muted-foreground">Sent to Google</span>}
            </div>
            {r.issue && <p className="mt-1 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--error-text)" }}>{issueLabel(r.issue)}</p>}
            {r.comment && !compact && <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>{r.comment}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** A section the restaurant's plan does not include, kept visible with a lock. */
function LockedSection({ title, children }) {
  return (
    <section className="mt-10 p-6 rounded-2xl" data-locked
      style={{ background: "var(--card-fill)", border: "1px dashed var(--card-edge)" }}>
      <h2 className="text-lg font-bold flex items-center gap-2">
        <Lock className="w-4 h-4" aria-hidden="true" /> {title}
      </h2>
      <div className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>{children}</div>
    </section>
  );
}
