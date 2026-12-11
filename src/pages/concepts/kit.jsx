/**
 * Shared data and small pieces for the three design concepts (internal
 * prototypes at /concepts/a, /b, /c; Dec 2026 design review). They read the
 * same hooks and shared/ functions as the real Home, so every figure on them is
 * real: nothing here adds money up except through shared/ (standing.js,
 * spending.js, group-ledger.js), and nothing writes.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRightLeft, Car, Heart, Home as HomeIcon, Plane, Receipt, ShoppingBasket, Ticket, Tv, Users, Utensils, Zap, Wrench,
} from "lucide-react";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import { useMyGroups } from "@/lib/useMyGroups";
import { useGroupsOverview } from "@/lib/useGroupsOverview";
import { firstName as firstNameOf } from "@/lib/userName";
import { categoryLabel, formatCents, localDate, nextDate, pendingPayments, spendingSummary } from "../../../shared/group-ledger.js";
import { entryEffect, groupOutstanding, netByCurrency, standingLines, totalsByCurrency } from "../../../shared/standing.js";
import { monthRange, periodChange, yourSpending } from "../../../shared/spending.js";

export const KIND_ICON = { home: HomeIcon, trip: Plane, couple: Heart, other: Users };
export const KIND_LABEL = { home: "Household", trip: "Trip", couple: "Couple", other: "Group" };
export const CAT_ICON = {
  rent: HomeIcon, utilities: Zap, groceries: ShoppingBasket, dining: Utensils, travel: Plane, transport: Car,
  entertainment: Ticket, subscriptions: Tv, household: Wrench, other: Receipt, payment: ArrowRightLeft,
};
/** Restrained category tints (theme tokens), for the banking concept's tiles. */
export const CAT_TINT = {
  rent: "--cat-sky", utilities: "--cat-tangerine", groceries: "--cat-lime", dining: "--cat-pink", travel: "--cat-sky",
  transport: "--cat-violet", entertainment: "--cat-gold", subscriptions: "--cat-violet", household: "--cat-tangerine", other: "--cat-gold",
};

export const money = (cents, currency = "USD", sign = false) => formatCents(cents, { currency, sign });

const DAY = 864e5;
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
/** "Today", "Yesterday", "Wednesday", or "Nov 28". */
export function dayHeading(day, today = localDate()) {
  const diff = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / DAY);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  const d = new Date(`${day}T12:00:00Z`);
  if (diff < 7) return d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
