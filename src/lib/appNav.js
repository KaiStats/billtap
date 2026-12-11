/**
 * The consumer app's navigation, defined once for every screen size
 * (premium redesign, Dec 2026): the bottom bar on phones (BottomNav), a rail on
 * tablets and a collapsible sidebar on desktops (SideNav). Same destinations,
 * same routes, same tab stacks, so a saved link or the installed app keeps
 * working whichever one drew the click.
 */
import { House, ReceiptText, ScanLine, UserCircle, Users, Wallet, PieChart } from "lucide-react";
import { t } from "../../shared/i18n.js";

/**
 * Pages where the app's navigation is not drawn: a restaurant guest's split,
 * the marketing, legal and sign-in pages, the owner app (it has its own), and
 * anything printed. Moved here unchanged from BottomNav.
 */
const HIDDEN_PREFIXES = ["/claim", "/Claim", "/session-host", "/SessionHost", "/privacy", "/terms", "/login", "/register", "/about", "/blog", "/changelog", "/icon-generator", "/design-system", "/restaurants", "/Restaurants", "/new-restaurants", "/guest-recovery-audit", "/flyer", "/tent/", "/r/", "/restaurant-dashboard", "/concepts/"];

/** @param {{ pathname: string, search?: string }} location */
export function showsAppNav({ pathname, search = "" }) {
  // "/new" is the owner's demo setup, matched exactly: as a prefix it would
  // also hide the tabs on /new-receipt.
  if (pathname === "/" || pathname === "/new" || HIDDEN_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  // A guest who came from a restaurant's table code is splitting one bill, not
  // using the app. TableEntry marks the hand-off with ?from=table, which
  // survives a reload where router state would not.
  return new URLSearchParams(search).get("from") !== "table";
}

/**
 * The phone's five tabs, in the master brief's words (Kai, 1 Dec 2026), with
 * the one change he chose: "Activity" is "Settle up", because that is the
 * screen it opens. Built at render, after the language has loaded.
 */
export const mobileTabs = () => [
  { label: t("Home"), icon: House, path: "/home" },
  { label: t("Bills"), icon: ReceiptText, path: "/dashboard", also: ["Spending"] },
  { label: t("Scan"), icon: ScanLine, path: "#add", highlight: true },
  { label: t("Settle up"), icon: Wallet, path: "/people" },
  { label: t("Profile"), icon: UserCircle, path: "/profile" },
];

/**
 * The sidebar's destinations. Wider screens have room for Spending as its own
 * line rather than the second half of Bills. Each is a real route: there is no
 * separate Groups or Activity page, so groups are listed under "Your groups"
 * (each one its own link) and activity lives on Home and in each group.
 */
export const sideItems = () => [
  { label: t("Home"), icon: House, path: "/home", match: (p) => p === "/home" || p === "/groups" || p === "/add" },
  { label: t("Bills"), icon: ReceiptText, path: "/dashboard", match: (p) => p === "/dashboard" },
  { label: t("Settle up"), icon: Wallet, path: "/people", match: (p) => p === "/people" },
  { label: t("Spending"), icon: PieChart, path: "/spending", match: (p) => p === "/spending" },
  { label: t("Profile"), icon: UserCircle, path: "/profile", match: (p) => p === "/profile" || p === "/reminders" },
];

/** What the centre Scan button and the sidebar's Add button offer. */
export const addOptions = () => [
  { icon: ScanLine, label: t("Scan a bill"), hint: t("Everyone at the table claims what they had"), path: "/new-receipt" },
  { icon: ReceiptText, label: t("Add an expense"), hint: t("Rent, groceries, a trip: into one of your groups"), path: "/add" },
  { icon: Users, label: t("New group"), hint: t("Roommates, a couple, a trip"), path: "/home?new=1" },
];

const COLLAPSED_KEY = "billtap-sidenav-collapsed";

/** Whether the desktop sidebar is collapsed to a rail; remembered on this device. */
export function readNavCollapsed() {
  try { return localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}

export function writeNavCollapsed(value) {
  try { localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0"); } catch { /* this visit only */ }
}
