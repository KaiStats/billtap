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
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Clock } from "lucide-react";
import { balances, formatCents, pendingPayments, simplifyDebts } from "../../../shared/group-ledger.js";
import { invoke } from "@/api/functions";
import { getEditKey, getMe } from "@/lib/groupStore";
import { CARD_STYLE } from "./ui";

/** At most this many groups are read on open; a person with more opens them one by one. */
const MAX_GROUPS = 20;

export default function SettlementCenter({ groups }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const results = await Promise.all(groups.slice(0, MAX_GROUPS).map(async (g) => {
        const me = getMe(g.id);
        if (!me) return { group: g, unknownMe: true };
        try {
          const res = await invoke("getGroup", { group_id: g.id, edit_key: getEditKey(g.id) || undefined });
          const { group, entries, can_edit } = res.data;
          const ids = group.members.map((m) => m.id);
          const plan = simplifyDebts(balances(ids, entries), ids);
          const nameOf = (id) => group.members.find((m) => m.id === id)?.name || "Someone";
          // Only someone who keeps the books can confirm, so only they are asked to.
          const toConfirm = can_edit ? pendingPayments(entries).length : 0;
          return {
            group: { ...g, name: group.name },
            currency: group.currency || "USD",
            owe: plan.filter((p) => p.from === me).map((p) => ({ ...p, name: nameOf(p.to) })),
            owed: plan.filter((p) => p.to === me).map((p) => ({ ...p, name: nameOf(p.from) })),
            toConfirm,
          };
        } catch {
          return null;
        }
      }));
      if (!cancelled) setRows(results.filter(Boolean));
    })();
    return () => { cancelled = true; };
  }, [groups]);

  if (!rows) return <div className="h-24 rounded-2xl bg-foreground/5 animate-pulse" aria-busy="true" />;

  const known = rows.filter((r) => !r.unknownMe);
  const totals = {};
  for (const r of known) {
    totals[r.currency] ??= { owe: 0, owed: 0 };
    totals[r.currency].owe += r.owe.reduce((s, p) => s + p.cents, 0);
    totals[r.currency].owed += r.owed.reduce((s, p) => s + p.cents, 0);
  }
  const lines = known.flatMap((r) => [
    ...r.owe.map((p) => ({ key: `${r.group.id}-o-${p.to}`, dir: "owe", text: `You owe ${p.name}`, cents: p.cents, currency: r.currency, group: r.group })),
    ...r.owed.map((p) => ({ key: `${r.group.id}-d-${p.from}`, dir: "owed", text: `${p.name} owes you`, cents: p.cents, currency: r.currency, group: r.group })),
  ]).sort((a, b) => b.cents - a.cents);
  const confirm = known.filter((r) => r.toConfirm > 0);
  const unknown = rows.filter((r) => r.unknownMe);
  const currencies = Object.keys(totals);

  return (
    <section className="space-y-3" aria-label="Settlement center">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl p-4" style={CARD_STYLE}>
          <p className="text-xs text-muted-foreground flex items-center gap-1"><ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" /> You owe</p>
          {(currencies.length ? currencies : ["USD"]).map((c) => (
            <p key={c} className="mono text-xl font-semibold tabular-nums" style={{ color: "var(--money-owe)" }}>{formatCents(totals[c]?.owe || 0, { currency: c })}</p>
          ))}
        </div>
        <div className="rounded-2xl p-4" style={CARD_STYLE}>
          <p className="text-xs text-muted-foreground flex items-center gap-1"><ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" /> You&apos;re owed</p>
          {(currencies.length ? currencies : ["USD"]).map((c) => (
            <p key={c} className="mono text-xl font-semibold tabular-nums" style={{ color: "var(--money-owed)" }}>{formatCents(totals[c]?.owed || 0, { currency: c })}</p>
          ))}
        </div>
      </div>

      {confirm.map((r) => (
        <button key={`c-${r.group.id}`} type="button" onClick={() => navigate(`/g/${r.group.id}`)} className="press w-full text-left rounded-2xl p-3 flex items-center gap-3" style={{ background: "hsl(var(--notice) / 0.1)", border: "1px solid hsl(var(--notice) / 0.35)" }}>
          <Clock className="w-4 h-4 shrink-0" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
          <span className="flex-1 text-sm"><span className="font-semibold">{r.toConfirm} payment{r.toConfirm === 1 ? "" : "s"}</span> to confirm in {r.group.name}</span>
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
              <span className="text-xs font-semibold text-primary">{l.dir === "owe" ? "Pay" : "Remind"}</span>
            </button>
          ))}
        </div>
      )}
      {known.length > 0 && lines.length === 0 && <p className="text-sm text-muted-foreground rounded-xl p-4" style={CARD_STYLE}>You&apos;re square in every group. 🎉</p>}
      {unknown.length > 0 && (
        <p className="text-xs text-muted-foreground">Not counted yet: {unknown.map((r) => r.group.name || "a group").join(", ")}. Open {unknown.length === 1 ? "it" : "each"} and tap your name.</p>
      )}
    </section>
  );
}