export const shortDate = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Everything the concepts show, from the real hooks. */
export function useConceptData() {
  const { user, isAuthenticated } = useAuth();
  const { groups } = useMyGroups();
  const overview = useGroupsOverview(groups);
  const { data: mySplits = [] } = useQuery({
    queryKey: ["my-splits", isAuthenticated],
    queryFn: async () => (isAuthenticated ? (await invoke("listMySplits", {}))?.data?.splits || [] : []),
    staleTime: 60_000,
  });
  const today = localDate();

  return useMemo(() => {
    const { loaded, standings } = overview;
    const totals = totalsByCurrency(standings);
    const cur = Object.keys(totals)[0] || "USD";
    const net = netByCurrency(totals)[cur] || 0;
    const owed = totals[cur]?.owed || 0;
    const owe = totals[cur]?.owe || 0;

    // Your share of spending, month by month (shared/spending.js), last six months.
    const months = [5, 4, 3, 2, 1, 0].map((back) => {
      const r = monthRange(today, -back);
      const by = yourSpending({ loaded, splits: mySplits, from: r.from, to: r.to }).currencies[cur];
      return {
        month: r.month,
        label: new Date(`${r.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
        long: new Date(`${r.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }),
        total: by?.total || 0,
        byCategory: by?.byCategory || [],
      };
    });
    const thisMonth = months[5];
    const lastMonth = months[4];
    const change = periodChange(thisMonth.total, lastMonth.total);

    // Your share, day by day, for the last 30 days (Concept D's tick chart).
    // Each day is one yourSpending() call over a one-day range: no arithmetic here.
    const days = Array.from({ length: 30 }, (_, i) => {
      const day = isoDay(Date.parse(`${today}T12:00:00Z`) - (29 - i) * DAY);
      const by = yourSpending({ loaded, splits: mySplits, from: day, to: day }).currencies[cur];
      return { day, total: by?.total || 0 };
    });
    const last7 = yourSpending({ loaded, splits: mySplits, from: days[23].day, to: today }).currencies[cur]?.total || 0;
    const prior7 = yourSpending({ loaded, splits: mySplits, from: days[16].day, to: days[22].day }).currencies[cur]?.total || 0;
    const weekChange = periodChange(last7, prior7);

    // Every entry, newest first, with names instead of ids.
    const timeline = loaded.flatMap(({ group, entries, me }) => {
      const nameOf = (id) => group.members.find((m) => m.id === id)?.name || "Someone";
      return (entries || []).filter((e) => e && !e.deleted_at).map((e) => {
        const payers = Object.keys(e.paid || {});
        return {
          id: `${group.id}:${e.id}`,
          groupId: group.id,
          groupName: group.name || "Group",
          kind: group.kind || "other",
          type: e.type,
          status: e.type === "payment" ? (e.status || "confirmed") : null,
          title: e.type === "payment" ? `${payers.map(nameOf).join(" & ")} paid ${nameOf(Object.keys(e.owed || {})[0])}` : e.description,
          category: e.type === "payment" ? "payment" : (e.category || "other"),
          categoryLabel: e.type === "payment" ? "Payment" : categoryLabel(e.category),
          cents: e.amount_cents,
          currency: group.currency || "USD",
          day: String(e.occurred_on || e.created_date || today).slice(0, 10),
          created: e.created_date || "",
          payer: payers.map(nameOf).join(" & "),
          method: e.method || null,
          myShare: me && e.type === "expense" ? (Number(e.owed?.[me]) || 0) : null,
          split: Object.entries(e.owed || {}).map(([id, c]) => ({ id, name: nameOf(id), cents: Number(c) || 0 })),
          // What this entry did to you (shared/standing.js), for Concept D's rows.
          effect: entryEffect(e, me),
        };
      });
    }).sort((a, b) => b.day.localeCompare(a.day) || String(b.created).localeCompare(String(a.created)));

    const thisFrom = monthRange(today, 0).from;
    const spaces = loaded.map(({ group, entries, me, canEdit }) => {
      const ids = group.members.map((m) => m.id);
      const standing = standings.find((s) => s.group.id === group.id);
      const myNet = standing && !standing.unknownMe ? (netByCurrency(totalsByCurrency([standing]))[standing.currency] ?? 0) : null;
      const last = timeline.find((x) => x.groupId === group.id);
      return {
        id: group.id,
        name: group.name || "Group",
        kind: group.kind || "other",
        currency: group.currency || "USD",
        members: group.members.filter((m) => !m.left),
        spent: spendingSummary(ids, entries).spent,
        monthSpent: spendingSummary(ids, entries, { from: thisFrom, to: today }).spent,
        outstanding: groupOutstanding(group, entries),
        myNet,
        pending: pendingPayments(entries).length,
        canEdit,
        me,
        lastDay: last?.day || null,
        recentlyActive: last ? (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${last.day}T12:00:00Z`)) / DAY <= 2 : false,
      };
    });

    const attention = loaded.flatMap(({ group, entries, canEdit }) => {
      const nameOf = (id) => group.members.find((m) => m.id === id)?.name || "Someone";
      return pendingPayments(entries).map((p) => ({
        id: `${group.id}:${p.id}`,
        groupId: group.id,
        groupName: group.name || "Group",
        from: nameOf(Object.keys(p.paid || {})[0]),
        to: nameOf(Object.keys(p.owed || {})[0]),
        cents: p.amount_cents,
        currency: group.currency || "USD",
        method: p.method,
        canConfirm: canEdit,
        day: String(p.occurred_on || today).slice(0, 10),
      }));
    });

    const upcoming = loaded
      .flatMap(({ group }) => (group.recurring || []).map((r) => ({ id: `${group.id}:${r.id}`, groupId: group.id, groupName: group.name, title: r.template?.description, cents: r.template?.amount_cents, currency: group.currency || "USD", on: nextDate(r, today) })))
      .filter((u) => u.on).sort((a, b) => a.on.localeCompare(b.on));

    return {
      loading: overview.loading,
      firstName: firstNameOf(user),
      user,
      today,
      cur, net, owed, owe,
      months, thisMonth, lastMonth, change,
      days, last7, weekChange,
      timeline,
      spaces,
      attention,
      unknown: standings.filter((s) => s.unknownMe).map((s) => s.group.name),
      lines: standingLines(standings),
      upcoming,
    };
  }, [overview, mySplits, today, user]);
}

/** Groups a timeline into runs of the same day. */
export function byDay(items, today) {
  const out = [];
  for (const x of items) {
    if (out.length && out[out.length - 1].day === x.day) out[out.length - 1].items.push(x);
    else out.push({ day: x.day, heading: dayHeading(x.day, today), items: [x] });
  }
  return out;
}

export { isoDay };
