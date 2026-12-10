import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { Loader2 } from "lucide-react";
import { invoke } from "@/api/functions";
import { planSummary } from "@/lib/plan";
import { accessToken } from "@/lib/supabase";
import OwnerShell, { OWNER_SECTIONS } from "@/components/owner/OwnerShell";
import { whenMs } from "@/lib/ownerTrend";
import { hasModule } from "../../shared/finance.js";
import { summarizeRecovery, worstPeriod, returnVisits } from "../../shared/guest-recovery.js";
import { EMAIL_RE } from "@/components/owner/ownerStyles";
import SetupRestaurant from "@/components/owner/sections/SetupRestaurant";
import RoomSwitcher from "@/components/owner/sections/RoomSwitcher";
import OverviewSection from "@/components/owner/sections/OverviewSection";
import RecoverySection from "@/components/owner/sections/RecoverySection";
import ActivitySection from "@/components/owner/sections/ActivitySection";
import FinanceSection from "@/components/owner/sections/FinanceSection";
import ReportsSection from "@/components/owner/sections/ReportsSection";
import LocationsSection from "@/components/owner/sections/LocationsSection";
import SettingsSection from "@/components/owner/sections/SettingsSection";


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
  // What happened to each low rating, oldest first, keyed by rating id
  // (migration 0042). Empty until there is some.
  const [events, setEvents] = useState({});
  const addEvents = useCallback((ratingId, list) => {
    if (!Array.isArray(list) || !list.length) return;
    setEvents((all) => ({ ...all, [ratingId]: [...(all[ratingId] || []), ...list] }));
  }, []);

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
        addEvents(ratingId, d.events);
      }
    } catch {
      /* The card keeps its last state; the manager can tap again. */
    }
    setRecoveryBusy(null);
  }, [addEvents]);

  /**
   * A manager's note on a low rating. Resolves to { ok } only once the server
   * has stored it; the card keeps the text and shows the reason otherwise.
   */
  const addNote = useCallback(async (ratingId, note) => {
    try {
      const res = await invoke("updateGuestRecovery", { rating_id: ratingId, note });
      const d = res?.data;
      if (!d?.ok) return { ok: false, error: d?.error };
      addEvents(ratingId, d.events);
      return { ok: true };
    } catch (error) {
      const message = /** @type {any} */ (error)?.data?.error;
      return { ok: false, error: typeof message === "string" && message ? message : "Couldn't save the note. Check your connection and try again." };
    }
  }, [addEvents]);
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
      setEvents(res?.data?.recovery_events || {});
    } catch {
      setRestaurant(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Live Activity is live. While the dashboard is open and in front, re-read
  // the ratings every minute and the moment the owner comes back to the tab.
  // Only the ratings and what hangs off them change: the restaurant and any
  // half-typed settings are left alone, and nothing flips to a spinner. One
  // read a minute per open dashboard sits well inside the API limit (60/min).
  const refreshRatings = useCallback(async () => {
    try {
      const res = await invoke("getRestaurantDashboardData", {});
      if (!res?.data?.restaurant) return;
      setRatings(res.data.ratings || []);
      setContacts(res.data.contacts || []);
      setTickets(res.data.tickets || {});
      setEvents(res.data.recovery_events || {});
    } catch { /* keep what is on screen; the next tick tries again */ }
  }, []);
  const restaurantId = restaurant?.id;
  useEffect(() => {
    if (!restaurantId) return undefined;
    const tick = () => { if (document.visibilityState === "visible") refreshRatings(); };
    const id = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [restaurantId, refreshRatings]);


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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-notice-ink" />
      </div>
    );
  }

  // ── First run: no restaurant yet ───────────────────────────
  if (!restaurant) {
    return (
      <SetupRestaurant form={form} setForm={setForm} formError={formError} creating={creating} createRestaurant={createRestaurant} />
    );
  }

  const latest = ratings.slice().sort((a, b) => whenMs(b) - whenMs(a));
  const billingProps = { restaurant, plan, billing, startCheckout, openPortal };
  const financeProps = { restaurant, financeOn, financeTrial, startFinanceTrial };

  return (
    <OwnerShell
      name={restaurant.name}
      switcher={<RoomSwitcher currentId={restaurant.id} />}
      subline={plan.headline}
      current={section}
      locked={(id) => (id === "finance" && !financeOn) || (id === "recovery" && !recoveryOn)}
    >
      {section === "overview" && (
        <OverviewSection {...billingProps} {...financeProps} ratings={ratings} contacts={contacts} tickets={tickets}
          stats={stats} recoveryOn={recoveryOn} recoveryBusy={recoveryBusy} setRecovery={setRecovery}
          events={events} addNote={addNote} />
      )}
      {section === "recovery" && (
        <RecoverySection recoveryOn={recoveryOn} stats={stats} tickets={tickets} focusRating={focusRating}
          recoveryBusy={recoveryBusy} setRecovery={setRecovery} events={events} addNote={addNote} />
      )}
      {section === "activity" && (
        <ActivitySection latest={latest} tickets={tickets} threshold={restaurant.rating_threshold ?? 3} />
      )}
      {section === "finance" && <FinanceSection {...financeProps} ratings={ratings} />}
      {section === "reports" && <ReportsSection restaurant={restaurant} contacts={contacts} />}
      {section === "locations" && <LocationsSection />}
      {section === "settings" && (
        <SettingsSection {...billingProps} form={form} setForm={setForm} save={save} saving={saving} savedAt={savedAt}
          formError={formError} sendTest={sendTest} testAlert={testAlert} />
      )}
    </OwnerShell>
  );
}
