/**
 * Home: one place for everything you share money on.
 *
 * Groups (roommates, couples, trips) and meal splits used to live on two
 * screens with two ledgers. This screen is both: where you stand across every
 * group, the groups themselves, bills still settling, and what happened last.
 *
 * Balances come from src/lib/useGroupsOverview.js → shared/standing.js, the
 * same numbers each group's Balances tab shows. Meal splits come from this
 * phone's split index (src/lib/splitHistory.js), which knows totals and counts
 * but not per-person shares, so they are never added into "you owe" totals.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import {
  ArrowRightLeft, ChevronRight, Plus, Receipt, Repeat, ScanLine, Search, Shuffle, Sparkles, Users, Wallet,
} from "lucide-react";
import { listSplits } from "@/lib/splitHistory";
import { computeTab, stillOwing } from "@/lib/runningTab";
import { invoke } from "@/api/functions";
import { useAuth } from "@/lib/AuthContext";
import { rememberGroup } from "@/lib/groupStore";
import { useMyGroups } from "@/lib/useMyGroups";
import { useGroupsOverview } from "@/lib/useGroupsOverview";
import { sessionPath } from "@/lib/sessionLinks";
import ListLayout from "@/components/ListLayout";
import Illustration from "@/components/Illustration";
import Seo from "@/components/Seo";
import SettlementCenter from "@/components/groups/SettlementCenter";
import CreateGroupSheet, { KIND_ICON } from "@/components/groups/CreateGroupSheet";
import { CARD_STYLE } from "@/components/groups/ui";
import { formatCents } from "../../shared/group-ledger.js";
import { recentActivity } from "../../shared/standing.js";
import { searchGroups } from "../../shared/search.js";
import { t } from "../../shared/i18n.js";
import LanguageSwitch from "@/components/LanguageSwitch";
import { tx } from "@/lib/tx";

const PERKS = [
  { icon: Users, text: t("Add anyone by name. Nobody has to sign up") },
  { icon: Wallet, text: t("Unlimited expenses, no daily cap, no waiting") },
  { icon: Shuffle, text: t("Split equally, by amount, %, shares or item") },
  { icon: ScanLine, text: t("Scan receipts, including photos you already took") },
  { icon: Repeat, text: t("Rent and bills that add themselves each month") },
];

const SPLIT_STATUS = {
  completed: { label: t("Done"), style: { color: "var(--money-owed)", background: "color-mix(in srgb, var(--money-owed) 12%, transparent)" } },
  claiming: { label: t("In progress"), style: { color: "var(--notice-text)", background: "hsl(var(--notice) / 0.12)" } },
};

export default function Home() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { groups, refresh } = useMyGroups();
  const overview = useGroupsOverview(groups);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");

  // ?new=1 (from the Add button) opens the new-group sheet, then drops the flag
  // so Back does not reopen it.
  useEffect(() => {
    if (params.get("new") === "1") {
      setCreating(true);
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const { data: splits = [], refetch } = useQuery({
    queryKey: ["sessions", "home"],
    queryFn: async () => listSplits().slice(0, 50),
  });

  /**
   * Whether to draw the running tab or the offer to unlock it. The server is
   * the authority; free while it loads and on any error, which is the safe
   * direction.
   */
  const { data: plan } = useQuery({
    queryKey: ["my-plan"],
    queryFn: async () => (await invoke("getMyPlan", {}))?.data ?? { pro: false },
    staleTime: 60_000,
  });
  const isPro = Boolean(plan?.pro);
  const tab = computeTab(listSplits());
  const activity = recentActivity(overview.loaded, 8);
  const results = query.trim() ? searchGroups(overview.loaded, query, 30) : null;
  const firstName = user?.full_name ? user.full_name.split(" ")[0] : null;
  const empty = groups.length === 0 && splits.length === 0;

  return (
    <ListLayout onRefresh={refetch} className="bg-background">
      <Seo title={t("Home · BillTap")} description="Split, track and settle shared expenses with roommates, partners, trips and dinners." path="/home" noindex />
      <div className="max-w-2xl mx-auto px-5 pt-8 pb-32 space-y-6">
        <header>
          <h1 className="font-display text-3xl font-bold text-foreground tracking-tight leading-tight">
            {firstName ? `Hi, ${firstName}` : t("Hi there")}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">{t("Split, track and settle shared expenses.")}</p>
        </header>

        <div className="grid grid-cols-3 gap-3" role="group" aria-label={t("Start something")}>
          <QuickAction icon={ScanLine} label={t("Scan a bill")} onClick={() => navigate("/new-receipt")} primary />
          <QuickAction icon={Plus} label={t("Add expense")} onClick={() => navigate("/add")} />
          <QuickAction icon={Users} label={t("New group")} onClick={() => setCreating(true)} />
        </div>

        {groups.length > 0 && <SettlementCenter standings={overview.standings} loading={overview.loading} />}

        {empty ? (
          <section className="rounded-2xl p-6 space-y-5" style={CARD_STYLE}>
            <Illustration name="home-expenses" className="w-52 mx-auto" />
            <div>
              <h2 className="text-xl font-bold text-foreground">{t("Keep shared money simple")}</h2>
              <p className="text-sm text-muted-foreground mt-1">{t("Scan a bill at dinner, or keep one running tab with the people you share costs with. Everything below is free.")}</p>
            </div>
            <ul className="space-y-3">
              {PERKS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm text-foreground/90">
                  <span className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-primary" aria-hidden="true" /></span>
                  {text}
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setCreating(true)} className="press h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow">{t("Start a group")}</button>
              <button type="button" onClick={() => navigate("/new-receipt")} className="press h-12 rounded-xl font-bold text-foreground" style={CARD_STYLE}>{t("Split a bill")}</button>
            </div>
          </section>
        ) : (
          <>
            {groups.length > 0 && (
              <section aria-labelledby="home-groups">
                <div className="flex items-center justify-between mb-3">
                  <h2 id="home-groups" className="text-lg font-semibold text-foreground">{t("Your groups")}</h2>
                  <button type="button" onClick={() => setCreating(true)} className="press text-sm font-semibold text-primary flex items-center gap-1"><Plus className="w-4 h-4" aria-hidden="true" />{" "}{t("New group")}</button>
                </div>
                <div className="space-y-2">
                  {groups.map((g) => {
                    const Icon = KIND_ICON[g.kind] || Users;
                    const s = overview.standings.find((x) => x.group.id === g.id);
                    const net = s && !s.unknownMe ? s.owed.reduce((n, p) => n + p.cents, 0) - s.owe.reduce((n, p) => n + p.cents, 0) : null;
                    return (
                      <button key={g.id} type="button" onClick={() => navigate(`/g/${g.id}`)} className="press w-full text-left rounded-2xl p-4 flex items-center gap-4 hover:bg-foreground/5" style={CARD_STYLE}>
                        <div className={`kind-tile kind-${g.kind || "other"} w-11 h-11 bg-primary/10 rounded-xl flex items-center justify-center shrink-0`}><Icon className="kind-icon w-5 h-5 text-primary" aria-hidden="true" /></div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-foreground truncate">{g.name || t("Group")}</p>
                          <p className="text-xs text-muted-foreground">
                            {g.members ? (g.members === 1 ? t("1 person") : t("{n} people", { n: g.members })) : t("Shared group")}
                            {g.edit_key || g.creator ? "" : t(" · view only on this phone")}
                          </p>
                        </div>
                        {net !== null && (
                          <span className="text-right">
                            <span className="block text-[11px] text-muted-foreground">{net > 0 ? t("you're owed") : net < 0 ? t("you owe") : "settled"}</span>
                            {net !== 0 && <span className="mono tabular-nums text-sm font-semibold" style={{ color: net > 0 ? "var(--money-owed)" : "var(--money-owe)" }}>{formatCents(Math.abs(net), { currency: s.currency })}</span>}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {isPro && tab.count > 0 && (
              <section aria-labelledby="home-tab">
                <div className="flex items-center gap-2 mb-3">
                  <Receipt className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h2 id="home-tab" className="text-lg font-semibold text-foreground">{t("Bills still settling")}</h2>
                  <span className="ml-auto text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary">{t("PRO")}</span>
                </div>
                <p className="text-sm text-muted-foreground mb-2">
                  {tx(tab.count === 1 ? "1 bill · {total} in all" : "{n} bills · {total} across them", { n: tab.count, total: <span className="mono tabular-nums">${tab.billsTotal.toFixed(2)}</span> })}{tab.asHost > 0 && <>{" "}{t("· you hosted {asHost}", { asHost: tab.asHost })}</>}
                </p>
                <div className="space-y-2">
                  {tab.unsettled.slice(0, 6).map((e) => {
                    const owing = stillOwing(e);
                    return (
                      <SplitRow key={e.id} title={e.title || t("Split")} onClick={() => navigate(sessionPath("/receipt-detail", e.id, { host: e.role === "host" ? 1 : 0 }))}
                        detail={(e.participants || 0) > 0 ? (owing > 0 ? t("{paid} of {total} paid · {owing} still owing", { paid: e.paid || 0, total: e.participants, owing }) : t("{paid} of {total} paid", { paid: e.paid || 0, total: e.participants })) : t("not shared yet")}
                        total={e.total} />
                    );
                  })}
                </div>
              </section>
            )}

            {!isPro && tab.count > 1 && (
              <button type="button" onClick={() => navigate("/split-bills#pricing")} className="press w-full rounded-2xl p-4 text-left flex items-center gap-3" style={{ background: "hsl(var(--primary) / 0.06)", border: "1px solid hsl(var(--primary) / 0.18)" }}>
                <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center shrink-0"><Sparkles className="w-5 h-5 text-primary" aria-hidden="true" /></div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground text-sm">{t("You have {count} bills still settling", { count: tab.count })}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("Keep them all in one running tab with Pro. See what's outstanding at a glance.")}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              </button>
            )}

            {activity.length > 0 && (
              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input type="search" aria-label={t("Search all your expenses")} placeholder={t("Search every group: tacos, Ana, $45…")} className="w-full h-11 rounded-xl pl-9 pr-3 text-sm bg-transparent text-foreground placeholder:text-muted-foreground" style={CARD_STYLE} value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
            )}

            {results && (
              <section aria-label={t("Search results")}>
                <p className="text-sm text-muted-foreground mb-2">{results.length ? t("{length}{value} found", { length: results.length, value: results.length === 30 ? "+" : "" }) : t("Nothing matches “{query}”.", { query })}</p>
                {results.length > 0 && (
                  <div className="rounded-2xl divide-y divide-foreground/5" style={CARD_STYLE}>
                    {results.map(({ group, entry }) => (
                      <button key={`${group.id}:${entry.id}`} type="button" onClick={() => navigate(`/g/${group.id}`)} className="press w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-foreground/5">
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold text-foreground truncate">{entry.type === "payment" ? t("Payment") : entry.description}</span>
                          <span className="block text-xs text-muted-foreground truncate">{group.name} · {entry.occurred_on}</span>
                        </span>
                        <span className="mono tabular-nums text-sm font-semibold text-foreground">{formatCents(entry.amount_cents, { currency: group.currency || "USD" })}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {!results && activity.length > 0 && (
              <section aria-labelledby="home-activity">
                <h2 id="home-activity" className="text-lg font-semibold text-foreground mb-3">{t("Recent activity")}</h2>
                <div className="rounded-2xl divide-y divide-foreground/5" style={CARD_STYLE}>
                  {activity.map((a) => (
                    <button key={a.key} type="button" onClick={() => navigate(`/g/${a.groupId}`)} className="press w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-foreground/5">
                      <span className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        {a.type === "payment" ? <ArrowRightLeft className="w-4 h-4 text-primary" aria-hidden="true" /> : <Receipt className="w-4 h-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-foreground truncate">
                          {a.type === "payment" ? t("{from} paid {to}", { from: a.who || t("Someone"), to: a.to || t("someone") }) : a.description}
                        </span>
                        <span className="block text-xs text-muted-foreground truncate">
                          {a.type === "payment" ? (a.status === "reported" ? t("on its way · ") : "") : a.who ? t("{who} paid ·", { who: a.who }) + " " : ""}{a.groupName}
                        </span>
                      </span>
                      <span className="mono tabular-nums text-sm font-semibold text-foreground">{formatCents(a.cents, { currency: a.currency })}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {splits.length > 0 && (
              <section aria-labelledby="home-splits">
                <div className="flex items-center justify-between mb-3">
                  <h2 id="home-splits" className="text-lg font-semibold text-foreground">{t("Recent bills")}</h2>
                  <button type="button" onClick={() => navigate("/dashboard")} className="press text-sm font-semibold text-primary">{t("All bills")}</button>
                </div>
                <div className="space-y-2">
                  {splits.slice(0, 3).map((e) => (
                    <SplitRow key={e.id} title={e.title || t("Split")} status={e.status || "claiming"}
                      onClick={() => navigate(sessionPath("/receipt-detail", e.id, { host: e.role === "host" ? 1 : 0 }))}
                      detail={e.participants === 1 ? t("1 person") : t("{n} people", { n: e.participants || 0 })} total={e.total} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <div className="flex justify-center pt-2">
          <LanguageSwitch />
        </div>
      </div>

      <CreateGroupSheet
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(group, editKey, me) => {
          rememberGroup({ id: group.id, name: group.name, kind: group.kind, edit_key: editKey, me, members: group.members.length });
          refresh();
          navigate(`/g/${group.id}`);
        }}
      />
    </ListLayout>
  );
}

function QuickAction({ icon: Icon, label, onClick, primary = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`press h-20 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-sm font-semibold ${primary ? "bg-primary text-primary-foreground shadow-glow" : "text-foreground"}`}
      style={primary ? undefined : CARD_STYLE}
    >
      <Icon className="w-5 h-5" aria-hidden="true" />
      {label}
    </button>
  );
}

function SplitRow({ title, detail, total, status = null, onClick }) {
  const badge = status ? (SPLIT_STATUS[status] || { label: t("Waiting"), style: { color: "var(--notice-text)", background: "hsl(var(--notice) / 0.12)" } }) : null;
  return (
    <button type="button" onClick={onClick} className="press w-full rounded-2xl p-4 text-left flex items-center justify-between hover:bg-foreground/5" style={CARD_STYLE}>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-foreground truncate">{title}</span>
        <span className="block text-sm text-muted-foreground mt-0.5">{detail} · <span className="mono tabular-nums font-semibold text-foreground">${(Number(total) || 0).toFixed(2)}</span></span>
      </span>
      {badge && <span className="ml-3 px-2.5 py-1 rounded-full text-xs font-medium shrink-0" style={badge.style}>{badge.label}</span>}
      <ChevronRight className="w-4 h-4 text-muted-foreground ml-2 shrink-0" aria-hidden="true" />
    </button>
  );
}
