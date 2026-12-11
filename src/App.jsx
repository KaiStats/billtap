import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { BrowserRouter as Router, Route, Routes, useLocation, Navigate, useParams } from 'react-router';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ProtectedRoute from '@/components/ProtectedRoute';
import BottomNav from '@/components/BottomNav';
import { readNavCollapsed, showsAppNav, writeNavCollapsed } from '@/lib/appNav';
import ThemeProvider from '@/components/ThemeProvider';
import RouteTheme from '@/components/RouteTheme';
import { TabNavigationProvider, useTabNav } from '@/lib/TabNavigationContext';
import EnvironmentBadge from '@/components/EnvironmentBadge';
import { useScrollBehavior } from '@/hooks/useScrollBehavior';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { handleDeepLink } from '@/lib/deepLinking';
import { lazyPage, endSnapshotBoot } from '@/lib/lazyPage';
import { t } from "../shared/i18n.js";

/*
 * ── The shadcn chunk, kept off the entry ──────────────────────────────────
 *
 * These four were static imports, and between them they were the only reason
 * the entry chunk contained tailwind-merge — 97 kB of raw source, 44% of the
 * entry, downloaded and parsed by every visitor to every page.
 *
 * None of them paints anything on a normal page view. MutationErrorToast
 * returns null unconditionally (it exists to hold an event listener),
 * PWAInstallPrompt returns null until `beforeinstallprompt` fires, Toaster
 * renders an empty container until something dispatches a toast, and
 * AuthLoadingSkeleton only mounts on the routes in AUTH_GATED_ROUTES. The
 * landing page renders all four as nothing, and paid 97 kB for the privilege.
 *
 * Lazily loaded they land in one shared chunk, because all four reach
 * tailwind-merge through cn(). That chunk is fetched when a toast is first
 * needed or a gated route is first visited, which is after the marketing
 * pages are done with it.
 *
 * They are NOT rewritten to drop cn(): Skeleton merges "rounded-md" against a
 * caller's "rounded", which is exactly the conflict twMerge exists to resolve.
 * Swapping it for clsx would change what renders. The dependency is real; only
 * its position on the critical path was wrong.
 *
 * The toast store is module-level state in use-toast.jsx, and both the
 * dispatcher and Toaster resolve to the same chunk, so a toast fired before
 * the chunk lands is still in the store when Toaster mounts and renders.
 */
const Toaster = lazy(() => import('@/components/ui/toaster').then(m => ({ default: m.Toaster })));
const MutationErrorToast = lazy(() => import('@/components/MutationErrorToast'));
const AuthLoadingSkeleton = lazy(() => import('@/components/AuthLoadingSkeleton'));
const PWAInstallPrompt = lazy(() => import('@/components/PWAInstallPrompt'));

