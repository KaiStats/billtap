/**
 * Members (premium redesign, Dec 2026): everyone in the group, what each has
 * paid and what their share came to, and where each stands now.
 *
 * Paid and share are shared/group-ledger.js spendingSummary (the Insights
 * tab's figures); where each stands is the same `bal` the Balances tab
 * settles. This screen adds nothing up itself.
 */
import { Settings, UserPlus } from "lucide-react";
import { Avatar } from "./ui";
import { t } from "../../../shared/i18n.js";
import { Button } from "@/components/ui/button";

/**
 * @param {{
 *   members: { id: string, name: string, left?: boolean }[],
 *   bal: Record<string, number>,
 *   byMember: Record<string, { paid: number, share: number }>,
 *   me: string|null,
 *   money: (cents: number) => string,
 *   canEdit: boolean,
 *   onInvite: () => void,
 *   onManage: () => void,
 * }} props
 */
export default function MembersTab({ members, bal, byMember, me, money, canEdit, onInvite, onManage }) {
  const shown = members.filter((m) => !m.left || bal[m.id]);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[17px] font-semibold tracking-tight text-ink">{shown.length === 1 ? t("1 person") : t("{n} people", { n: shown.length })}</h2>
        <div className="flex gap-2">
          <Button type="button" variant="quiet" size="action" onClick={onInvite} className="h-10 gap-1.5"><UserPlus aria-hidden="true" />{t("Invite")}</Button>
          {canEdit && <Button type="button" variant="quiet" size="action" onClick={onManage} className="h-10 gap-1.5"><Settings aria-hidden="true" />{t("Manage")}</Button>}
        </div>
      </div>
      <ul className="divide-y divide-hairline border-y border-hairline">
        {shown.map((m) => {
          const b = bal[m.id] || 0;
          const s = byMember[m.id] || { paid: 0, share: 0 };
          return (
            <li key={m.id} className="flex items-center gap-3.5 py-3.5 min-h-16">
              <Avatar id={m.id} name={m.name} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium text-ink">
                  {m.name}
                  {m.id === me && <span className="font-normal text-ink-2">{" "}{t("(you)")}</span>}
                  {m.left && <span className="font-normal text-ink-2">{" "}{t("· left")}</span>}
                </p>
                <p className="mt-0.5 text-[13px] text-ink-2">
                  {t("Paid {paid} · share {share}", { paid: money(s.paid), share: money(s.share) })}
                </p>
              </div>
              <span className={`amount shrink-0 text-right text-[14px] font-medium ${b > 0 ? "text-owed" : b < 0 ? "text-owe" : "text-ink-2"}`}>
                {b > 0 ? t("gets back {amount}", { amount: money(b) }) : b < 0 ? t("owes {amount}", { amount: money(-b) }) : t("settled")}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
