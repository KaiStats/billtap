/**
 * Where the links in group reminder emails land.
 *
 *   /reminders#c=<token>   confirm weekly reminders (from the confirmation email)
 *   /reminders#u=<token>   stop them (from any weekly reminder)
 *
 * The token is in the fragment, which browsers never send to a server, so it
 * stays out of access logs and Referer headers. And nothing happens on load:
 * the person taps a button. Corporate mail scanners open every link in an
 * email to check it, and a link that confirmed on a GET would be confirmed by
 * the scanner, turning "nothing is sent until you confirm" into a promise this
 * page broke. A scanner does not tap buttons.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { invoke } from "@/api/functions";
import Seo from "@/components/Seo";
import { t } from "../../shared/i18n.js";

function readHash() {
  const m = /^#([cu])=([A-Za-z0-9_-]{30,64})$/.exec(window.location.hash || "");
  return m ? { kind: m[1] === "c" ? "confirm" : "stop", token: m[2] } : null;
}

export default function Reminders() {
  const [link] = useState(readHash);
  const [result, setResult] = useState(/** @type {null | { ok: boolean, text: string, groupId?: string|null }} */ (null));
  const [busy, setBusy] = useState(false);

  // Out of the address bar once read, so a screenshot or a shared tab does not carry it.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  const act = async () => {
    setBusy(true);
    try {
      if (link.kind === "confirm") {
        const r = await invoke("confirmGroupReminders", { token: link.token });
        setResult({ ok: true, text: (r.data.group_name ? t("You're set. You'll get a weekly email when you owe money in “{group}”.", { group: r.data.group_name }) : t("You're set. You'll get a weekly email when you owe money.")), groupId: r.data.group_id });
      } else {
        const r = await invoke("unsubscribeGroupReminders", { token: link.token });
        setResult({ ok: true, text: t("Done. You won't get any more reminder emails from this group."), groupId: r.data.group_id });
      }
    } catch (err) {
      setResult({ ok: false, text: err?.message || t("That didn't work. Try the link again.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-5 pt-16 pb-24 text-center space-y-5">
      <Seo title={t("Group reminders · BillTap")} description="Confirm or stop weekly group reminder emails." path="/reminders" noindex />
      {!link && (
        <>
          <h1 className="text-xl font-bold text-foreground">{t("This link is incomplete")}</h1>
          <p className="text-muted-foreground">{t("Open it again from the email, or copy the whole link into your browser.")}</p>
        </>
      )}
      {link && !result && (
        <>
          <h1 className="text-xl font-bold text-foreground">{link.kind === "confirm" ? t("Turn on weekly reminders?") : t("Stop weekly reminders?")}</h1>
          <p className="text-muted-foreground">
            {link.kind === "confirm"
              ? t("You'll get one email a week when you owe money in this group. Every email has a link to stop them.")
              : t("You won't get any more reminder emails from this group. The group itself is not changed.")}
          </p>
          <button type="button" onClick={act} disabled={busy} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold disabled:opacity-60">
            {busy ? t("One moment…") : link.kind === "confirm" ? t("Confirm reminders") : t("Stop reminders")}
          </button>
        </>
      )}
      {result && (
        <>
          <h1 className="text-xl font-bold text-foreground">{result.ok ? (link?.kind === "confirm" ? t("Reminders on") : t("Reminders stopped")) : t("Something went wrong")}</h1>
          <p className="text-muted-foreground" role="status">{result.text}</p>
          {result.groupId && (
            <Link to={`/g/${result.groupId}`} className="press inline-flex items-center justify-center px-5 h-11 rounded-xl border border-border font-semibold">{t("Open the group")}</Link>
          )}
        </>
      )}
    </div>
  );
}