const Home        = lazy(() => import('@/pages/Home'));
// The consumer front door (Home + Social). Replaced the owner landing at / and
// the old /split-bills page on 20 Nov 2026; owners arrive at /restaurants.
// Tablet and desktop navigation. Lazy: a guest scanning a table code on a
// phone never draws it, so never downloads it.
const SideNav = lazy(() => import('@/components/SideNav'));
// Internal design concepts for review (Dec 2026), noindex: four directions
// for the dashboard on real data (D, glass, added 11 Dec). Each draws its own navigation.
const ConceptEditorial = lazyPage(() => import('@/pages/concepts/ConceptEditorial'));
const ConceptWorkspace = lazyPage(() => import('@/pages/concepts/ConceptWorkspace'));
const ConceptBanking = lazyPage(() => import('@/pages/concepts/ConceptBanking'));
const ConceptGlass = lazyPage(() => import('@/pages/concepts/ConceptGlass'));
const FrontPage   = lazyPage(() => import('@/pages/FrontPage'));
const Restaurants = lazyPage(() => import('@/pages/Restaurants'));
const TableEntry  = lazyPage(() => import('@/pages/TableEntry'));
const RestaurantDashboard = lazy(() => import('@/pages/RestaurantDashboard'));
const Login       = lazyPage(() => import('@/pages/Login'));
const Register    = lazy(() => import('@/pages/Register'));
const IconGenerator = lazy(() => import('@/pages/IconGenerator'));
// The BillTap 2.0 kit on one page. Internal and noindex, like /icon-generator.
const DesignSystem = lazy(() => import('@/pages/DesignSystem'));
const Privacy     = lazyPage(() => import('@/pages/Privacy'));
const Terms       = lazyPage(() => import('@/pages/Terms'));
const Security    = lazyPage(() => import('@/pages/Security'));
const Claim       = lazyPage(() => import('@/pages/Claim'));
const NewReceipt  = lazyPage(() => import('@/pages/NewReceipt'));
const Dashboard   = lazy(() => import('@/pages/Dashboard'));
const SessionHost = lazy(() => import('@/pages/SessionHost'));
const ReceiptDetail = lazy(() => import('@/pages/ReceiptDetail'));
const About       = lazyPage(() => import('@/pages/About'));
const Blog        = lazyPage(() => import('@/pages/Blog'));
const BlogPost01PodiumAlternative = lazyPage(() => import('@/pages/BlogPost01PodiumAlternative'));
const BlogPost02Catch1StarEarly = lazyPage(() => import('@/pages/BlogPost02Catch1StarEarly'));
const BlogPost03QRWithoutPOS = lazyPage(() => import('@/pages/BlogPost03QRWithoutPOS'));
const BlogPost04CostOfOneLostRegular = lazyPage(() => import('@/pages/BlogPost04CostOfOneLostRegular'));
const BlogPost05FasterCheckoutMoreTurns = lazyPage(() => import('@/pages/BlogPost05FasterCheckoutMoreTurns'));
const NewRestaurants = lazyPage(() => import('@/pages/NewRestaurants'));
const GuestRecoveryAudit = lazyPage(() => import('@/pages/GuestRecoveryAudit'));
const Flyer = lazy(() => import('@/pages/Flyer'));
const Tent = lazy(() => import('@/pages/Tent'));
const Changelog   = lazyPage(() => import('@/pages/Changelog'));
const Profile     = lazy(() => import('@/pages/Profile'));
const NewDemo     = lazy(() => import('@/pages/NewDemo'));
const AddExpense  = lazy(() => import('@/pages/AddExpense'));
const People      = lazy(() => import('@/pages/People'));
const ActivityPage = lazy(() => import('@/pages/Activity'));
const Spending    = lazy(() => import('@/pages/Spending'));
const Group       = lazy(() => import('@/pages/Group'));
const Reminders   = lazy(() => import('@/pages/Reminders'));

/**
 * Routes whose code src/main.jsx fetches before mounting, so a prerendered
 * page is replaced by itself and never by a spinner. See src/lib/lazyPage.js.
 *
 * The public, first-visit routes: the prerendered marketing pages, and the
 * three a guest lands on from a QR code or a shared link.
 */
const PRELOADABLE = {
  '/': FrontPage,
  '/restaurants': Restaurants,
  '/privacy': Privacy,
  '/terms': Terms,
  '/security': Security,
  '/about': About,
  '/blog': Blog,
  '/blog/podium-alternative': BlogPost01PodiumAlternative,
  '/blog/catch-1-star-early': BlogPost02Catch1StarEarly,
  '/blog/qr-without-pos-change': BlogPost03QRWithoutPOS,
  '/blog/cost-of-one-lost-regular': BlogPost04CostOfOneLostRegular,
  '/blog/faster-checkout-more-turns': BlogPost05FasterCheckoutMoreTurns,
  '/new-restaurants': NewRestaurants,
  '/guest-recovery-audit': GuestRecoveryAudit,
  '/changelog': Changelog,
  '/login': Login,
  '/claim': Claim,
  '/new-receipt': NewReceipt,
};

/** @param {string} pathname */
export function preloadRoute(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const page = PRELOADABLE[path] || (/^\/[rf]\/[^/]+(\/rate)?$/.test(path) ? TableEntry : null);
  return page ? page.preload() : Promise.resolve();
}

/**
 * `/f/<slug>` → `/r/<slug>`, keeping whatever was on the query string.
 *
 * The cards carry the right slug and the wrong letter in front of it. Rendered
 * rather than redirected in a router config because the slug has to be read
 * from the path and handed to the destination, and `useParams` is the thing
 * that knows it.
 */
const PrintedTentRedirect = () => {
  const { slug } = useParams();
  const { search } = useLocation();
  return <Navigate to={`/r/${slug}${search}`} replace />;
};

