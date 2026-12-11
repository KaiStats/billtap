import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import { LayoutDashboard, HeartHandshake, Activity, LineChart, FileText, MapPin, Settings, MoreHorizontal, Lock, X } from "lucide-react";

/**
 * The seven places in the restaurant app, in the order the spec gives them.
 *
 * One list, read by the sidebar, the phone bar, App.jsx's route, the Worker's
 * route pattern and the tests, so a section cannot exist in one and not the
 * others. `module` marks a section that belongs to a paid module: it stays in
 * the navigation with a lock, because an owner who cannot see that Financial
 * Intelligence exists cannot ask for it.
 */
export const OWNER_SECTIONS = [
  { id: "overview", path: "/restaurant-dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "recovery", path: "/restaurant-dashboard/recovery", label: "Guest Recovery", icon: HeartHandshake, module: "guest_recovery" },
  { id: "activity", path: "/restaurant-dashboard/activity", label: "Live Activity", icon: Activity },
  { id: "finance", path: "/restaurant-dashboard/finance", label: "Financial Intelligence", icon: LineChart, module: "finance" },
  { id: "reports", path: "/restaurant-dashboard/reports", label: "Reports", icon: FileText },
  { id: "locations", path: "/restaurant-dashboard/locations", label: "Team & Locations", icon: MapPin },
  { id: "settings", path: "/restaurant-dashboard/settings", label: "Settings", icon: Settings },
];

/** The four on the phone bar; the rest live behind "More". */
const PHONE_BAR = ["overview", "recovery", "activity"];

/**
 * The frame every restaurant screen sits in. BillTap 2.0 spec, "Restaurant
 * application".
 *
 * Desktop (1024px and up): a sidebar with all seven sections beside the page.
 * Phones and tablets: the restaurant's name on top and a bottom bar with
 * Overview, Recovery, Activity and More; More opens the other four.
 *
 * It draws only the frame. Which section shows is the route's business, and
 * the data comes from the page — one load for every section, so moving between
 * them is instant and nothing is fetched twice.
 *
 * @param {{ name: string, subline?: any, current: string, children: any,
 *   switcher?: any, locked?: (id: string) => boolean }} props
 */
export default function OwnerShell({ name, subline = null, current, children, switcher = null, locked = () => false }) {
  const [more, setMore] = useState(false);
  // Choosing a section from More closes it, and so does Escape.
  useEffect(() => { setMore(false); }, [current]);
  useEffect(() => {
    if (!more) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);

  const item = (s, compact = false) => {
    const Icon = s.icon;
    const active = s.id === current;
    const isLocked = locked(s.id);
    return (
      <Link
        key={s.id}
        to={s.path}
        onClick={() => setMore(false)}
        aria-current={active ? "page" : undefined}
        // BillTap 2.0 (Figma "19 · Owner overview"): the section you are on
        // is a tinted pill with ink text, the same as the guest app's bottom
        // bar, not a gold fill. Gold is for the one thing to do on the page.
        className={`${compact
          ? "flex flex-col items-center justify-center gap-1 flex-1 min-h-14 py-2 text-xs font-semibold rounded-xl"
          : "flex items-center gap-3 px-3 min-h-11 py-2.5 rounded-xl text-sm font-semibold"} ${active ? "bg-secondary text-ink" : "text-ink-2 hover:text-ink hover:bg-secondary/60"}`}
      >
        <Icon className={compact ? "w-5 h-5" : "w-4 h-4 shrink-0"} aria-hidden="true" />
        <span className={compact ? "" : "flex-1"}>{compact && s.id === "recovery" ? "Recovery" : s.label}</span>
        {!compact && isLocked && <Lock className="w-3.5 h-3.5" aria-label="Not on your plan" />}
      </Link>
    );
  };

  const header = (
    <div>
      <p className="text-xs font-bold uppercase tracking-[0.08em] text-ink-2" aria-hidden="true">Owner</p>
      <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-[-0.02em] leading-tight text-ink">{name}</h1>
      {switcher}
      {subline ? <p className="mt-1 text-sm text-ink-2">{subline}</p> : null}
    </div>
  );

  const phoneMore = OWNER_SECTIONS.filter((s) => !PHONE_BAR.includes(s.id));
  const moreActive = phoneMore.some((s) => s.id === current);

  return (
    <div data-restaurant-side className="min-h-screen lg:flex bg-background text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r px-4 py-8 sticky top-0 h-screen bg-card-fill border-card-edge">
        <div className="px-3">
          <div className="text-xs font-bold uppercase tracking-[0.08em] text-ink-2">BillTap for restaurants</div>
          {/* Which room you are in, where the eye starts on a laptop. Not a
              heading: the page's h1 already names it. */}
          <div className="mt-1 font-display text-lg font-bold text-ink truncate" aria-hidden="true">{name}</div>
        </div>
        <nav aria-label="Restaurant" className="mt-6 flex flex-col gap-1">
          {OWNER_SECTIONS.map((s) => item(s))}
        </nav>
      </aside>

      <div className="flex-1 min-w-0">
        {/* A div, not <main>: App.jsx already wraps every page in the one
            <main id="main-content"> the skip link points at. */}
        <div data-owner-content className="max-w-5xl mx-auto px-5 pt-8 pb-28 lg:py-10">
          {header}
          {children}
        </div>
      </div>

      {/* Phone and tablet bar */}
      <nav aria-label="Restaurant" className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t px-2 pt-1 pb-[max(env(safe-area-inset-bottom),6px)] flex gap-1 bg-card-fill border-card-edge">
        {OWNER_SECTIONS.filter((s) => PHONE_BAR.includes(s.id)).map((s) => item(s, true))}
        <button
          type="button"
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
          aria-controls="owner-more"
          className={`flex flex-col items-center justify-center gap-1 flex-1 min-h-14 py-2 text-xs font-semibold rounded-xl ${moreActive ? "bg-secondary text-ink" : "text-ink-2 hover:text-ink"}`}
        >
          <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
          More
        </button>
      </nav>
      {more && (
        <div className="lg:hidden fixed inset-0 z-40" role="presentation">
          <button type="button" aria-label="Close"
            className="absolute inset-0 w-full h-full cursor-default bg-ink/35" onClick={() => setMore(false)} />
          <div id="owner-more" role="dialog" aria-modal="true" aria-label="More sections"
            className="absolute inset-x-0 bottom-0 rounded-t-3xl p-4 pb-[max(env(safe-area-inset-bottom),16px)] bg-card-fill">
            <div className="flex items-center justify-between px-2 pb-2">
              <span className="font-display text-base font-bold">More</span>
              <button type="button" onClick={() => setMore(false)} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-full bg-card-fill border border-card-edge">
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-col gap-1">{phoneMore.map((s) => item(s))}</div>
          </div>
        </div>
      )}
    </div>
  );
}
