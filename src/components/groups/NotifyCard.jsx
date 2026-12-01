/**
 * "Notify me on this phone": push notifications for this group, as the member
 * this phone says it is (worker/routes/fn/group-push.js).
 *
 * Asked only when the person taps it, never on load. Hidden when the server
 * has no keys yet or the browser cannot do push. On an iPhone that only works
 * once BillTap is added to the Home Screen, and the card says so.
 */
import { useEffect, useState } from "react";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { invoke } from "@/api/functions";
import { t } from "../../../shared/i18n.js";

/** The browser's base64url public key as the bytes pushManager wants. */
export function keyBytes(b64url) {
  const s = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const canPush = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

export default function NotifyCard({ groupId, me }) {
  const [state, setState] = useState({ ready: false, available: false, on: false, busy: false, error: "", key: null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = (await invoke("getPushConfig", {})).data;
        if (!cfg?.available) { if (!cancelled) setState((s) => ({ ...s, ready: true, available: false })); return; }
        let on = false;
        if (canPush()) {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager.getSubscription();
          if (sub) on = Boolean((await invoke("getGroupPush", { group_id: groupId, endpoint: sub.endpoint })).data?.subscribed);
        }
        if (!cancelled) setState((s) => ({ ...s, ready: true, available: true, on, key: cfg.public_key }));
      } catch {
        if (!cancelled) setState((s) => ({ ...s, ready: true, available: false }));
      }
    })();
    return () => { cancelled = true; };
  }, [groupId]);

  if (!state.ready || !state.available) return null;

  if (!canPush()) {
    return (
      <p className="text-xs text-muted-foreground rounded-xl px-4 py-3 bg-card-fill border border-card-edge shadow-surface">
        {isIos() ? t("To get notifications on iPhone, add BillTap to your Home Screen (Share, then Add to Home Screen) and open it from there.") : t("This browser can't show notifications.")}
      </p>
    );
  }

  const turnOn = async () => {
    setState((s) => ({ ...s, busy: true, error: "" }));
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error(t("Notifications are blocked for this site in your browser settings."));
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(state.key) });
      await invoke("subscribeGroupPush", { group_id: groupId, member_id: me, subscription: sub.toJSON() });
      setState((s) => ({ ...s, busy: false, on: true }));
    } catch (err) {
      setState((s) => ({ ...s, busy: false, error: err?.message || t("Couldn't turn notifications on.") }));
    }
  };

  const turnOff = async () => {
    setState((s) => ({ ...s, busy: true, error: "" }));
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      // The phone's subscription stays for other groups; only this group stops.
      if (sub) await invoke("unsubscribeGroupPush", { group_id: groupId, endpoint: sub.endpoint });
      setState((s) => ({ ...s, busy: false, on: false }));
    } catch (err) {
      setState((s) => ({ ...s, busy: false, error: err?.message || t("Couldn't turn them off.") }));
    }
  };

  return (
    <section className="rounded-2xl p-4 flex items-center gap-3 bg-card-fill border border-card-edge shadow-surface" aria-label={t("Notifications")}>
      {state.on ? <Bell className="w-5 h-5 text-primary shrink-0" aria-hidden="true" /> : <BellOff className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-foreground">{state.on ? t("Notifications on for this phone") : t("Notify me on this phone")}</p>
        <p className="text-xs text-muted-foreground">{t("New expenses you're in, payments to confirm, and comments.")}</p>
        {state.error && <p className="text-xs mt-1 text-error-ink" role="alert">{state.error}</p>}
      </div>
      <button type="button" disabled={state.busy} onClick={state.on ? turnOff : turnOn} className="press h-9 px-3 rounded-lg border border-border text-sm font-semibold hover:bg-foreground/5 disabled:opacity-60">
        {state.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : state.on ? t("Turn off") : t("Turn on")}
      </button>
    </section>
  );
}