const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center" style={{ background: '#070b16' }}>
    <div className="flex flex-col items-center gap-3.5">
      <div className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: '#00c896', boxShadow: '0 12px 40px -8px rgba(0,200,150,0.5)' }}>
        <span className="font-black text-lg" style={{ color: '#04140f' }}>B</span>
      </div>
      <div className="flex gap-1.5">
        {[0,1,2].map(i => (
          <div key={i} className="w-1.5 h-1.5 rounded-full" style={{ background: '#00c896', animation: `pulse 1.2s cubic-bezier(0.23,1,0.32,1) ${i*0.2}s infinite` }} />
        ))}
      </div>
      <style>{`@keyframes pulse{0%,100%{opacity:0.3;transform:scale(0.8)}50%{opacity:1;transform:scale(1)}}`}</style>
    </div>
  </div>
);

/**
 * The page transition, as three CSS classes rather than an animation library.
 *
 * See "Page transitions" in src/index.css for why: framer-motion was imported
 * at this module's scope, so it was eager and modulepreloaded, and a guest
 * scanning a table tent downloaded 39.4 kB of it for a transition that route
 * does not even use.
 *
 * `direction` picks the keyframe. The reduced-motion case now lives with the
 * keyframes instead of being re-derived here through useReducedMotion(), which
 * is the whole reason CSS is the right home for this.
 *
 * @param {{ children?: any, direction?: any, [key: string]: any }} props
 */
const AnimatedPage = ({ children, direction }) => (
  <div className="w-full page-enter" data-direction={direction || "forward"}>
    {children}
  </div>
);

/**
 * Routes that genuinely cannot render before we know who the user is. Everything
 * else — the marketing pages, the guest /r/<slug> flow, auth screens — paints
 * immediately and lets auth resolve underneath.
 *
 * Mirrors the ProtectedRoute block below; keep the two in step.
 */
