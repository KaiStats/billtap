/**
 * Activity: every expense and payment across your groups, newest first, with
 * search (Kai's 11 Dec tab bar: Groups | Activity | Add | Balances | Profile).
 *
 * The same reads as Home's "Recent activity" (shared/standing.js
 * recentActivity, shared/search.js searchGroups), just more of them and with
 * the list as the whole page. Nothing here adds money up, and nothing writes.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRightLeft, Receipt } from "lucide-react";
import ListLayout from "@/components/ListLayout";
import Seo from "@/components/Seo";
import { useMyGroups } from "@/lib/useMyGroups";
import { useGroupsOverview } from "@/lib/useGroupsOverview";
import { whenLabel } from "@/components/groups/GroupRow";
import { SearchInput } from "@/components/ui/search-input";
import { TransactionRow } from "@/components/ui/transaction-row";
import { formatCents } from "../../shared/group-ledger.js";
import { recentActivity } from "../../shared/standing.js";
import { searchGroups } from "../../shared/search.js";
import { t } from "../../shared/i18n.js";

const LIMIT = 100;

export default function Activity() {
  const navigate = useNavigate();
  const { groups } = useMyGroups();
  const overview = useGroupsOverview(groups);
  const [query, setQuery] = useState("");

  const activity = useMemo(() => recentActivity(overview.loaded, LIMIT), [overview.loaded]);
  const results = query.trim() ? searchGroups(overview.loaded, query, LIMIT) : null;

  // Runs of the same day ("Today", "Yesterday", "3 days ago"), as on Home.
  const days = useMemo(() => {
    const out = [];
    for (const a of activity) {
      const label = whenLabel(a.at);
      if (out.length && out[out.length - 1].label === label) out[out.length - 1].items.push(a);
      else out.push({ label, items: [a] });
    }
    return out;
  }, [activity]);

  const icon = (type) => (type === "payment" ? <ArrowRightLeft className="h-4 w-4" aria-hidden="true" /> : <Receipt className="h-4 w-4" aria-hidden="true" />);

  return (
    <ListLayout className="frost-page">
      <Seo title={t("Activity · BillTap")} description="Everything that happened in your groups." path="/activity" noindex />
      <div className="mx-auto w-full max-w-[760px] px-5 pb-32 pt-6 sm:px-8 sm:pt-8 lg:pb-20 lg:pt-12">
        <h1 className="text-[32px] font-light leading-[1.1] tracking-[-0.025em] text-ink sm:text-[38px]">{t("Activity")}</h1>
        <p className="mt-1 text-[15px] text-ink-2">{t("Every expense and payment across your groups")}</p>

        <section aria-label={t("Activity")} className="frost-sheet -mx-5 mt-7 rounded-t-[32px] px-5 pb-8 pt-5 sm:mx-0 sm:rounded-[32px] sm:px-6">
          {groups.length > 0 && (
            <SearchInput className="mb-2" value={query} onChange={setQuery} label={t("Search all your expenses")} placeholder={t("Search every group: tacos, Ana, $45…")} />
          )}

          {overview.loading && groups.length > 0 ? (
            <div className="space-y-3 py-4" aria-busy="true">
              <span className="sr-only">{t("Loading your activity")}</span>
              {[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-xl bg-canvas-2" />)}
            </div>
          ) : results ? (
            <section aria-label={t("Search results")}>
              <p className="py-2 text-[13px] text-ink-2" role="status">{results.length ? t("{length}{value} found", { length: results.length, value: results.length === LIMIT ? "+" : "" }) : t("Nothing matches “{query}”.", { query })}</p>
              <ul className="divide-y divide-hairline">
                {results.map(({ group, entry }) => (
                  <li key={`${group.id}:${entry.id}`}>
                    <TransactionRow
                      onClick={() => navigate(`/g/${group.id}`)}
                      icon={icon(entry.type)}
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
                        icon={icon(a.type)}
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
            <p className="py-6 text-center text-[15px] text-ink-2">{t("Nothing here yet. Add an expense to a group to see it here.")}</p>
          )}
        </section>
      </div>
    </ListLayout>
  );
}
