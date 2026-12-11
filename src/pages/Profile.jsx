import { useState, useEffect } from "react";
import { Link } from "react-router";
import { invoke } from "@/api/functions";
import { accessToken } from "@/lib/supabase";
import { listSplits } from "@/lib/splitHistory";
import { useAuth } from "@/lib/AuthContext";
import { displayName } from "@/lib/userName";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import AppHeader from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, LogOut, User, AlertTriangle, Store, ChevronRight, CreditCard, Download } from "lucide-react";
import ErrorNotice from "@/components/ErrorNotice";
import { t } from "../../shared/i18n.js";
import LanguageSwitch from "@/components/LanguageSwitch";
import { SectionLabel } from "@/components/ui/section-label";
import { tx } from "@/lib/tx";

export default function Profile() {
  const { user, logout } = useAuth();
  const name = displayName(user);

  /**
   * The restaurant this operator owns, if they own one.
   *
   * /restaurant-dashboard was reachable only by typing the URL. Nothing links
   * to it: BottomNav lists it among the paths where it hides itself, no menu
   * names it, and the only thing that ever sent anyone there was Stripe's
   * success_url — once, on the day they paid. An operator on $149 a month who
   * closed that tab had no way back to the screen holding their review link,
   * their alert address and their guest list.
   *
   * A failure here leaves the link out rather than showing an error. A diner
   * with no restaurant gets null from the same call, so on this screen the two
   * are indistinguishable and neither is worth a message.
   */
  const [myRestaurant, setMyRestaurant] = useState(null);
  useEffect(() => {
    let alive = true;
    invoke("getMyRestaurantSummary", {})
      .then((res) => { if (alive) setMyRestaurant(res?.data?.restaurant || null); })
      .catch(() => { /* no link, no error */ });
    return () => { alive = false; };
  }, []);

  /**
   * Pro billing, self-serve.
   *
   * Pro could be bought from the pricing card and then only cancelled by
   * emailing us or deleting the whole account. This opens Stripe's customer
   * portal (cancel, change card, invoices) for the signed-in person's own
   * subscription. Shown only to someone the server says is on Pro.
   */
  const [isPro, setIsPro] = useState(false);
  const [billing, setBilling] = useState(null); // null | "opening" | "none" | "failed"
  useEffect(() => {
    let alive = true;
    invoke("getMyPlan", {})
      .then((res) => { if (alive) setIsPro(Boolean(res?.data?.pro)); })
      .catch(() => { /* treated as free: no button */ });
    return () => { alive = false; };
  }, []);
  const openProBilling = async () => {
    setBilling("opening");
    try {
      const token = await accessToken();
      const res = await fetch("/api/billing-portal", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ scope: "pro" }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.url) { window.location.href = data.url; return; }
      setBilling(data.code === "no_subscription" ? "none" : "failed");
    } catch {
      setBilling("failed");
    }
  };
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // "Download my data" (world-class spec): everything this account is tied to, as one JSON file.
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const downloadMyData = async () => {
    setExporting(true); setExportError("");
    try {
      const res = await invoke("exportMyData", {});
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `billtap-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (err) {
      setExportError(err?.message || t("Couldn't prepare your data. Try again."));
    } finally {
      setExporting(false);
    }
  };
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [activeSessionWarning, setActiveSessionWarning] = useState(false);
  const [activeSessions, setActiveSessions] = useState([]);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState(null);

  /**
   * Warn before signing out of a table that is still paying.
   *
   * Read from the local index rather than from an entity query on
   * created_by_id. That query only ever found splits made while signed in, so
   * it missed the case this warning exists for — an operator who started a
   * split as a guest, from a table tent, whose row has no owner at all. The
   * index knows which splits this device hosts because it is what holds the
   * host keys.
   */
  const handleLogoutClick = async () => {
    const hosting = listSplits().filter(s => s.role === "host" && s.status !== "completed");
    if (hosting.length > 0) {
      setActiveSessions(hosting);
      setActiveSessionWarning(true);
    } else {
      setShowLogoutConfirm(true);
    }
  };

  /**
   * Sign out, and leave the table alone.
   *
   * This used to mark every active hosted split completed on the way out. That
   * ends the split for everyone still at the table — a diner mid-payment finds
   * the bill closed — because somebody signed out on their own phone. Signing
   * out is about this browser's session and nothing else; the host key stays in
   * local storage for the same reason, so the split is still confirmable
   * afterwards.
   */
  const handleForceLogout = () => logout();

  const handleLogout = () => logout();

  const handleDeleteAccount = async () => {
    if (confirmText !== "DELETE") return;
    setDeleting(true);
    try {
      /**
       * A top-level route, not a fn-map name.
       *
       * This was invoke('deleteAccount'), which posts to /api/fn/deleteAccount,
       * and no such handler has ever existed — so the one button the privacy
       * policy points people at answered 404 for the life of the feature. It
       * sits beside /api/create-pro-checkout for the same reason that one does:
       * it acts on a person rather than on a split, so it authenticates from
       * the session and never from the body.
       *
       * The bearer is attached by hand because, unlike the fn map, nothing
       * does it for us here — without it the Worker sees an anonymous caller
       * and refuses, which is the correct answer to an unauthenticated request
       * to delete an account and a baffling one to look at.
       */
      const token = await accessToken();
      const res = await fetch('/api/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        // The same word they typed, carried through. The endpoint checks it
        // again rather than trusting that a screen asked.
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data.code === 'owns_restaurant') {
          const names = (data.restaurants || []).map((r) => r.name).filter(Boolean).join(', ');
          throw new Error(
            names
              ? t("Your account still owns {names}. Cancel or transfer it first — deleting it here would take its QR codes down mid-service.", { names })
              : t("Your account still owns a restaurant. Cancel or transfer it first — deleting it here would take its QR codes down mid-service."),
          );
        }
        throw new Error(data.error || t("Could not delete your account. Please try again."));
      }
      logout();
    } catch (error) {
      setFailure(error);
      setDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-28">
      <AppHeader
        title={t("Profile")}
        rightAction={
          <button
            onClick={handleLogoutClick}
            aria-label={t("Sign out")}
            className="p-2.5 rounded-xl text-ink-3 hover:text-destructive hover:bg-danger-muted transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogOut className="w-5 h-5" aria-hidden="true" />
          </button>
        }
      />

      {/* Hero Header */}
      {/* BillTap 2.0 (Figma "16 · Profile"): flat paper, the name in the
          display face, a gold initial instead of a glowing tile. */}
      <div className="px-5 pt-6 pb-2">
        <div className="max-w-lg mx-auto flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-primary flex items-center justify-center shrink-0 font-display text-xl font-bold text-ink" aria-hidden="true">
            {(name || user?.email || "").trim().charAt(0).toUpperCase() || <User className="w-7 h-7 text-ink" />}
          </div>
          {/* The name Google sent, else the email as the heading: this said
              "You" for everyone, because it read a field Supabase never sets. */}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-ink tracking-tight break-words">{name || user?.email || t("You")}</h1>
            {name && user?.email && <p className="text-ink-2 text-sm mt-0.5 break-all">{user.email}</p>}
          </div>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-5 py-5 space-y-4">

        {/* The way back to the owner dashboard. Only for operators — a diner
            gets null from getMyRestaurantSummary and sees nothing here. */}
        {myRestaurant && (
          <Link
            to="/restaurant-dashboard"
            className="w-full flex items-center gap-3 px-5 py-4 rounded-2xl font-semibold text-left transition-colors bg-warning-muted border border-warning/25 text-notice-ink hover:border-warning/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Store className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block truncate">{myRestaurant.name || t("Your restaurant")}</span>
              <span className="block text-xs font-normal text-notice-ink">
                {t("Owner dashboard — settings, ratings, guest list")}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
          </Link>
        )}

        {/* One settings card: billing, language and sign out as rows. */}
        <div className="rounded-2xl overflow-hidden divide-y divide-card-edge bg-card-fill border border-card-edge shadow-surface">
        {isPro && (
          <div>
            <button
              onClick={openProBilling}
              disabled={billing === "opening"}
              className="press w-full flex items-center gap-3 px-5 py-4 min-h-16 font-semibold text-left text-ink transition-colors hover:bg-secondary disabled:opacity-60"
            >
              <CreditCard className="w-5 h-5 shrink-0 text-ink-2" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block">{billing === "opening" ? t("Opening billing…") : t("Manage Pro billing or cancel")}</span>
                <span className="block text-xs font-normal text-ink-2">{t("Change card, see invoices, or cancel. Handled by Stripe.")}</span>
              </span>
              <ChevronRight className="w-5 h-5 shrink-0 text-ink-3" aria-hidden="true" />
            </button>
            {(billing === "none" || billing === "failed") && (
              <p role="alert" className="px-5 pb-4 text-sm text-ink-2">
                {billing === "none"
                  ? t("There is no card subscription on this account to manage. Questions? ")
                  : t("Couldn't open billing just now. Try again, or email ")}
                <a href="mailto:hello@billtap.app" className="text-link underline underline-offset-4">hello@billtap.app</a>
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-5 py-3 min-h-16">
          <span className="font-semibold text-ink">{t("Language")}</span>
          <LanguageSwitch />
        </div>

        {/* Sign Out Button */}
        <button
          onClick={handleLogoutClick}
          className="press w-full flex items-center justify-between gap-3 px-5 py-4 min-h-16 font-semibold text-ink transition-colors text-left hover:bg-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {t("Sign out")}
          <LogOut className="w-5 h-5 text-ink-2" aria-hidden="true" />
        </button>
        </div>

        {/* Your data: a copy of everything this account is tied to (privacy law: export as well as delete). */}
        {user && (
          <div className="rounded-2xl p-5 space-y-3 bg-card-fill border border-card-edge shadow-surface">
            <SectionLabel as="h2">{t("Your data")}</SectionLabel>
            <p className="text-sm text-ink-2">{t("Download a copy of everything your account holds: your profile, your groups and every expense in them, and the bills you split.")}</p>
            <button
              type="button"
              onClick={downloadMyData}
              disabled={exporting}
              className="press w-full flex items-center justify-center gap-2 px-4 h-12 rounded-xl bg-card-fill border border-card-edge text-ink font-semibold hover:bg-canvas-2 disabled:opacity-60"
            >
              <Download className="w-5 h-5" aria-hidden="true" />
              {exporting ? t("Preparing your data…") : t("Download my data")}
            </button>
            {exportError && <p className="text-sm text-error-ink" role="alert">{exportError}</p>}
          </div>
        )}

        {/* Danger Zone */}
        <div className="rounded-2xl p-5 space-y-4 bg-card-fill border border-card-edge shadow-surface">
          <div className="flex items-center gap-2 text-error-ink">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            <SectionLabel as="h2" className="text-error-ink">{t("Danger zone")}</SectionLabel>
          </div>

          {!showDeleteConfirm ? (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="w-full flex items-center justify-center gap-2 px-4 h-12 rounded-xl bg-card-fill border border-destructive/60 text-error-ink hover:bg-danger-muted transition-colors font-semibold"
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
              {t("Delete account")}
            </button>
          ) : (
            <div className="space-y-4">
              <div className="bg-danger-muted rounded-xl p-4 border border-destructive/20">
                <div className="font-semibold text-danger-muted-foreground text-sm mb-2">{t("This will permanently delete:")}</div>
                <ul className="text-xs text-danger-muted-foreground space-y-1 list-disc list-inside">
                  <li>{t("Your account and profile")}</li>
                  <li>{t("All bill split history")}</li>
                  <li>{t("Payment records")}</li>
                </ul>
              </div>
              <p className="text-sm text-ink-2">
                {tx("Type {word} to permanently delete your account.", { word: <strong className="mono text-ink">DELETE</strong> })}
              </p>
              <Input
                type="text"
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                placeholder={t("Type DELETE to confirm")}
                aria-label={t("Type DELETE to confirm account deletion")}
                className="rounded-xl border-destructive/40 focus-visible:border-destructive focus-visible:ring-destructive/50"
                autoFocus
              />
              {/*
                Above the buttons, because a failure here leaves the account
                intact and the person needs to see that before deciding whether
                to press Delete again.
              */}
              <ErrorNotice error={failure} onDismiss={() => setFailure(null)} />

              <div className="flex gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => { setShowDeleteConfirm(false); setConfirmText(""); }}
                  className="flex-1 h-12 rounded-xl border-card-edge bg-card-fill text-ink"
                  aria-label={t("Cancel account deletion")}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  onClick={handleDeleteAccount}
                  disabled={confirmText !== "DELETE" || deleting}
                  className="flex-1 h-12 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold disabled:opacity-40"
                  aria-label={t("Confirm account deletion")}
                >
                  {deleting ? t("Deleting…") : t("Delete account")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Both were hand-built overlays: no dialog role, focus left behind on
          the page, Escape did nothing. ConfirmDialog is Radix's AlertDialog.
          And the hosting one's button said "End & Sign Out" under a sentence
          saying signing out does NOT end the split; it only signs out. */}
      <ConfirmDialog
        open={activeSessionWarning}
        onOpenChange={setActiveSessionWarning}
        title={t("Active split in progress")}
        description={activeSessions.length > 1
          ? t("You're hosting {n} bill splits that are still being paid. Signing out won't end them — the splits stay open and this phone can still confirm payments.", { n: activeSessions.length })
          : t("You're hosting a bill split that is still being paid. Signing out won't end it — the split stays open and this phone can still confirm payments.")}
        cancelLabel={t("Stay")}
        confirmLabel={t("Sign out anyway")}
        tone="destructive"
        onConfirm={handleForceLogout}
      />

      <ConfirmDialog
        open={showLogoutConfirm}
        onOpenChange={setShowLogoutConfirm}
        title={t("Sign out of BillTap?")}
        description={t("You can sign back in anytime.")}
        cancelLabel={t("Cancel")}
        confirmLabel={t("Sign out")}
        tone="destructive"
        onConfirm={handleLogout}
      />
    </div>
  );
}