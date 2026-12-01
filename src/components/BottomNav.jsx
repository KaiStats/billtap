import { memo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ChevronRight, House, ReceiptText, ScanLine, UserCircle, Users, Wallet } from "lucide-react";
import { useTabNav, getTabForPath } from "@/lib/TabNavigationContext";
import { Sheet } from "@/components/groups/ui";
import { t } from "../../shared/i18n.js";

/**
 * The diner app's five tabs, in the master brief's words (Kai, 1 Dec 2026),
 * with one change he chose: the brief's "Activity" is "Settle up", because
 * that is the screen the tab opens. Every tab's name is its page's name.
 * Only the labels changed: every route is the one it was, so saved links and
 * the installed app keep working.
 *
 * - Home (/home): groups, running balances, the bills on this phone.
 * - Bills (/dashboard): past bills, with Spending (/spending) as its second
 *   half — one tab, two segments (HistorySegments).
 * - Scan: scanning comes first, but it still asks what you are adding, so an
 *   expense or a new group is one tap from any tab (groups.browser pins it).
 * - Settle up (/people): everyone you share money with, and where you stand.
 * - Profile (/profile).
 */
// Functions, not constants: built at render, after the language has loaded.
const navItems = () => [
  { label: t("Home"), icon: House, path: "/home" },
  { label: t("Bills"), icon: ReceiptText, path: "/dashboard", also: ["Spending"] },
  { label: t("Scan"), icon: ScanLine, path: "#add", highlight: true },
  { label: t("Settle up"), icon: Wallet, path: "/people" },
  { label: t("Profile"), icon: UserCircle, path: "/profile" },
];

const addOptions = () => [
  { icon: ScanLine, label: t("Scan a bill"), hint: t("Everyone at the table claims what they had"), path: "/new-receipt" },
  { icon: ReceiptText, label: t("Add an expense"), hint: t("Rent, groceries, a trip: into one of your groups"), path: "/add" },
  { icon: Users, label: t("New group"), hint: t("Roommates, a couple, a trip"), path: "/home?new=1" },
];

const BottomNav = memo(function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { switchTab } = useTabNav();
  const [adding, setAdding] = useState(false);

  const hiddenPaths = ["/claim", "/Claim", "/session-host", "/SessionHost", "/privacy", "/terms", "/login", "/register", "/about", "/blog", "/changelog", "/icon-generator", "/design-system", "/restaurants", "/Restaurants", "/new-restaurants", "/guest-recovery-audit", "/flyer", "/tent/", "/r/", "/restaurant-dashboard"];
  // "/new" is the owner's demo setup, matched exactly: as a prefix it would
  // also hide the tabs on /new-receipt.
  if (location.pathname === "/" || location.pathname === "/new" || hiddenPaths.some(p => location.pathname.startsWith(p))) return null;
  // A guest who came from a restaurant's table code is splitting one bill, not
  // using the app: Home, People, Spending and Profile are somebody else's
  // product to them. TableEntry marks the hand-off with ?from=table, which
  // survives a reload where router state would not.
  if (new URLSearchParams(location.search).get("from") === "table") return null;

  const activeTab = getTabForPath(location.pathname);

  return (
    <nav
      aria-label={t("Main navigation")}
      className="glass fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around border-x-0 border-b-0"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {navItems().map(({ label, icon: Icon, path, highlight, also = [] }) => {
        const tabKey = getTabForPath(path);
        const isActive = activeTab === tabKey || also.includes(activeTab);
        if (highlight) {
          return (
            <button key={path} onClick={() => setAdding(true)} aria-label={label} aria-haspopup="dialog" className="press flex flex-col items-center justify-center flex-1 py-2 min-h-[44px]">
              <div className="w-12 h-12 bg-primary rounded-2xl flex items-center justify-center shadow-glow -mt-5">
                <Icon className="w-6 h-6 text-primary-foreground" aria-hidden="true" />
              </div>
              <span className="text-[11px] font-semibold mt-0.5 text-primary">{label}</span>
            </button>
          );
        }
        return (
          <button
            key={path}
            onClick={() => switchTab(path)}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            className={`press flex flex-col items-center justify-center flex-1 py-2 gap-0.5 min-h-[44px] transition-colors duration-200 ${isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className={`w-6 h-6 transition-transform duration-200 ${isActive ? "scale-105" : ""}`} aria-hidden="true" />
            <span className="text-[11px] font-semibold">{label}</span>
          </button>
        );
      })}
      <Sheet open={adding} onClose={() => setAdding(false)} title={t("What are you adding?")}>
        <div className="space-y-2">
          {addOptions().map(({ icon: Icon, label, hint, path }) => (
            <button key={path} type="button" onClick={() => { setAdding(false); navigate(path); }} className="press w-full text-left rounded-2xl p-4 flex items-center gap-4 hover:bg-foreground/5 bg-card-fill border border-card-edge shadow-surface">
              <span className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0"><Icon className="w-5 h-5 text-primary" aria-hidden="true" /></span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold text-foreground">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
        </div>
      </Sheet>
    </nav>
  );
});

export default BottomNav;