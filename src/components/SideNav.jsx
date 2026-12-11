import { memo, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Heart, Home as HomeIcon, PanelLeftClose, PanelLeftOpen, Plane, Plus, Users } from "lucide-react";
import { useTabNav } from "@/lib/TabNavigationContext";
import { listGroups } from "@/lib/groupStore";
import AddMenu from "@/components/AddMenu";
import ThemeSwitcher from "@/components/ui/theme-switcher";
import { showsAppNav, sideItems } from "@/lib/appNav";
import { cn } from "@/lib/utils";
import { t } from "../../shared/i18n.js";

/**
 * The app's navigation from 768px up (premium redesign, Dec 2026).
 *
 * - 768–1023px: a 76px rail, icons over short labels.
 * - 1024px and up: a 248px sidebar, or the same rail when collapsed. The choice
 *   is remembered on this device (src/lib/appNav.js) and owned by App, which
 *   pads <main> to match so nothing slides under it.
 *
 * Same destinations and tab stacks as the phone's bottom bar. The groups this
 * phone knows are listed under "Your groups", each a real link (/g/<id>), read
 * from local storage only: drawing the sidebar never costs a request.
 *
 * @param {{ collapsed: boolean, onToggle: () => void }} props
 */
// The group-kind icons, as in CreateGroupSheet, without importing the sheet.
const KIND_ICON = { home: HomeIcon, trip: Plane, couple: Heart, other: Users };

const SideNav = memo(/** @param {{ collapsed: boolean, onToggle: () => void }} props */ function SideNav({ collapsed, onToggle }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { switchTab } = useTabNav();
  const [adding, setAdding] = useState(false);
  const [groups, setGroups] = useState(() => listGroups());

  // Groups opened or created since the last route change.
  useEffect(() => { setGroups(listGroups()); }, [location.pathname]);

  if (!showsAppNav(location)) return null;
  const path = location.pathname;
  // Labels beside icons only on a wide screen with the sidebar open.
  const wide = !collapsed;

  return (
    <nav
      aria-label={t("Main navigation")}
      className={cn(
        "hidden md:flex fixed inset-y-0 left-0 z-40 flex-col border-r border-hairline bg-canvas-2",
        "w-[76px] transition-[width] duration-200 ease-out-expo motion-reduce:transition-none",
        wide && "lg:w-[248px]",
      )}
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {/* Wordmark */}
      <div className={cn("h-16 flex items-center shrink-0 px-[22px]", wide && "lg:px-5")}>
        <button type="button" onClick={() => switchTab("/home")} className="press flex items-center gap-2.5 rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("BillTap home")}>
          <span className="w-8 h-8 rounded-[9px] bg-ink-fill flex items-center justify-center" aria-hidden="true">
            <span className="font-display font-semibold text-on-ink text-[15px] leading-none">B</span>
            <span className="sr-only">BillTap</span>
          </span>
          <span className={cn("hidden font-display font-semibold text-ink text-[17px] tracking-tight", wide && "lg:inline")}>BillTap<span className="text-gold">.</span></span>
        </button>
      </div>

      {/* The one gold action: add or scan. */}
      <div className={cn("px-3 pb-3", wide && "lg:px-4")}>
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-haspopup="dialog"
          aria-label={t("Add or scan")}
          className={cn(
            "press w-full h-11 rounded-[10px] border border-hairline bg-card-fill text-ink font-medium shadow-sm flex items-center justify-center gap-2 hover:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <Plus className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
          <span className={cn("hidden text-[14px]", wide && "lg:inline")}>{t("Add or scan")}</span>
        </button>
      </div>

      <div className={cn("flex-1 min-h-0 overflow-y-auto px-2 space-y-1", wide && "lg:px-3")}>
        {sideItems().map(({ label, icon: Icon, path: to, match }) => {
          const active = match(path);
          return (
            <button
              key={to}
              type="button"
              onClick={() => switchTab(to)}
              aria-current={active ? "page" : undefined}
              title={label}
              className={cn(
                "press group relative w-full rounded-[10px] flex flex-col items-center justify-center gap-1 min-h-[56px] px-0.5 py-1.5 text-[10.5px] font-medium transition-colors",
                "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                wide && "lg:flex-row lg:justify-start lg:gap-3 lg:min-h-10 lg:px-3 lg:text-[14px]",
                active ? "bg-card-fill text-ink shadow-sm" : "text-ink-2 hover:text-ink hover:bg-card-fill/60",
              )}
            >
              {/* Active indicator: a gold bar on the leading edge. */}
              <span aria-hidden="true" className={cn("absolute -left-2 top-1/2 -translate-y-1/2 w-[2px] rounded-r-full bg-gold transition-[height,opacity] duration-200", active ? "h-5 opacity-100" : "h-0 opacity-0")} />
              <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2 : 1.6} aria-hidden="true" />
              {/* Rail: a short label under the icon, allowed two lines. Sidebar: one line beside it. */}
              <span className={cn("max-w-full text-center leading-tight break-words", wide && "lg:truncate lg:text-left")}>{label}</span>
            </button>
          );
        })}

        {groups.length > 0 && (
          <div className={cn("hidden pt-5", wide && "lg:block")}>
            <p className="px-3 pb-2 text-[12px] font-medium text-ink-3">{t("Your groups")}</p>
            <ul className="space-y-0.5">
              {groups.slice(0, 8).map((g) => {
                const Icon = KIND_ICON[g.kind] || KIND_ICON.other;
                const active = path === `/g/${g.id}`;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/g/${g.id}`)}
                      aria-current={active ? "page" : undefined}
                      className={cn("press w-full min-h-9 rounded-lg px-3 flex items-center gap-2.5 text-[14px] text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-card-fill text-ink font-medium shadow-sm" : "text-ink-2 hover:text-ink hover:bg-card-fill/60")}
                    >
                      <Icon className="w-4 h-4 shrink-0 text-ink-3" strokeWidth={1.6} aria-hidden="true" />
                      <span className="truncate">{g.name || t("Group")}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {/* Footer: theme and collapse. */}
      <div className={cn("shrink-0 border-t border-hairline p-3 space-y-1 flex flex-col items-center", wide && "lg:items-stretch lg:px-4")}>
        <ThemeSwitcher compact className={cn(wide && "lg:hidden")} />
        <ThemeSwitcher className={cn("hidden", wide && "lg:inline-flex")} />
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          aria-expanded={!collapsed}
          className={cn("press hidden lg:flex h-10 rounded-[10px] items-center justify-center gap-2 text-[13px] font-medium text-ink-3 hover:text-ink hover:bg-card-fill/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring w-11", wide && "lg:w-full")}
        >
          {collapsed ? <PanelLeftOpen className="w-5 h-5" aria-hidden="true" /> : <PanelLeftClose className="w-5 h-5" aria-hidden="true" />}
          <span className={cn("hidden", wide && "lg:inline")}>{t("Collapse")}</span>
        </button>
      </div>

      <AddMenu open={adding} onClose={() => setAdding(false)} />
    </nav>
  );
});

export default SideNav;
