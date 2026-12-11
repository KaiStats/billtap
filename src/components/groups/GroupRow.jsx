/**
 * One group in Home's list (premium redesign, Dec 2026): a quiet kind mark,
 * the name, how many people and when it last moved, and where you stand in it.
 * A row on a hairline list, not a card.
 *
 * Where you stand is the group's standing from shared/standing.js (netByCurrency
 * over totalsByCurrency), the same numbers the group screen settles, so this
 * row can never disagree with it. Until the group's ledger has loaded the row
 * shows what this phone remembers and no figure.
 */
import { ChevronRight, Eye, Heart, Home as HomeIcon, Plane, Users } from "lucide-react";
import { formatCents } from "../../../shared/group-ledger.js";
import { netByCurrency, totalsByCurrency } from "../../../shared/standing.js";
import { dateLocale, t } from "../../../shared/i18n.js";

const KIND_ICON = { home: HomeIcon, trip: Plane, couple: Heart, other: Users };

/** "today", "yesterday", "3 days ago", or a date for anything older than a month. */
export function whenLabel(at, now = Date.now()) {
  if (!at) return "";
  const day = String(at).slice(0, 10);
  const then = Date.parse(`${day}T12:00:00Z`);
  if (Number.isNaN(then)) return "";
  const days = Math.round((Date.parse(`${new Date(now).toISOString().slice(0, 10)}T12:00:00Z`) - then) / 864e5);
  if (days <= 0) return t("today");
  if (days === 1) return t("yesterday");
  if (days < 30) return t("{n} days ago", { n: days });
  return new Date(then).toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });
}

/**
 * @param {{
 *   group: { id: string, name?: string, kind?: string, members?: number, edit_key?: string, creator?: boolean },
 *   detail?: { group: any, entries: any[] } | null,
 *   standing?: { unknownMe: boolean, owe: { cents: number }[], owed: { cents: number }[], currency: string } | null,
 *   lastAt?: string,
 *   onOpen: () => void,
 * }} props
 */
export default function GroupRow({ group, detail = null, standing = null, lastAt = "", onOpen }) {
  const Icon = KIND_ICON[group.kind] || Users;
  const count = detail ? detail.group.members.filter((m) => !m.left).length : group.members || 0;
  const currency = detail?.group.currency || standing?.currency || "USD";
  const net = standing && !standing.unknownMe ? (netByCurrency(totalsByCurrency([standing]))[standing.currency] ?? 0) : null;
  const viewOnly = !(group.edit_key || group.creator);

  return (
    <button
      type="button"
      // A row, not a control: exempt from the 40px desktop cap in index.css.
      data-no-constraint
      onClick={onOpen}
      className="press group -mx-2 flex w-[calc(100%+1rem)] items-center gap-3.5 rounded-lg px-2 py-3.5 text-left transition-colors hover:bg-canvas-2/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className={`kind-tile kind-${group.kind || "other"} flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]`} aria-hidden="true">
        <Icon className="kind-icon h-[18px] w-[18px]" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{group.name || t("Group")}</span>
        <span className="mt-0.5 block truncate text-[13px] text-ink-2">
          {count === 1 ? t("1 person") : t("{n} people", { n: count })}
          {lastAt ? ` · ${whenLabel(lastAt)}` : ""}
        </span>
      </span>
      <span className="shrink-0 text-right">
        {net === 0 && <span className="text-[13px] font-medium text-ink-2">{t("settled")}</span>}
        {net !== null && net !== 0 && (
          <>
            <span className={`amount block text-[15px] font-medium ${net > 0 ? "text-owed" : "text-owe"}`}>{formatCents(Math.abs(net), { currency })}</span>
            <span className="block text-[12px] text-ink-3">{net > 0 ? t("you're owed") : t("you owe")}</span>
          </>
        )}
        {net === null && viewOnly && (
          <span className="inline-flex items-center gap-1 text-[13px] text-ink-2"><Eye className="h-3.5 w-3.5" aria-hidden="true" />{t("View only")}</span>
        )}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
    </button>
  );
}
