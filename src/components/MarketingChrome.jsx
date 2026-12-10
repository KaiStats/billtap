import { useEffect, useState } from "react";
import { Link } from "react-router";
import { QrCode } from "lucide-react";
import { art, artSrcSet, artSizes } from "@/lib/landing-assets";

/*
 * Nav and footer shared by the two front doors: / (owners) and /split-bills
 * (diners). One layout, two audiences. The audience decides where "Start free"
 * goes and what the footer says, and nothing else, so the two pages cannot
 * drift into different sites.
 *
 * "Start free" never points at a contact form. An owner starts the restaurant
 * trial on /restaurants; a diner starts a split on /new-receipt.
 */

const START = {
  owner: { to: "/restaurants", label: "Start free" },
  diner: { to: "/new-receipt", label: "Start free" },
};

const TAGLINE = {
  owner: "Real-time guest recovery for restaurants. Hear about the bad night while the guest is still at the table.",
  diner: "The fastest way to split a bill. No app, no account, no math, no chasing anyone.",
};

/**
 * Self-hosted logo with a drawn fallback, because a nav with no logo at all is
 * worse than a generic one.
 * @param {{ size?: number, alt?: string }} props
 *   `alt` is "" where the wordmark sits beside the logo and already names it.
 */
export function Logo({ size = 32, alt = "BillTap" }) {
  const [failed, setFailed] = useState(false);
  const src = art("logo");
  if (!src || failed) {
    return (
      <div
        className="rounded-lg flex items-center justify-center shrink-0 bg-primary"
        style={{ width: size, height: size }}
      >
        <QrCode className="text-primary-foreground" style={{ width: size * 0.62, height: size * 0.62 }} />
      </div>
    );
  }
  return (
    <img
      src={src}
      srcSet={artSrcSet("logo") || undefined}
      sizes={artSizes("logo") || undefined}
      alt={alt}
      width={size}
      height={size}
      decoding="async"
      onError={() => setFailed(true)}
      className="rounded-lg shrink-0 object-cover"
      style={{ width: size, height: size }}
    />
  );
}

/**
 * @param {{ audience: "owner" | "diner", links?: { label: string, href: string }[] }} props
 *   `links` are in-page anchors for the middle of the bar.
 */
export function SiteNav({ audience, links = [] }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 50);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const start = START[audience];
  // The other front door, so neither audience lands on a dead end.
  const other = audience === "owner"
    ? { to: "/split-bills", label: "Split a bill" }
    : { to: "/restaurants", label: "For restaurants" };

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-[background-color,border-color] duration-300 motion-reduce:transition-none ${scrolled ? "bg-background border-b border-card-edge" : "border-b border-transparent"}`}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 md:h-[68px]">
          <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5">
            <Logo size={30} alt="" />
            <span className="font-display font-bold text-lg tracking-tight text-foreground hidden min-[360px]:inline">BillTap</span>
          </Link>
          <div className="hidden md:flex items-center gap-8">
            {links.map(l => (
              <a key={l.label} href={l.href} className="inline-flex items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">{l.label}</a>
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            {/* Visible at every width: on a phone this is the only way from one
                audience's page to the other without scrolling to the footer. */}
            <Link to={other.to} className="press inline-flex items-center text-[13px] sm:text-sm font-medium text-muted-foreground transition-colors hover:text-foreground px-1 sm:px-2 whitespace-nowrap">{other.label}</Link>
            <Link to="/login" className="press text-sm font-medium text-muted-foreground transition-colors hover:text-foreground hidden sm:inline-flex items-center px-2">Sign in</Link>
            <Link to={start.to} className="press inline-flex items-center min-h-11 bg-primary text-primary-foreground text-sm font-semibold rounded-xl px-4 transition-colors hover:bg-primary/90">
              {start.label}
            </Link>
          </div>
        </div>
      </div>
    </nav>
  );
}

const linkClass = "inline-flex items-center min-h-11 text-sm text-ink-2 transition-colors hover:text-ink underline-offset-4 hover:underline";

/** @param {{ audience: "owner" | "diner" }} props */
export function SiteFooter({ audience }) {
  const owners = (
    <div key="owners">
      <h3 className="font-semibold text-xs mb-4 text-muted-foreground">For restaurants</h3>
      <ul>
        <li><Link to="/restaurants" className={linkClass}>Plans and trial</Link></li>
        <li><Link to="/guest-recovery-audit" className={linkClass}>Guest recovery audit</Link></li>
        <li><Link to="/login" className={linkClass}>Owner sign in</Link></li>
      </ul>
    </div>
  );
  const diners = (
    <div key="diners">
      <h3 className="font-semibold text-xs mb-4 text-muted-foreground">Split a bill</h3>
      <ul>
        <li><Link to="/new-receipt" className={linkClass}>Scan a receipt</Link></li>
        <li><Link to="/split-bills" className={linkClass}>How splitting works</Link></li>
        <li><a href="/split-bills#pricing" className={linkClass}>Free and Pro</a></li>
      </ul>
    </div>
  );

  return (
    <footer className="py-14 md:py-16 border-t border-border/60">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-10">
          <div className="col-span-2">
            <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5 mb-4">
              <Logo size={30} alt="" />
              <span className="font-display font-bold text-xl tracking-tight text-foreground">BillTap</span>
            </Link>
            <p className="text-sm max-w-xs leading-relaxed text-muted-foreground">{TAGLINE[audience]}</p>
          </div>
          {/* The page's own audience leads. */}
          {audience === "owner" ? [owners, diners] : [diners, owners]}
        </div>
        <div className="pt-8 border-t border-border/60 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">© 2026 BillTap. Built in public by Kai Cogmon.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <Link to="/about" className={linkClass}>About</Link>
            <Link to="/blog" className={linkClass}>Blog</Link>
            <Link to="/terms" className={linkClass}>Terms</Link>
            <Link to="/privacy" className={linkClass}>Privacy</Link>
            <Link to="/privacy#privacy-choices" className={linkClass}>Your Privacy Choices</Link>
            <Link to="/security" className={linkClass}>Security</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

/** The plain header for the reading pages (about, blog): the mark, home, and the one action. */
export function ReadingHeader() {
  return (
    <header className="border-b border-card-edge">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-2 flex items-center justify-between gap-3">
        <Link to="/" aria-label="BillTap home" className="flex items-center gap-2.5 min-h-11 text-ink no-underline">
          <Logo size={28} alt="" />
          <span className="font-display font-bold text-lg">BillTap</span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          <Link to="/restaurants" className="hidden min-[400px]:inline-flex items-center min-h-11 px-3 rounded-xl text-[15px] font-medium text-ink whitespace-nowrap hover:bg-secondary">For restaurants</Link>
          <Link to="/new-receipt" className="inline-flex items-center min-h-11 px-4 rounded-xl text-[15px] font-semibold whitespace-nowrap bg-ink text-white hover:bg-ink/90">Split a bill</Link>
        </nav>
      </div>
    </header>
  );
}
