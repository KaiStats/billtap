/**
 * "Email me when I owe money here": a member opting in to the group's weekly
 * reminder, from their own link.
 *
 * Shown only when the bookkeeper has turned reminders on for the group and
 * this deployment can send them. The address is typed by the person it
 * belongs to, confirmed from their own inbox, and never shown back in full,
 * not even to them. See docs/GROUP-REMINDERS.md.
 */
import { useState } from "react";
import { Bell, BellRing, MailCheck } from "lucide-react";
import { WEEKDAYS } from "../../../shared/group-reminders.js";
import { formatCents } from "../../../shared/group-ledger.js";
import { invoke } from "@/api/functions";
import { turnstileHeaders } from "@/lib/turnstile";
import { inputBase } from "./ui";
import { t, weekdayName } from "../../../shared/i18n.js";

/**
 * @param {{
 *   groupId: string, me: string, currency: string,
 *   policy: { weekday: number, min_cents: number } | null,
 *   state: null | { available: boolean, mine: string, email: string|null },
 *   onChange: (s: { available: boolean, mine: string, email: string|null }) => void,
 * }} props
 */
export default function RemindersCard({ groupId, me, policy, currency, state, onChange }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!policy || !state?.available) return null;

  const day = weekdayName(policy.weekday, WEEKDAYS[policy.weekday]);
  const threshold = policy.min_cents > 0 ? " " + t("owe {amount} or more", { amount: formatCents(policy.min_cents, { currency }) }) : " " + t("owe anything");

  if (state.mine === "on") {
    return (
      <div className="rounded-2xl p-4 flex items-start gap-3 bg-card-fill border border-card-edge shadow-surface" role="status">
        <BellRing className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-semibold text-foreground">{t("Weekly reminders are on")}</p>
          <p className="text-muted-foreground">{t("To {email}, on {day}s when you{threshold}. Every email has a link to stop them.", { email: state.email, day: day, threshold: threshold })}</p>
        </div>
      </div>
    );
  }

  if (state.mine === "pending") {
    return (
      <div className="rounded-2xl p-4 flex items-start gap-3 bg-card-fill border border-card-edge shadow-surface" role="status">
        <MailCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-semibold text-foreground">{t("Check your inbox")}</p>
          <p className="text-muted-foreground">{t("We sent a confirmation link to {email}. Nothing else is sent until you tap it.", { email: state.email })}</p>
          <button type="button" className="mt-1 underline underline-offset-2 text-muted-foreground" onClick={() => onChange({ ...state, mine: "none" })}>{t("Use a different address")}</button>
        </div>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const headers = await turnstileHeaders();
      const r = await invoke("subscribeGroupReminders", { group_id: groupId, member_id: me, email }, { headers });
      onChange({ ...state, mine: r.data.mine, email: r.data.email });
      setEmail("");
    } catch (err) {
      setError(err?.message || "Couldn't send the confirmation. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="rounded-2xl p-4 space-y-3 bg-card-fill border border-card-edge shadow-surface" onSubmit={submit}>
      <div className="flex items-start gap-3">
        <Bell className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-semibold text-foreground">{t("Get a reminder on {day}s", { day: day })}</p>
          <p className="text-muted-foreground">{t("One email a week when you{threshold}, with what you owe and how to pay. Only you see your address.", { threshold: threshold })}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <input
          type="email"
          required
          autoComplete="email"
          aria-label={t("Your email for weekly reminders")}
          className={`${inputBase} h-10 flex-1 min-w-0`}
          placeholder="you@example.com"
          value={email}
          maxLength={254}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button type="submit" disabled={busy} className="press h-10 px-4 shrink-0 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60">
          {busy ? t("Sending…") : t("Remind me")}
        </button>
      </div>
      {error && <p className="text-sm text-error-ink" role="alert">{t(error)}</p>}
    </form>
  );
}
