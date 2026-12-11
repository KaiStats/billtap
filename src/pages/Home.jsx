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
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import {
  ArrowRightLeft, ChevronRight, Plus, Receipt, Repeat, ScanLine, Shuffle, UserCircle, Users, Wallet,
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
import Seo from "@/components/Seo";
import GroupRow, { whenLabel } from "@/components/groups/GroupRow";
import CreateGroupSheet from "@/components/groups/CreateGroupSheet";
import { dayLabel } from "@/components/groups/ActivityTab";
import { formatCents, localDate, nextDate } from "../../shared/group-ledger.js";
import { netByCurrency, recentActivity, totalsByCurrency } from "../../shared/standing.js";
import { monthRange, yourSpending } from "../../shared/spending.js";
import { searchGroups } from "../../shared/search.js";
import { dateLocale, t } from "../../shared/i18n.js";
import LanguageSwitch from "@/components/LanguageSwitch";
import { tx } from "@/lib/tx";
import { formatMoney } from "@/components/ui/money";
import { firstName as firstNameOf } from "@/lib/userName";
import SplitStatusBadge from "@/components/diner/SplitStatusBadge";
import { Button } from "@/components/ui/button";
import { FinancialMetric } from "@/components/ui/financial-metric";
import { SearchInput } from "@/components/ui/search-input";
import { TransactionRow } from "@/components/ui/transaction-row";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { Avatar } from "@/components/groups/ui";
import GlassRibbon from "@/components/glass/GlassRibbon";

/**
 * A section's heading: one size, sentence case, with an optional action on the right.
 * @param {{ id: string, title: string, action?: any }} props
 */
function SectionHead({ id, title, action = null }) {
  return (
    <div className="flex min-h-11 items-end justify-between gap-3 pb-2">
      <h2 id={id} className="text-[19px] font-normal tracking-[-0.01em] text-ink">{title}</h2>
      {action}
    </div>
  );
}

/**
 * A quiet text link in the accent colour, at least 44px tall.
 * @param {{ onClick: () => void, children: any }} props
 */
function TextLink({ onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="press -mr-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-[14px] font-medium text-gold-ink hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </button>
  );
}

const PERKS = [
  { icon: Users, text: t("Add anyone by name. Nobody has to sign up") },
  { icon: Wallet, text: t("Unlimited expenses, no daily cap, no waiting") },
  { icon: Shuffle, text: t("Split equally, by amount, %, shares or item") },
  { icon: ScanLine, text: t("Scan receipts, including photos you already took") },
  { icon: Repeat, text: t("Rent and bills that add themselves each month") },
];

export default function Home() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, isAuthenticated } = useAuth();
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
  // Meals split at the table with an account, for this month's spending: the
  // same query the Spending page makes, so the two show one number.
  const { data: mySplits = [] } = useQuery({
    queryKey: ["my-splits", isAuthenticated],
    queryFn: async () => (isAuthenticated ? (await invoke("listMySplits", {}))?.data?.splits || [] : []),
    staleTime: 60_000,
  });
  const isPro = Boolean(plan?.pro);
  const tab = computeTab(listSplits());
  const activity = recentActivity(overview.loaded, 8);
  const results = query.trim() ? searchGroups(overview.loaded, query, 30) : null;
  const firstName = firstNameOf(user);
  const empty = groups.length === 0 && splits.length === 0;
  const today = localDate();

  // Where you stand, once: shared/standing.js, per currency, never converted.
  const totals = totalsByCurrency(overview.standings);
  const currencies = Object.keys(totals);
  const cur = currencies[0] || "USD";
  const net = netByCurrency(totals)[cur] || 0;
  const counted = overview.standings.filter((r) => !r.unknownMe).length;
  const toConfirm = overview.standings.filter((r) => !r.unknownMe && r.toConfirm > 0);
  const unknown = overview.standings.filter((r) => r.unknownMe);

  // This month, as on /spending (shared/spending.js yourSpending).
  const month = useMemo(() => {
    const { currencies: by } = yourSpending({ loaded: overview.loaded, splits: mySplits, ...monthRange(today, 0) });
    return by[cur] || null;
  }, [overview.loaded, mySplits, today, cur]);

  // Repeating expenses coming up next, across groups (nextDate is the rule
  // the group screen and the Worker use).
  const upcoming = useMemo(() => overview.loaded
    .flatMap(({ group }) => (group.recurring || []).map((r) => ({ r, group, on: nextDate(r, today) })))
    .filter((u) => u.on)
    .sort((a, b) => a.on.localeCompare(b.on))
    .slice(0, 3), [overview.loaded, today]);

  // Recent activity, in runs of the same day ("Today", "Yesterday", "3 days ago").
  const days = useMemo(() => {
    const out = [];
    for (const a of activity) {
      const label = whenLabel(a.at);
      if (out.length && out[out.length - 1].label === label) out[out.length - 1].items.push(a);
      else out.push({ label, items: [a] });
    }
    return out;
  }, [activity]);

  const byGroup = useMemo(() => new Map(overview.loaded.map((l) => [l.group.id, l])), [overview.loaded]);
  const lastByGroup = useMemo(() => new Map(overview.loaded.map((l) => [l.group.id, recentActivity([l], 1)[0]?.at || ""])), [overview.loaded]);
  const dateLine = new Date().toLocaleDateString(dateLocale(), { weekday: "long", month: "long", day: "numeric" });

  const actions = (
    <>
      <Button type="button" variant="quiet" size="action" onClick={() => navigate("/new-receipt")} className="frost frost-press gap-2 rounded-full border-0 text-ink">
        <ScanLine aria-hidden="true" />{t("Scan receipt")}
      </Button>
      <Button type="button" variant="ink" size="action" onClick={() => navigate("/add")} className="frost-press gap-2 rounded-full">
        <Plus aria-hidden="true" />{t("Add expense")}
      </Button>
    </>
  );

  return (
    <ListLayout onRefresh={refetch} className="frost-page">
      <Seo title={t("Home · BillTap")} description="Split, track and settle shared expenses with roommates, partners, trips and dinners." path="/home" noindex />
      <div className="mx-auto w-full max-w-[1120px] px-5 pb-32 pt-6 sm:px-8 sm:pt-8 lg:px-12 lg:pb-20 lg:pt-12">

        {/* Greeting and the page's actions */}
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-ink-3 first-letter:uppercase">{dateLine}</p>
            <h1 className="mt-1 text-[32px] font-light leading-[1.1] tracking-[-0.025em] text-ink sm:text-[38px]">
              {firstName ? t("Hi, {name}", { name: firstName }) : t("Hi there")}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-2 md:flex">{actions}</div>
            {/* The sidebar has its own from 768px. */}
            <ThemeSwitcher compact className="md:hidden" />
            <button
              type="button"
              onClick={() => navigate("/profile")}
              aria-label={t("Profile")}
              className="press frost inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {user ? <Avatar id={user.id || user.email || "me"} name={firstName || user.email || "?"} size={36} /> : <UserCircle className="h-7 w-7" strokeWidth={1.5} aria-hidden="true" />}
            </button>
          </div>
        </header>

        {empty ? (
          // Nothing yet: what BillTap does, in words, and the two ways in.
          <section className="mt-12 max-w-xl sm:mt-16">
            <h2 className="font-display text-[26px] font-semibold tracking-tight text-ink">{t("Keep shared money simple")}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{t("Scan a bill at dinner, or keep one running tab with the people you share costs with. Everything below is free.")}</p>
            <ul className="mt-6 divide-y divide-hairline border-y border-hairline">
              {PERKS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 py-3 text-[15px] text-ink">
                  <Icon className="h-[18px] w-[18px] shrink-0 text-gold" strokeWidth={1.75} aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button type="button" variant="ink" size="action" onClick={() => setCreating(true)}>{t("Start a group")}</Button>
              <Button type="button" variant="quiet" size="action" onClick={() => navigate("/new-receipt")}>{t("Split a bill")}</Button>
            </div>
          </section>
        ) : (
          <>
            {/* Where you stand: set as type, no box. Labelled for the browser suite. */}
            <section aria-label={t("Settlement center")} className="mt-8 sm:mt-10">
              {groups.length > 0 && (
              <div className="frost relative overflow-hidden rounded-[30px] p-6 sm:p-8 md:max-w-[640px]">
                <GlassRibbon id="home-ribbon" className="pointer-events-none absolute -bottom-6 -right-10 h-[230px] w-[330px] sm:h-[260px] sm:w-[380px]" />
                <div className="relative">
              {overview.loading ? (
                <div className="space-y-3" aria-busy="true">
                  <span className="sr-only">{t("Loading your balances")}</span>
                  <div className="h-4 w-24 rounded bg-canvas-2" />
                  <div className="h-12 w-64 rounded-lg bg-canvas-2" />
                </div>
              ) : (
                <>
                  <p className="text-[15px] text-ink-2">{t("Net balance")}</p>
                  <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span key={`${cur}:${net}`} className="frost-figure inline-block animate-value-tick text-[42px] leading-none text-ink sm:text-[52px]">
                      {formatCents(net, { sign: true, currency: cur })}
                    </span>
                    <span className={`text-[14px] font-medium ${net > 0 ? "text-owed" : net < 0 ? "text-owe" : "text-ink-2"}`}>
                      {net > 0 ? t("You're owed overall") : net < 0 ? t("You owe overall") : t("You're all settled")}
                    </span>
                  </p>

                  <div className="mt-7 grid grid-cols-2 gap-y-6 pt-1 sm:grid-cols-3">
                    <FinancialMetric className="pr-4" label={t("Owed to you")} figure={formatCents(totals[cur]?.owed || 0, { currency: cur })} tone={totals[cur]?.owed ? "owed" : "muted"} />
                    <FinancialMetric className="pl-4 sm:px-6" label={t("You owe")} figure={formatCents(totals[cur]?.owe || 0, { currency: cur })} tone={totals[cur]?.owe ? "owe" : "muted"} />
                    <FinancialMetric className="col-span-2 sm:col-span-1 sm:pl-6" label={t("Spent this month")} figure={formatCents(month?.total || 0, { currency: cur })} hint={<button type="button" onClick={() => navigate("/spending")} className="press inline-flex min-h-6 items-center gap-0.5 rounded font-medium text-gold-ink hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">{t("Your share · details")}<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>} />
                  </div>

                  {currencies.length > 1 && (
                    <p className="mt-4 text-[13px] text-ink-2">
                      {currencies.slice(1).map((c) => t("{currency}: owed {owed}, owe {owe}", { currency: c, owed: formatCents(totals[c].owed, { currency: c }), owe: formatCents(totals[c].owe, { currency: c }) })).join(" · ")}
                    </p>
                  )}
                </>
              )}
                </div>
              </div>
              )}

              {/* The phone's primary action sits under the numbers; desktops have it in the header. */}
              <div className="mt-5 grid grid-cols-2 gap-3 md:hidden">{actions}</div>

              {/* What needs you, in one compact line each. */}
              {(toConfirm.length > 0 || unknown.length > 0) && (
                <ul className="frost mt-5 divide-y divide-hairline rounded-[22px] px-4 md:max-w-[640px]" aria-label={t("Needs your attention")}>
                  {toConfirm.map((r) => (
                    <li key={r.group.id}>
                      <button type="button" data-no-constraint onClick={() => navigate(`/g/${r.group.id}`)} className="press flex w-full items-center gap-3 py-3 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-gold" aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-[14px] text-ink">
                          <span className="font-semibold">{r.toConfirm === 1 ? t("1 payment") : t("{n} payments", { n: r.toConfirm })}</span>{" "}{t("to confirm in {group}", { group: r.group.name })}
                        </span>
                        <span className="text-[14px] font-medium text-gold-ink">{t("Review")}</span>
                        <ChevronRight className="h-4 w-4 text-ink-3" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                  {unknown.length > 0 && (
                    <li className="flex items-center gap-3 py-3 text-[14px] text-ink-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-ink-3" aria-hidden="true" />
                      {unknown.length === 1
                        ? t("Not counted yet: {groups}. Open it and tap your name.", { groups: unknown[0].group.name || t("a group") })
                        : t("Not counted yet: {groups}. Open each and tap your name.", { groups: unknown.map((r) => r.group.name || t("a group")).join(", ") })}
                    </li>
                  )}
                </ul>
              )}
            </section>

            <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
              {/* Activity: the newest money, by day, on the white sheet */}
              <section aria-labelledby="home-activity" className="frost-sheet -mx-5 min-w-0 rounded-t-[32px] px-5 pb-8 pt-4 sm:mx-0 sm:rounded-[32px] sm:px-6">
                <div aria-hidden="true" className="mx-auto mb-2 h-1 w-10 rounded-full bg-hairline sm:hidden" />
                <SectionHead id="home-activity" title={t("Recent activity")} />
                {activity.length > 0 && (
                  <SearchInput className="mb-2" value={query} onChange={setQuery} label={t("Search all your expenses")} placeholder={t("Search every group: tacos, Ana, $45…")} />
                )}

                {results ? (
                  <section aria-label={t("Search results")}>
                    <p className="py-2 text-[13px] text-ink-2" role="status">{results.length ? t("{length}{value} found", { length: results.length, value: results.length === 30 ? "+" : "" }) : t("Nothing matches “{query}”.", { query })}</p>
                    <ul className="divide-y divide-hairline">
                      {results.map(({ group, entry }) => (
                        <li key={`${group.id}:${entry.id}`}>
                          <TransactionRow
                            onClick={() => navigate(`/g/${group.id}`)}
                            icon={entry.type === "payment" ? <ArrowRightLeft className="h-4 w-4" aria-hidden="true" /> : <Receipt className="h-4 w-4" aria-hidden="true" />}
                            title={entry.type === "payment" ? t("Payment") : entry.description}
                            meta={`${group.name} · ${entry.occurred_on}`}
                            amount={formatCents(entry.amount_cents, { currency: group.currency || "USD" })}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : activity.length > 0 ? (
                  days.map(({ label, items }) => (
                    <div key={label} className="mt-3">
                      <p className="pb-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-3 first-letter:uppercase">{label}</p>
                      <ul className="divide-y divide-hairline border-t border-hairline">
                        {items.map((a) => (
                          <li key={a.key}>
                            <TransactionRow
                              onClick={() => navigate(`/g/${a.groupId}`)}
                              icon={a.type === "payment" ? <ArrowRightLeft className="h-4 w-4" aria-hidden="true" /> : <Receipt className="h-4 w-4" aria-hidden="true" />}
                              title={a.type === "payment" ? t("{from} paid {to}", { from: a.who || t("Someone"), to: a.to || t("someone") }) : a.description}
                              meta={<>{a.type === "payment" ? (a.status === "reported" ? t("on its way · ") : "") : a.who ? t("{who} paid ·", { who: a.who }) + " " : ""}{a.groupName}</>}
                              amount={formatCents(a.cents, { currency: a.currency })}
                              amountClassName={a.type === "payment" ? "text-ink-2" : ""}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                ) : (
                  <p className="border-t border-hairline py-4 text-[14px] text-ink-2">{t("Nothing here yet")}</p>
                )}
              </section>

              {/* Beside it on a desktop, below it on a phone */}
              <div className="min-w-0 space-y-6">
                {groups.length > 0 && (
                  <section aria-labelledby="home-groups" className="frost rounded-[26px] px-5 pb-3 pt-3">
                    <SectionHead id="home-groups" title={t("Your groups")} action={<TextLink onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t("New group")}</TextLink>} />
                    <ul className="divide-y divide-hairline border-t border-hairline">
                      {groups.map((g) => (
                        <li key={g.id}>
                          <GroupRow
                            group={g}
                            detail={byGroup.get(g.id) || null}
                            standing={overview.standings.find((x) => x.group.id === g.id) || null}
                            lastAt={lastByGroup.get(g.id) || ""}
                            onOpen={() => navigate(`/g/${g.id}`)}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {upcoming.length > 0 && (
                  <section aria-labelledby="home-upcoming" className="frost rounded-[26px] px-5 pb-3 pt-3">
                    <SectionHead id="home-upcoming" title={t("Coming up")} />
                    <ul className="divide-y divide-hairline border-t border-hairline">
                      {upcoming.map(({ r, group, on }) => (
                        <li key={`${group.id}:${r.id}`}>
                          <TransactionRow
                            onClick={() => navigate(`/g/${group.id}`)}
                            icon={<Repeat className="h-4 w-4" aria-hidden="true" />}
                            title={r.template?.description}
                            meta={`${group.name} · ${dayLabel(on)}`}
                            amount={formatCents(r.template?.amount_cents, { currency: group.currency || "USD" })}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {isPro && tab.count > 0 && (
                  <section aria-labelledby="home-tab" className="frost rounded-[26px] px-5 pb-3 pt-3">
                    <SectionHead id="home-tab" title={t("Bills still settling")} action={<span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-gold-ink">{t("PRO")}</span>} />
                    <p className="pb-2 text-[13px] text-ink-2">
                      {tx(tab.count === 1 ? "1 bill · {total} in all" : "{n} bills · {total} across them", { n: tab.count, total: <span key="t" className="amount font-medium text-ink">{formatMoney(tab.billsTotal)}</span> })}{tab.asHost > 0 && <>{" "}{t("· you hosted {asHost}", { asHost: tab.asHost })}</>}
                    </p>
                    <ul className="divide-y divide-hairline border-t border-hairline">
                      {tab.unsettled.slice(0, 5).map((e) => {
                        const owing = stillOwing(e);
                        return (
                          <li key={e.id}>
                            <SplitRow title={e.title || t("Split")} onClick={() => navigate(sessionPath("/receipt-detail", e.id, { host: e.role === "host" ? 1 : 0 }))}
                              detail={(e.participants || 0) > 0 ? (owing > 0 ? t("{paid} of {total} paid · {owing} still owing", { paid: e.paid || 0, total: e.participants, owing }) : t("{paid} of {total} paid", { paid: e.paid || 0, total: e.participants })) : t("not shared yet")}
                              total={e.total} />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {!isPro && tab.count > 1 && (
                  <button type="button" data-no-constraint onClick={() => navigate("/#pricing")} className="press block w-full border-y border-hairline py-4 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="block text-[14px] font-semibold text-ink">{t("You have {count} bills still settling", { count: tab.count })}</span>
                    <span className="mt-0.5 block text-[13px] text-ink-2">{t("Keep them all in one running tab with Pro. See what's outstanding at a glance.")}</span>
                  </button>
                )}

                {splits.length > 0 && (
                  <section aria-labelledby="home-splits" className="frost rounded-[26px] px-5 pb-3 pt-3">
                    <SectionHead id="home-splits" title={t("Recent bills")} action={<TextLink onClick={() => navigate("/dashboard")}>{t("All bills")}</TextLink>} />
                    <ul className="divide-y divide-hairline border-t border-hairline">
                      {splits.slice(0, 3).map((e) => (
                        <li key={e.id}>
                          <SplitRow title={e.title || t("Split")} status={e.status || "claiming"}
                            onClick={() => navigate(sessionPath("/receipt-detail", e.id, { host: e.role === "host" ? 1 : 0 }))}
                            detail={e.participants === 1 ? t("1 person") : t("{n} people", { n: e.participants || 0 })} total={e.total} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {groups.length > 0 && counted > 0 && (
                  <TextLink onClick={() => navigate("/people")}><Wallet className="h-4 w-4" aria-hidden="true" />{t("Who owes whom, person by person")}</TextLink>
                )}
              </div>
            </div>
          </>
        )}

        <div className="mt-16 flex justify-center">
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

function SplitRow({ title, detail, total, status = null, onClick }) {
  return (
    <button type="button" data-no-constraint onClick={onClick} className="press flex w-full items-center gap-3 py-3 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-[13px] text-ink-2">{detail} · <span className="amount">{formatMoney(Number(total) || 0)}</span></span>
      </span>
      {status && <SplitStatusBadge status={status} className="shrink-0" />}
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
    </button>
  );
}