const AUTH_GATED_ROUTES = new Set([
  // Not /home: groups and splits are one app, and a guest with no account
  // keeps groups and bills on their own phone. Home shows them; an account
  // only adds the groups saved on other devices.
  // Not /new-receipt: a guest arriving from a table tent has no account, and
  // gating it would make them wait on an auth round-trip only to be bounced.
  // Not /dashboard: it shows a guest the splits recorded on their own phone.
  // Neither /session-host nor /receipt-detail: both are host screens for a
  // split that may have been created by someone with no account at all.
  // Not /receipt-detail: the host of a table-tent split has no account, and
  // that is the screen where payments get confirmed. See the route itself for
  // why opening it is safe.
  '/profile',
  '/restaurant-dashboard',
  // The BillTap 2.0 sections, from OWNER_SECTIONS in src/components/owner/OwnerShell.jsx.
  '/restaurant-dashboard/recovery',
  '/restaurant-dashboard/activity',
  '/restaurant-dashboard/finance',
  '/restaurant-dashboard/reports',
  '/restaurant-dashboard/locations',
  '/restaurant-dashboard/settings',
  // The demo tool. Gated because it is only ever opened by a signed-in
  // operator, and a flash of the create form at a signed-out visitor is a
  // flash of a screen that publishes pages in the name of a business that has
  // not agreed to one.
  '/new',
]);

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError } = useAuth();
  const location = useLocation();
  const { directionRef } = useTabNav();
  const [navCollapsed, setNavCollapsed] = useState(readNavCollapsed);

  useScrollBehavior();
  useNetworkStatus();

  useEffect(() => {
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'page_view', {
        page_path: location.pathname,
        device_type: isMobile ? 'mobile' : 'desktop',
      });
    }
  }, [location.pathname]);

  // The first navigation ends the snapshot takeover: every page after the one
  // the visitor landed on is a real arrival and gets its entrance animation.
  const firstPath = useRef(location.pathname);
  useEffect(() => {
    if (location.pathname !== firstPath.current) endSnapshotBoot();
  }, [location.pathname]);

  useEffect(() => {
    if (!location.pathname || location.pathname === '/') return;
    const deepLink = handleDeepLink(location);
    if (deepLink.state && deepLink.state.sessionId) {
      sessionStorage.setItem('deepLinkState', JSON.stringify(deepLink.state));
    }
  }, [location]);

  // Only the signed-in surface waits on auth.
  //
  // This gate used to be unconditional, which meant every public page —
  // including /restaurants, where the ads land — rendered a loading skeleton
  // until base44.auth.me() came back. For an anonymous visitor that call is
  // guaranteed to fail, so the landing page's first paint was blocked on a
  // round-trip whose only possible outcome was 401.
  //
  // Nothing is lost by dropping it here: ProtectedRoute already returns its own
  // fallback while isLoadingAuth is true, and Dashboard, Home, Profile and
  // SessionHost each check the flag themselves. This is belt-and-braces that
  // only ever charged the pages which do not need it.
  if ((isLoadingPublicSettings || isLoadingAuth) && AUTH_GATED_ROUTES.has(location.pathname)) {
    return <Suspense fallback={null}><AuthLoadingSkeleton /></Suspense>;
  }

  if (authError?.type === 'user_not_registered') {
    return <UserNotRegisteredError />;
  }

  const direction = directionRef.current;
  const hasNav = showsAppNav(location);
  // From 768px the app's navigation is a rail or sidebar (SideNav), so <main>
  // is padded by its width: 76px, or 248px for the open sidebar from 1024px.
  const navPad = hasNav ? (navCollapsed ? 'md:pl-[76px]' : 'md:pl-[76px] lg:pl-[248px]') : '';

  return (
    <div className="flex flex-col min-h-screen">
      {/*
        Skip link, and the <main> it points at.

        Neither existed. Every route rendered as anonymous <div>s inside another
        <div> — the only <main> element in the tree was in ui/sidebar.jsx, which
        nothing imports. So a screen-reader user had no landmark to jump to and
        no way to hear where the page content began, and a keyboard user hit
        every item in BottomNav and every header control before reaching the
        receipt they came to split. That is WCAG 2.4.1 (Bypass Blocks) and
        1.3.1, and it applied to all 22 routes.

        Done once here rather than page by page, because that is what puts it on
        routes nobody remembers to update.

        Visually hidden until focused: `sr-only` collapses it to a 1px clip,
        `focus:not-sr-only` restores it, so a sighted keyboard user sees it on
        the first Tab and a mouse user never does. tabIndex={-1} on <main> lets
        it receive programmatic focus from the link without entering the tab
        order itself.
      */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-100 focus:rounded-lg focus:px-4 focus:py-2 focus:font-semibold bg-primary text-primary-foreground shadow-glow"
      >
        {/* Was hard-coded English in the pre-2.0 mint-on-navy colours. */}
        {t("Skip to main content")}
      </a>
      <main id="main-content" tabIndex={-1} className={`w-full transition-[padding] duration-200 motion-reduce:transition-none ${navPad}`}>
      <Suspense fallback={<PageLoader />}>
          <Routes location={location} key={location.pathname}>
            {/* Public routes */}
            <Route path="/" element={<AnimatedPage direction={direction}><FrontPage /></AnimatedPage>} />
            {/* Old addresses for the consumer page. The Worker 301s them on a
                full load; these cover a link followed inside the app. */}
            <Route path="/split-bills" element={<Navigate to={{ pathname: "/", hash: window.location.hash }} replace />} />
            <Route path="/split-bills/new" element={<Navigate to="/" replace />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/security" element={<Security />} />
            <Route path="/icon-generator" element={<IconGenerator />} />
            <Route path="/design-system" element={<DesignSystem />} />
            <Route path="/concepts/a" element={<ConceptEditorial />} />
            <Route path="/concepts/b" element={<ConceptWorkspace />} />
            <Route path="/concepts/c" element={<ConceptBanking />} />
            <Route path="/concepts/d" element={<ConceptGlass />} />
            <Route path="/about" element={<About />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/podium-alternative" element={<BlogPost01PodiumAlternative />} />
            <Route path="/blog/catch-1-star-early" element={<BlogPost02Catch1StarEarly />} />
            <Route path="/blog/qr-without-pos-change" element={<BlogPost03QRWithoutPOS />} />
            <Route path="/blog/cost-of-one-lost-regular" element={<BlogPost04CostOfOneLostRegular />} />
            <Route path="/blog/faster-checkout-more-turns" element={<BlogPost05FasterCheckoutMoreTurns />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="/claim" element={<AnimatedPage direction={direction}><Claim /></AnimatedPage>} />
            <Route path="/new-receipt" element={<AnimatedPage direction={direction}><NewReceipt /></AnimatedPage>} />
            {/*
              Not protected, for the same reason /new-receipt is not.

              This is where the host confirms that each diner's money arrived. A
              split started from a restaurant's table tent is created by someone
              with no account — that is the product's premise — so gating this
              route sent the host to /login and left them unable to reach the one
              screen that settles their bill. Everyone at the table could pay;
              nobody could ever be recorded as having paid.

              Safe to open because the authorization moved to where it belongs.
              getSessionAsHost and confirmPayment each demand the host key minted
              at creation, or proven ownership, and answer 403 without it. An
              anonymous visitor holding only a session id falls through to an
              ordinary entity read, which Base44's rules answer with nothing.
            */}
            <Route path="/receipt-detail" element={<AnimatedPage direction={direction}><ReceiptDetail /></AnimatedPage>} />
            {/*
              Open for the same reason. This is where the QR code lives, and the
              host of a table-tent split has no account — so gating it left them
              holding a split that nobody could be invited to join, and no way
              to enter the payment handle the whole table was meant to send
              money to. generateQRSignature and updateSplitSettings both demand
              the host key and answer 403 without it.
            */}
            <Route path="/session-host" element={<AnimatedPage direction={direction}><SessionHost /></AnimatedPage>} />
            {/*
              Open too. The landing page promises a bill history, and a guest
              has no account for Base44 to key one off — so this screen used to
              answer the product's primary user by replacing the page with the
              landing page. It now reads the local index in
              src/lib/splitHistory.js and re-checks those splits through the
              scoped endpoints, which return a diner their own share and nobody
              else's.
            */}
            <Route path="/dashboard" element={<AnimatedPage direction={direction}><Dashboard /></AnimatedPage>} />
            {/*
              Groups: roommates, couples and trips. Open, for the reason every
              split screen is: nobody in a group needs an account. /g/<id> is
              readable by anyone with the link; changes need the edit key or
              the creator's sign-in, checked in worker/routes/fn/groups.js.
            */}
            {/* Groups and splits are one app: the old groups list is Home now. Kept
                so links and bookmarks to /groups still land somewhere useful. */}
            <Route path="/groups" element={<Navigate to="/home" replace />} />
            <Route path="/home" element={<AnimatedPage direction={direction}><Home /></AnimatedPage>} />
            <Route path="/add" element={<AnimatedPage direction={direction}><AddExpense /></AnimatedPage>} />
            <Route path="/people" element={<AnimatedPage direction={direction}><People /></AnimatedPage>} />
            <Route path="/activity" element={<AnimatedPage direction={direction}><ActivityPage /></AnimatedPage>} />
            <Route path="/spending" element={<AnimatedPage direction={direction}><Spending /></AnimatedPage>} />
            <Route path="/g/:id" element={<AnimatedPage direction={direction}><Group /></AnimatedPage>} />
            {/* Confirm or stop group reminder emails. Open: the token in the link is the authority. */}
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/restaurants" element={<Restaurants />} />
            <Route path="/new-restaurants" element={<NewRestaurants />} />
            <Route path="/guest-recovery-audit" element={<GuestRecoveryAudit />} />
            <Route path="/flyer" element={<Flyer />} />
            <Route path="/tent/:slug" element={<Tent />} />
            <Route path="/r/:slug" element={<TableEntry />} />
            {/*
              The pay-first entrance, and the same screen.

              A counter-service room takes the money before the food, so the
              moment this product hangs everything off — "I've paid" — happens
              there before the first bite. The code goes on the cup, the bag,
              the number tent or the receipt footer instead, and it has to open
              on the question rather than on a button that photographs a bill.

              A path rather than a query string because it is printed, read
              aloud, and typed off a sticker by people who are not looking at a
              keyboard. It is available to every restaurant, not only the ones
              set to counter service: a dining room with a takeout window needs
              the split tent on the tables and this on the bags, and no single
              setting on the row describes both halves of that building.
            */}
            <Route path="/r/:slug/rate" element={<TableEntry rateFirst />} />
            {/*
              The prefix a batch of printed cards used by mistake.

              The edge handles this with a 301 — see PRINT_PREFIX_REDIRECT in
              worker/index.js, which is the one that matters, because a phone
              scanning a QR code never reaches React until the Worker has
              already answered. This covers the two places nothing sits in
              front of the SPA: the dev server, and navigation inside the app
              once it has booted.

              `replace` so the broken URL does not sit in history behind the
              working one, waiting for a back button.
            */}
            <Route path="/f/:slug" element={<PrintedTentRedirect />} />

            {/* Auth routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            {/*
              Login.jsx has linked to /forgot-password since it was written and
              the route never existed, so forgetting a password ended at a 404.
              /reset-password is where the emailed link lands — it must be a
              real route at the edge as well, or the Worker answers that deep
              link with a 404 before React ever loads. See SPA_ROUTES in
              worker/index.js.
            */}
            {/*
              Kept as redirects, not removed. Both paths are in Base44's old
              reset emails and in people's history, and a 404 is a worse answer
              than the sign-in screen for somebody who is trying to get in.
              There is nothing to reset any more — see src/pages/Login.jsx.
            */}
            <Route path="/forgot-password" element={<Navigate to="/login" replace />} />
            <Route path="/reset-password" element={<Navigate to="/login" replace />} />

            {/* Legacy capitalized redirects */}
            {/* caseSensitive: React Router matches paths case-insensitively by
                default, so "/Profile" also matched "/profile". The real /profile
                is declared after this block, so from 20 Nov to 1 Dec 2026 the
                redirect won: /profile redirected to itself and rendered nothing,
                signed in or out — no sign-out, language or delete-account
                screen. These only ever meant the capitalised links. */}
            <Route caseSensitive path="/About" element={<Navigate to="/about" replace />} />
            <Route caseSensitive path="/Blog" element={<Navigate to="/blog" replace />} />
            <Route caseSensitive path="/Changelog" element={<Navigate to="/changelog" replace />} />
            <Route caseSensitive path="/Claim" element={<Navigate to="/claim" replace />} />
            <Route caseSensitive path="/Restaurants" element={<Navigate to="/restaurants" replace />} />
            <Route caseSensitive path="/Home" element={<Navigate to="/home" replace />} />
            <Route caseSensitive path="/NewReceipt" element={<Navigate to="/new-receipt" replace />} />
            <Route caseSensitive path="/Dashboard" element={<Navigate to="/dashboard" replace />} />
            <Route caseSensitive path="/SessionHost" element={<Navigate to="/session-host" replace />} />
            <Route caseSensitive path="/ReceiptDetail" element={<Navigate to="/receipt-detail" replace />} />
            <Route caseSensitive path="/Profile" element={<Navigate to="/profile" replace />} />

            {/* Protected host routes */}
            <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to="/login" replace />} />}>
              <Route path="/profile" element={<AnimatedPage direction={direction}><Profile /></AnimatedPage>} />
              <Route path="/restaurant-dashboard" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/recovery" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/activity" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/finance" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/reports" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/locations" element={<RestaurantDashboard />} />
              <Route path="/restaurant-dashboard/settings" element={<RestaurantDashboard />} />
              {/*
                The demo tool. Deliberately not linked from any page — see
                src/pages/NewDemo.jsx. Sitting under ProtectedRoute is a
                convenience so an unauthenticated visitor lands on /login
                instead of a form that cannot work; the control that matters is
                the operator allowlist in worker/routes/functions.js, which
                answers 403 to every signed-in user who is not on it.
              */}
              <Route path="/new" element={<NewDemo />} />
            </Route>

            <Route path="*" element={<PageNotFound />} />
          </Routes>
      </Suspense>
      </main>
      <BottomNav />
      {hasNav && (
        <Suspense fallback={null}>
          <SideNav collapsed={navCollapsed} onToggle={() => setNavCollapsed((c) => { writeNavCollapsed(!c); return !c; })} />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <PWAInstallPrompt />
      </Suspense>
      {/* Renders nothing in production. Everywhere else it is the only thing on
          screen that distinguishes a test bill from a real restaurant's. */}
      <EnvironmentBadge />
    </div>
  );
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <RouteTheme />
            <TabNavigationProvider>
              <AuthenticatedApp />
            </TabNavigationProvider>
          </Router>
          <Suspense fallback={null}>
            <MutationErrorToast />
            <Toaster />
          </Suspense>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;