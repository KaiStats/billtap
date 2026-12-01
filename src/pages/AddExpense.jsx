/**
 * "Add an expense" from anywhere: pick which group it belongs to.
 *
 * With one group you can edit, there is nothing to pick, so it goes straight
 * to that group's form. With none, it offers to start one. The expense form
 * itself is the group's own (src/components/groups/ExpenseSheet.jsx), opened by
 * /g/<id>?add=1, so there is exactly one way an expense gets made.
 */
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft, ChevronRight, Plus, ScanLine, Users } from "lucide-react";
import { useMyGroups } from "@/lib/useMyGroups";
import { KIND_ICON } from "@/components/groups/CreateGroupSheet";
import Seo from "@/components/Seo";
import { t } from "../../shared/i18n.js";

export default function AddExpense() {
  const navigate = useNavigate();
  const { groups } = useMyGroups();
  const editable = groups.filter((g) => g.edit_key || g.creator);

  useEffect(() => {
    if (groups.length === 1 && editable.length === 1) navigate(`/g/${editable[0].id}?add=1`, { replace: true });
  }, [groups.length, editable, navigate]);

  return (
    <div className="max-w-2xl mx-auto px-5 pt-5 pb-32 space-y-5">
      <Seo title={t("Add an expense · BillTap")} description="Add a shared expense to one of your groups." path="/add" noindex />
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => navigate(-1)} aria-label={t("Back")} className="press w-10 h-10 rounded-xl flex items-center justify-center hover:bg-foreground/5"><ChevronLeft className="w-5 h-5" aria-hidden="true" /></button>
        <h1 className="text-2xl font-black text-foreground tracking-tight">{t("Add an expense")}</h1>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl p-6 space-y-4 bg-card-fill border border-card-edge shadow-surface">
          <p className="text-foreground font-semibold">{t("Expenses live in a group.")}</p>
          <p className="text-sm text-muted-foreground">{t("Start one for your home, a trip or just the two of you. It takes a name and the names of the people in it. Nobody has to sign up.")}</p>
          <button type="button" onClick={() => navigate("/home?new=1")} className="press w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold shadow-glow">{t("Start a group")}</button>
          <button type="button" onClick={() => navigate("/new-receipt")} className="press w-full h-12 rounded-xl font-semibold text-foreground flex items-center justify-center gap-2 bg-card-fill border border-card-edge shadow-surface"><ScanLine className="w-4 h-4" aria-hidden="true" />{" "}{t("Split one bill instead")}</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("Which group is it for?")}</p>
          <div className="space-y-2">
            {groups.map((g) => {
              const Icon = KIND_ICON[g.kind] || Users;
              return (
                <button key={g.id} type="button" onClick={() => navigate(`/g/${g.id}?add=1`)} className="press w-full text-left rounded-2xl p-4 flex items-center gap-4 hover:bg-foreground/5 bg-card-fill border border-card-edge shadow-surface">
                  <div className={`kind-tile kind-${g.kind || "other"} w-11 h-11 bg-primary/10 rounded-xl flex items-center justify-center shrink-0`}><Icon className="kind-icon w-5 h-5 text-primary" aria-hidden="true" /></div>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-foreground truncate">{g.name || t("Group")}</span>
                    {!g.edit_key && !g.creator && <span className="block text-xs text-muted-foreground">{t("View only on this phone: open it with the edit link to add")}</span>}
                  </span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => navigate("/home?new=1")} className="press text-sm font-semibold text-primary flex items-center gap-1"><Plus className="w-4 h-4" aria-hidden="true" />{" "}{t("New group")}</button>
        </>
      )}
    </div>
  );
}
