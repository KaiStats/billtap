import { memo, useState } from "react";
import { useLocation } from "react-router";
import { useTabNav, getTabForPath } from "@/lib/TabNavigationContext";
import AddMenu from "@/components/AddMenu";
import { mobileTabs, showsAppNav } from "@/lib/appNav";
import { t } from "../../shared/i18n.js";

/**
 * The phone's navigation: five tabs (src/lib/appNav.js), below 768px only.
 * Tablets and desktops get SideNav instead, so the same destinations are never
 * drawn twice. Every route is the one it was, so saved links and the
 * installed app keep working.
 *
 * - Home (/home): groups, running balances, the bills on this phone.
 * - Bills (/dashboard): past bills, with Spending (/spending) as its second
 *   half — one tab, two segments (HistorySegments).
 * - Scan: opens "What are you adding?" (AddMenu).
 * - Settle up (/people): everyone you share money with, and where you stand.
 * - Profile (/profile).
 */
const BottomNav = memo(function BottomNav() {
  const location = useLocation();
  const { switchTab } = useTabNav();
  const [adding, setAdding] = useState(false);

  if (!showsAppNav(location)) return null;
  const activeTab = getTabForPath(location.pathname);

  return (
    <nav
      aria-label={t("Main navigation")}
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 px-3"
      style={{ paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}
    >
      {/* A frosted bar floating over the page (BillTap Premium, .frost). */}
      <div className="frost frost-solid flex items-center justify-around rounded-[26px] px-1 py-1">
      {mobileTabs().map(({ label, icon: Icon, path, highlight, also = [] }) => {
        const tabKey = getTabForPath(path);
        const isActive = activeTab === tabKey || also.includes(activeTab);
        if (highlight) {
          return (
            <button key={path} onClick={() => setAdding(true)} aria-label={label} aria-haspopup="dialog" className="press flex flex-col items-center justify-center flex-1 py-1.5 min-h-[44px] focus-visible:outline-hidden">
              {/* The one primary action: an ink disc, not a gold slab. */}
              <div className="w-11 h-11 bg-ink-fill rounded-full flex items-center justify-center shadow-md">
                <Icon className="w-5 h-5 text-on-ink" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <span className="text-[11px] font-medium mt-1 text-ink">{label}</span>
            </button>
          );
        }
        return (
          <button
            key={path}
            onClick={() => switchTab(path)}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            className={`press relative flex flex-col items-center justify-center flex-1 py-2 gap-0.5 min-h-[44px] transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-xl ${isActive ? "text-ink" : "text-ink-3 hover:text-ink"}`}
          >
            {/* The active tab: its icon in an ink disc, plus weight. Never colour alone: aria-current says it too. */}
            <span aria-hidden="true" className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-200 ${isActive ? "bg-ink-fill text-on-ink" : ""}`}>
              <Icon className="w-[19px] h-[19px]" strokeWidth={isActive ? 2 : 1.6} />
            </span>
            <span className={`text-[11px] ${isActive ? "font-semibold" : "font-medium"}`}>{label}</span>
          </button>
        );
      })}
      </div>
      <AddMenu open={adding} onClose={() => setAdding(false)} />
    </nav>
  );
});

export default BottomNav;
