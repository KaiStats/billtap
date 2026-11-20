/**
 * One screen for everything you owe and are owed, across every group.
 *
 * Each group's balances are worked out from its own entries with the same
 * ledger code the group screen uses, so the totals here cannot disagree with
 * what you see when you open a group. Totals are kept per currency: a trip in
 * euros and a flat in dollars are two numbers, never one converted guess.
 *
 * Only groups where this phone knows which member you are can be counted.
 * The others are listed with a nudge to open them and say.
 */
import { useNavigate } from "react-router";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Clock } from "lucide-react";
import { formatCents } from "../../../shared/group-ledger.js";
import { standingLines, totalsByCurrency } from "../../../shared/standing.js";
import { CARD_STYLE } from "./ui";
import { t } from "../../../shared/i18n.js";

/**
 * @param {{ standings: ReturnType<typeof import("../../../shared/standing.js").groupStanding>[], loading?: boolean }} props
 * Standings come from src/lib/useGroupsOverview.js, so Home and this card read
 * one set of numbers.
 */
export default function SettlementCenter({ standings, loading = false }) {
  const navigate = useNavigate();
  if (loading) return <div className="h-24 rounded-2xl bg-foreground/5 animate-pulse" aria-busy="true" />;

  const known = standings.filter((r) => !r.unknownMe);
  const totals = totalsByCurrency(standings);
  const lines = standingLines(standings).map((l) => ({ ...l, text: l.dir === "owe" ? t("You owe {name}", { name: l.name }) : t("{name} owes you", { name: l.name }) }));
  const confirm = known.filter((r) => r.toConfirm > 0);
  const unknown = standings.filter((r) => r.unknownMe);
  const currencies = Object.keys(totals);

  return (
    <section className="space-y-3" aria-label={t("Settlement center")}>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl p-4" style={CARD_STYLE}>
          <p className="text-xs text-muted-foreground flex items-center gap-1"><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />{" "}{t("You owe")}</p>
          {(currencies.length ? currencies : ["USD"]).map((c) => (
            <p key={c} className="mono text-xl font-semibold tabular-nums" style={{ color: totals[c]?.owe ? "var(--money-owe)" : "hsl(var(--muted-foreground))" }}>{formatCents(totals[c]?.owe || 0, { currency: c })}</p>
          ))}
        </div>
        <div className="rounded-2xl p-4" style={CARD_STYLE}>
          <p className="text-xs text-muted-foreground flex items-center gap-1"><ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />{" "}{t("You're owed")}</p>
          {(currencies.length ? currencies : ["USD"]).map((c) => (
            <p key={c} className="mono text-xl font-semibold tabular-nums" style={{ color: totals[c]?.owed ? "var(--money-owed)" : "hsl(var(--muted-foreground))" }}>{formatCents(totals[c]?.owed || 0, { currency: c })}</p>
          ))}
        </div>
      </div>

      {confirm.map((r) => (
        <button key={`c-${r.group.id}`} type="button" onClick={() => navigate(`/g/${r.group.id}`)} className="press w-full text-left rounded-2xl p-3 flex items-center gap-3" style={{ background: "hsl(var(--notice) / 0.1)", border: "1px solid hsl(var(--notice) / 0.35)" }}>
          <Clock className="w-4 h-4 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          <span className="flex-1 text-sm"><span className="font-semibold">{r.toConfirm === 1 ? t("1 payment") : t("{n} payments", { n: r.toConfirm })}</span>{" "}{t("to confirm in {group}", { group: r.group.name })}</span>
          <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        </button>
      ))}

      {lines.length > 0 && (
        <div className="rounded-2xl divide-y divide-foreground/5" style={CARD_STYLE}>
          {lines.slice(0, 12).map((l) => (
            <button key={l.key} type="button" onClick={() => navigate(`/g/${l.group.id}`)} className="press w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-foreground/5">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{l.text}</p>
                <p className="text-xs text-muted-foreground truncate">{l.group.name}</p>
              </div>
              <span className="mono tabular-nums text-sm font-semibold" style={{ color: l.dir === "owe" ? "var(--money-owe)" : "var(--money-owed)" }}>{formatCents(l.cents, { currency: l.currency })}</span>
              <span className="text-xs font-semibold text-primary">{l.dir === "owe" ? t("Pay") : t("Remind")}</span>
            </button>
          ))}
        </div>
      )}
      {known.length > 0 && lines.length === 0 && <p className="text-sm text-muted-foreground rounded-xl p-4" style={CARD_STYLE}>{t("You're square in every group. 🎉")}</p>}
      {unknown.length > 0 && (
        <p className="text-xs text-muted-foreground">{unknown.length === 1
          ? t("Not counted yet: {groups}. Open it and tap your name.", { groups: unknown[0].group.name || t("a group") })
          : t("Not counted yet: {groups}. Open each and tap your name.", { groups: unknown.map((r) => r.group.name || t("a group")).join(", ") })}</p>
      )}
    </section>
  );
}
