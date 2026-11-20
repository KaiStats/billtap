import { useState, useEffect } from "react";
import { Link } from "react-router";
import { invoke } from "@/api/functions";
import { accessToken } from "@/lib/supabase";
import { listSplits } from "@/lib/splitHistory";
import { useAuth } from "@/lib/AuthContext";
import AppHeader from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, LogOut, User, AlertTriangle, Store, ChevronRight, CreditCard } from "lucide-react";
import ErrorNotice from "@/components/ErrorNotice";
import { t } from "../../shared/i18n.js";
import LanguageSwitch from "@/components/LanguageSwitch";
import { tx } from "@/lib/tx";

export default function Profile() {
  const { user, logout } = useAuth();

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
  const handleForceLogout = () => {
    logout();
  };

  const handleLogout = () => {
    logout();
  };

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
            className="p-2 rounded-xl text-foreground/40 hover:text-destructive hover:bg-danger-muted transition-colors"
          >
            <LogOut className="w-5 h-5" aria-hidden="true" />
          </button>
        }
      />

      {/* Hero Header */}
      <div
        className="relative overflow-hidden px-5 pt-8 pb-8"
        style={{ background: 'linear-gradient(165deg, hsl(var(--background)) 0%, hsl(var(--card)) 100%)' }}
      >
        <div className="absolute inset-0 pointer-events-none">
          <div style={{ position: 'absolute', top: '-20%', right: '-10%', width: '40vw', height: '40vw', maxWidth: 220, maxHeight: 220, borderRadius: '50%', background: 'radial-gradient(circle, hsl(var(--primary) / 0.28) 0%, transparent 70%)', filter: 'blur(40px)' }} />
        </div>
        <div className="relative z-10 max-w-lg mx-auto flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center shrink-0 shadow-glow">
            <User className="w-8 h-8 text-primary-foreground" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground tracking-tight">{user?.full_name || t("You")}</h1>
            <p className="text-foreground/50 text-sm mt-0.5">{user?.email}</p>
          </div>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-5 py-5 space-y-4">

        {/* The way back to the owner dashboard. Only for operators — a diner
            gets null from getMyRestaurantSummary and sees nothing here. */}
        {myRestaurant && (
          <Link
            to="/restaurant-dashboard"
            className="w-full flex items-center gap-3 px-5 py-4 rounded-2xl font-semibold text-left transition-all"
            style={{ background: 'hsl(var(--notice) / 0.1)', border: '1px solid hsl(var(--notice) / 0.3)', color: 'var(--notice-text)' }}
          >
            <Store className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block truncate">{myRestaurant.name || t("Your restaurant")}</span>
              <span className="block text-xs font-normal" style={{ color: 'var(--notice-text)', opacity: 0.75 }}>
                {t("Owner dashboard — settings, ratings, guest list")}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
          </Link>
        )}

        {isPro && (
          <div>
            <button
              onClick={openProBilling}
              disabled={billing === "opening"}
              className="press w-full flex items-center gap-3 px-5 py-4 rounded-2xl font-semibold text-left text-foreground transition-all disabled:opacity-60"
              style={{ background: 'var(--card-fill)', border: '1px solid hsl(var(--foreground) / 0.1)' }}
            >
              <CreditCard className="w-5 h-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block">{billing === "opening" ? t("Opening billing…") : t("Manage Pro billing or cancel")}</span>
                <span className="block text-xs font-normal text-muted-foreground">{t("Change card, see invoices, or cancel. Handled by Stripe.")}</span>
              </span>
              <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
            {(billing === "none" || billing === "failed") && (
              <p role="alert" className="mt-2 px-1 text-sm text-muted-foreground">
                {billing === "none"
                  ? t("There is no card subscription on this account to manage. Questions? ")
                  : t("Couldn't open billing just now. Try again, or email ")}
                <a href="mailto:hello@billtap.app" className="text-primary underline underline-offset-4">hello@billtap.app</a>
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-sm font-semibold text-foreground">{t("Language")}</span>
          <LanguageSwitch />
        </div>

        {/* Sign Out Button */}
        <button
          onClick={handleLogoutClick}
          className="press w-full flex items-center gap-3 px-5 py-4 rounded-2xl font-semibold text-destructive transition-all text-left"
          style={{ background: 'var(--card-fill)', border: '1px solid hsl(var(--destructive) / 0.2)' }}
          onMouseEnter={e => e.currentTarget.style.border = '1px solid hsl(var(--destructive) / 0.4)'}
          onMouseLeave={e => e.currentTarget.style.border = '1px solid hsl(var(--destructive) / 0.2)'}
        >
          <LogOut className="w-5 h-5" aria-hidden="true" />
          {t("Sign Out")}
        </button>

        {/* Danger Zone */}
        <div
          className="rounded-2xl p-5 space-y-4"
          style={{ background: 'var(--card-fill)', border: '1px solid hsl(var(--destructive) / 0.15)' }}
        >
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            <span className="font-bold text-lg">{t("Danger Zone")}</span>
          </div>

          {!showDeleteConfirm ? (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="w-full flex items-center gap-3 px-4 py-3 min-h-[44px] rounded-xl bg-danger-muted text-danger-muted-foreground hover:bg-destructive/20 active:bg-destructive/30 transition-colors font-medium"
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
              {t("Delete Account")}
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
              <p className="text-sm text-muted-foreground">
                {tx("Type {word} to permanently delete your account.", { word: <strong className="text-foreground">DELETE</strong> })}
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
                  className="flex-1 h-11 rounded-xl"
                  aria-label={t("Cancel account deletion")}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  onClick={handleDeleteAccount}
                  disabled={confirmText !== "DELETE" || deleting}
                  className="flex-1 h-11 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground font-bold disabled:opacity-40"
                  aria-label={t("Confirm account deletion")}
                >
                  {deleting ? t("Deleting…") : t("Delete Account")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active Session Warning Dialog */}
      {activeSessionWarning && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs p-4 pb-8">
          <div className="bg-card rounded-2xl p-6 w-full max-w-sm shadow-xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-warning-muted flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-warning" aria-hidden="true" />
              </div>
              <div>
                <div className="font-bold text-foreground">{t("Active split in progress")}</div>
                <div className="text-sm text-muted-foreground">
                  {activeSessions.length > 1
                    ? t("You're hosting {n} bill splits that are still being paid. Signing out won't end them — the splits stay open and this phone can still confirm payments.", { n: activeSessions.length })
                    : t("You're hosting a bill split that is still being paid. Signing out won't end it — the split stays open and this phone can still confirm payments.")}
                </div>
              </div>
            </div>
            <div className="flex gap-3 pt-1">
              <Button variant="outline" onClick={() => setActiveSessionWarning(false)} className="flex-1 h-11 rounded-xl">{t("Stay")}</Button>
              <Button onClick={handleForceLogout} className="flex-1 h-11 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground font-bold">
                {t("End & Sign Out")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Sign Out Confirmation Dialog */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs p-4 pb-8">
          <div className="bg-card rounded-2xl p-6 w-full max-w-sm shadow-xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-danger-muted flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5 text-destructive" aria-hidden="true" />
              </div>
              <div>
                <div className="font-bold text-foreground">{t("Sign out of BillTap?")}</div>
                <div className="text-sm text-muted-foreground">{t("You can sign back in anytime.")}</div>
              </div>
            </div>
            <div className="flex gap-3 pt-1">
              <Button variant="outline" onClick={() => setShowLogoutConfirm(false)} className="flex-1 h-11 rounded-xl">{t("Cancel")}</Button>
              <Button onClick={handleLogout} className="flex-1 h-11 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground font-bold">
                {t("Sign Out")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}