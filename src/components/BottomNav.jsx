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
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around border-t border-hairline bg-background/92 backdrop-blur-xl"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {mobileTabs().map(({ label, icon: Icon, path, highlight, also = [] }) => {
        const tabKey = getTabForPath(path);
        const isActive = activeTab === tabKey || also.includes(activeTab);
        if (highlight) {
          return (
            <button key={path} onClick={() => setAdding(true)} aria-label={label} aria-haspopup="dialog" className="press flex flex-col items-center justify-center flex-1 py-2 min-h-[44px] focus-visible:outline-hidden">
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
            {/* The active tab: a short gold bar above the icon, plus ink weight. Never colour alone: aria-current says it too. */}
            <span aria-hidden="true" className={`absolute top-0 h-[2px] w-5 rounded-full bg-gold transition-[opacity,transform] duration-200 ${isActive ? "opacity-100 scale-x-100" : "opacity-0 scale-x-50"}`} />
            <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2 : 1.6} aria-hidden="true" />
            <span className={`text-[11px] ${isActive ? "font-semibold" : "font-medium"}`}>{label}</span>
          </button>
        );
      })}
      <AddMenu open={adding} onClose={() => setAdding(false)} />
    </nav>
  );
});

export default BottomNav;
