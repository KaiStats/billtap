import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { QRCodeSVG } from "qrcode.react";
import Seo from "@/components/Seo";
import { Logo } from "@/components/MarketingChrome";
import LivingTable from "@/components/split-v2/LivingTable";

/*
 * /split-bills/new: the redesigned consumer page, in preview.
 *
 * Direction ("Soft Bento", Nov 2026): warm paper ground, white cards with soft
 * clay depth, gold #f0b429 only for the next action, one pastel per person,
 * Outfit for display and Work Sans for reading. The hero is the product
 * working (the Living Table demo), not a screenshot of it.
 *
 * Preview rules: noindex, not prerendered, not linked from the nav. The live
 * consumer page stays /split-bills (Landing.jsx) until this one is approved.
 *
 * Every claim on this page is tied to code in src/splitBillsNew.test.mjs, the
 * same way src/consumerClaims.test.mjs guards /split-bills. Competitors are
 * not named here; the sourced, named comparison lives on /split-bills.
 */

/**
 * Scales the 390×844 demo phone down to fit narrow screens without changing
 * its internal layout, and reserves only the scaled height.
 * @param {{ children: any }} props
 */
function FitPhone({ children }) {
  const ref = useRef(null);
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setK(Math.min(1, el.clientWidth / 390));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="w-full min-w-0 overflow-hidden" style={{ height: 844 * k }}>
      <div style={{ width: 390, transform: `scale(${k})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
}

const OUTFIT = { fontFamily: "Outfit, 'Inter Tight', system-ui, sans-serif" };
const CARD_SHADOW = { boxShadow: "0 1px 0 rgba(20,24,31,0.04), 0 24px 48px -32px rgba(20,24,31,0.4)" };

function Tick() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
      <circle cx="10" cy="10" r="9" fill="#D6F5E8" />
      <path d="m6 10.2 2.6 2.6L14 7.4" stroke="#0E7A52" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** @param {{ p: string, bg: string, fg: string, size?: number }} props */
function Dot({ p, bg, fg, size = 26 }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center justify-center rounded-full font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42, background: bg, color: fg }}>{p}</span>
  );
}

const USE_CASES = [
  ["Group dinners", "#FFFFFF", "#14181f"],
  ["Birthdays", "#FFD6CF", "#7A2214"],
  ["Trips", "#CFE2FF", "#17407F"],
  ["Roommates", "#C8F0DF", "#0B5E3F"],
  ["Couples", "#E4DBFF", "#4A2BA3"],
  ["Office lunch", "#FFFFFF", "#14181f"],
  ["Bachelor parties", "#f0b429", "#14181f"],
];

const STEPS = [
  ["01", "Scan the receipt", "Point your camera at the check. Every line, the tax and the total come in on their own."],
  ["02", "Share the table", "Friends scan your code or open your link and tap what they had. You watch the table fill in live."],
  ["03", "Get paid back", "Each person pays their exact share in Venmo, Cash App or PayPal with the amount filled in, or Zelle."],
];

const COMPARE = [
  ["Everyone downloads it and makes an account", "Friends join from a link. No app, no account."],
  ["Receipt scanning only on the paid plan", "Receipt scanning on the free plan"],
  ["A few new expenses a day on the free plan", "No daily limit"],
  ["An ad to sit through before you save", "No ads"],
];

export default function SplitBillsNew() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F3EC] text-[#14181f]" style={{ fontFamily: "'Work Sans', Inter, system-ui, sans-serif" }}>
      <Seo
        path="/split-bills/new"
        title="BillTap — One bill. Every expense. Everyone settled."
        description="Scan the bill, share the table and everyone taps their own dishes. Tax and tip follow what each person had. No app, no account, no daily limit."
        noindex
      />

      <header className="max-w-[1200px] mx-auto px-6 py-[22px] flex flex-wrap items-center justify-between gap-4">
        <Link to="/split-bills/new" className="flex items-center gap-2.5 no-underline text-[#14181f]">
          <Logo size={38} alt="" />
          <span className="font-bold text-[22px] tracking-[-0.02em]" style={OUTFIT}>BillTap</span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-1.5">
          <a href="#how" className="hidden md:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">How it works</a>
          <a href="#groups" className="hidden md:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Trips &amp; roommates</a>
          <Link to="/restaurants" className="text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">For restaurants</Link>
          <Link to="/login" className="hidden sm:inline-flex text-[15px] font-medium text-[#14181f] px-3.5 py-3 rounded-xl hover:bg-white/70">Sign in</Link>
          <Link to="/new-receipt" className="ml-1.5 text-[15px] font-bold bg-[#14181f] text-[#FFFBF2] px-[18px] py-3 rounded-[14px]">Start a table</Link>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="max-w-[1200px] mx-auto px-6 pt-10 pb-24 flex flex-wrap items-center gap-14">
          <div className="flex-[999_1_460px] min-w-0 flex flex-col gap-7">
            <span className="self-start inline-flex items-center gap-2 bg-white rounded-full py-2 pl-2 pr-3.5 text-sm font-semibold" style={{ boxShadow: "0 8px 20px -14px rgba(20,24,31,0.35)" }}>
              <span className="bg-[#DDF6EC] text-[#0B5E3F] rounded-full px-2.5 py-1 text-xs font-bold">Try it</span>
              <span className="hidden lg:inline">The table on the right works. Tap a seat.</span>
              <span className="lg:hidden">The table below works. Tap a seat.</span>
            </span>
            <h1 className="m-0 font-bold tracking-[-0.045em] leading-[0.98]" style={{ ...OUTFIT, fontSize: "clamp(46px, 6.4vw, 88px)" }}>
              One bill.<br />Every expense.<br /><span className="text-[#4A5060]">Everyone settled.</span>
            </h1>
            <p className="m-0 max-w-[520px] leading-relaxed text-[#4A5060]" style={{ fontSize: "clamp(17px, 1.5vw, 20px)" }}>
              Scan the receipt and share the table. Everyone taps their own dishes, and tax and tip follow what each person actually had. Friends join from a link: no app, no account.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/new-receipt" className="text-[17px] font-bold bg-[#f0b429] text-[#14181f] px-[26px] py-[18px] rounded-[18px]" style={{ boxShadow: "0 14px 28px -14px rgba(176,127,0,0.7)" }}>Start a table, free</Link>
              <a href="#how" className="text-[17px] font-semibold bg-white text-[#14181f] px-6 py-[18px] rounded-[18px]" style={{ boxShadow: "0 10px 24px -16px rgba(20,24,31,0.35)" }}>See how it works</a>
            </div>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-x-[22px] gap-y-2.5 text-sm font-medium text-[#4A5060]">
              <li className="inline-flex items-center gap-2"><Tick />No download for friends</li>
              <li className="inline-flex items-center gap-2"><Tick />Receipt scanning, free</li>
              <li className="inline-flex items-center gap-2"><Tick />No daily limit</li>
            </ul>
          </div>
          <div className="flex-[1_1_340px] min-w-0 flex justify-center">
            <div className="relative" style={{ width: 390, maxWidth: "100%" }}>
              <FitPhone><LivingTable /></FitPhone>
              <div aria-hidden="true" className="hidden xl:flex absolute items-center gap-2.5 bg-white rounded-[18px] px-3.5 py-3 -rotate-3" style={{ left: -170, top: 120, boxShadow: "0 18px 36px -18px rgba(20,24,31,0.45)" }}>
                <Dot p="M" bg="#CFE2FF" fg="#1D4FA8" size={32} />
                <span className="flex flex-col"><span className="text-sm font-semibold">Maya took the elote</span><span className="text-xs text-[#5B6170]">shared with Dev, ÷2</span></span>
              </div>
              
              <div aria-hidden="true" className="hidden xl:block absolute bg-[#DDF6EC] text-[#0B5E3F] rounded-full px-4 py-2.5 text-sm font-bold" style={{ left: -200, bottom: 120, boxShadow: "0 14px 28px -18px rgba(14,122,82,0.6)" }}>
                Dev paid you $14.31
              </div>
            </div>
          </div>
        </section>

        {/* Use cases */}
        <section aria-label="Made for" className="max-w-[1200px] mx-auto px-6 pb-[88px]">
          <ul className="m-0 p-0 list-none flex flex-wrap justify-center gap-2.5">
            {USE_CASES.map(([label, bg, fg]) => (
              <li key={label} className="text-[15px] font-semibold rounded-full px-[18px] py-3" style={{ background: bg, color: fg }}>{label}</li>
            ))}
          </ul>
        </section>

        {/* Bento */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="m-0 max-w-[640px] font-bold tracking-[-0.04em] leading-[1.02]" style={{ ...OUTFIT, fontSize: "clamp(34px, 4.2vw, 56px)" }}>Fair to the person who only had a salad.</h2>
            <p className="m-0 max-w-[400px] text-[17px] leading-relaxed text-[#4A5060]">Splitting evenly is easy and almost never fair. BillTap splits by the dish, then handles the parts nobody wants to calculate.</p>
          </div>
          <div className="flex flex-wrap gap-4">
            <div className="flex-[2_1_460px] bg-white rounded-[32px] p-8 flex flex-col gap-6" style={CARD_SHADOW}>
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Everyone claims their own</h3>
                <p className="m-0 text-base leading-normal text-[#4A5060]">Tap a dish and it&apos;s yours. Tap one someone else took and you share it. Unclaimed dishes stay outlined until somebody owns up.</p>
              </div>
              <div className="flex flex-col gap-2" aria-hidden="true">
                <div className="flex items-center justify-between bg-[#FFF3D1] border-2 border-[#B07F00] rounded-2xl px-3.5 py-3"><span className="flex items-center gap-2.5 font-semibold"><Dot p="Y" bg="#f0b429" fg="#14181f" />Mezcal margarita</span><span className="font-semibold tabular-nums">$14.00</span></div>
                <div className="flex items-center justify-between bg-white border-2 border-[#ECE5D5] rounded-2xl px-3.5 py-3"><span className="flex items-center gap-2.5 font-semibold"><span className="flex"><Dot p="M" bg="#CFE2FF" fg="#1D4FA8" /><span className="-ml-1.5"><Dot p="D" bg="#C8F0DF" fg="#0E7A52" /></span></span>Elote</span><span className="flex items-center gap-2"><span className="text-xs font-bold bg-[#F1ECE0] text-[#4A5060] rounded-full px-2 py-0.5">÷2</span><span className="font-semibold tabular-nums">$7.50</span></span></div>
                <div className="flex items-center justify-between bg-white border-2 border-dashed border-[#C98E84] rounded-2xl px-3.5 py-3"><span className="font-semibold text-[#4A5060]">Churros · nobody yet</span><span className="font-semibold tabular-nums">$9.00</span></div>
              </div>
            </div>

            <div className="flex-[1_1_300px] bg-[#14181f] text-[#FFFBF2] rounded-[32px] p-8 flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Tax and tip, fairly</h3>
                <p className="m-0 text-base leading-normal text-[#C9CEDA]">Whoever had the $60 steak covers the tip on the $60 steak.</p>
              </div>
              <div className="flex-1" />
              <dl className="m-0 flex flex-col gap-2.5 text-[15px] tabular-nums">
                <div className="flex justify-between text-[#C9CEDA]"><dt>Your dishes</dt><dd className="m-0">$27.40</dd></div>
                <div className="flex justify-between text-[#C9CEDA]"><dt>Tax, your part</dt><dd className="m-0">$2.29</dd></div>
                <div className="flex justify-between text-[#C9CEDA]"><dt>20% tip, your part</dt><dd className="m-0">$5.48</dd></div>
                <div className="h-px bg-[#2E3650]" />
                <div className="flex justify-between items-baseline"><dt className="font-semibold">You pay</dt><dd className="m-0 font-bold text-[34px] text-[#f0b429]" style={OUTFIT}>$35.17</dd></div>
              </dl>
            </div>

            <div className="flex-[1_1_300px] bg-[#CFE2FF] rounded-[32px] p-8 flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em] text-[#0F2A5C]" style={OUTFIT}>Friends join from a link</h3>
                <p className="m-0 text-base leading-normal text-[#17407F]">They scan your code or tap your link. No app store, no sign-up, no password reset at the table.</p>
              </div>
              <div className="flex-1" />
              <div className="self-start bg-white rounded-[22px] p-3.5 flex items-center gap-3.5" style={{ boxShadow: "0 14px 28px -20px rgba(15,42,92,0.6)" }}>
                <QRCodeSVG value="https://billtap.app/new-receipt" size={92} fgColor="#14181f" bgColor="#FFFFFF" level="M" title="QR code that opens BillTap to start a table" />
                <span className="text-[13px] font-semibold leading-snug text-[#17407F] max-w-[110px]">Scan to start a table on your phone</span>
              </div>
            </div>

            <div className="flex-[1_1_300px] bg-white rounded-[32px] p-8 flex flex-col gap-5" style={CARD_SHADOW}>
              <div className="flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Pay the way you already do</h3>
                <p className="m-0 text-base leading-normal text-[#4A5060]">Venmo, Cash App or PayPal with the amount filled in, or Zelle. The money goes straight to your friend.</p>
              </div>
              <div className="flex-1" />
              <ul className="m-0 p-0 list-none flex flex-wrap gap-2">
                {[["Venmo", "#3D95CE"], ["Cash App", "#16A06A"], ["PayPal", "#1D4FA8"], ["Zelle", "#6D1ED4"]].map(([n, c]) => (
                  <li key={n} className="inline-flex items-center gap-2 bg-[#F6F3EC] rounded-[14px] px-3.5 py-3 font-semibold"><span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ background: c }} />{n}</li>
                ))}
              </ul>
            </div>

            <div id="groups" className="flex-[2_1_460px] bg-[#f0b429] rounded-[32px] p-8 flex flex-wrap gap-7 items-center">
              <div className="flex-[1_1_240px] flex flex-col gap-2">
                <h3 className="m-0 font-semibold text-[26px] tracking-[-0.02em]" style={OUTFIT}>Trips and roommates, too</h3>
                <p className="m-0 text-base leading-normal text-[#3A2D00]">Keep a running tab for the cabin, the groceries and the gas. BillTap works out the fewest payments to get everyone square.</p>
              </div>
              <div className="flex-[1_1_240px] bg-[#14181f] text-[#FFFBF2] rounded-[22px] p-[18px] flex flex-col gap-2.5 text-sm tabular-nums">
                <span className="font-semibold text-base" style={OUTFIT}>Tahoe trip · settle in 3</span>
                <span className="flex justify-between"><span>Maya → Ari</span><span className="font-bold">$312.00</span></span>
                <span className="flex justify-between"><span>Dev → You</span><span className="font-bold text-[#f0b429]">$204.00</span></span>
                <span className="flex justify-between"><span>Dev → Ari</span><span className="font-bold">$16.00</span></span>
                <span className="text-xs text-[#B9BFCC]">Sample numbers</span>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="max-w-[1200px] mx-auto px-6 pb-[110px] flex flex-col gap-9 scroll-mt-6">
          <h2 className="m-0 font-bold tracking-[-0.04em] leading-[1.02]" style={{ ...OUTFIT, fontSize: "clamp(34px, 4.2vw, 56px)" }}>Three taps, then dessert.</h2>
          <ol className="m-0 p-0 list-none flex flex-wrap gap-4">
            {STEPS.map(([n, title, body]) => (
              <li key={n} className="flex-[1_1_280px] border-t-[3px] border-[#14181f] pt-5 flex flex-col gap-2.5">
                <span aria-hidden="true" className="font-bold text-[64px] tracking-[-0.05em] leading-none text-[#B07F00]" style={OUTFIT}>{n}</span>
                <h3 className="m-0 font-semibold text-2xl" style={OUTFIT}>{title}</h3>
                <p className="m-0 text-base leading-relaxed text-[#4A5060]">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Comparison */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px]">
          <div className="bg-white rounded-[40px] flex flex-wrap gap-12" style={{ padding: "clamp(28px, 5vw, 64px)", boxShadow: "0 1px 0 rgba(20,24,31,0.04), 0 30px 60px -40px rgba(20,24,31,0.45)" }}>
            <div className="flex-[1_1_320px] flex flex-col gap-4">
              <h2 className="m-0 font-bold tracking-[-0.04em] leading-[1.04]" style={{ ...OUTFIT, fontSize: "clamp(32px, 3.6vw, 48px)" }}>Splitting shouldn&apos;t come with a countdown.</h2>
              <p className="m-0 text-[17px] leading-relaxed text-[#4A5060]">Some split apps now cap how many expenses you can add each day, make you sit through an ad before you save one, and keep receipt scanning for paying users. BillTap was built to get you out of the app, not keep you in it.</p>
              <Link to="/split-bills#pricing" className="self-start text-[15px] font-semibold text-[#14181f] underline underline-offset-4 py-2">See what Free and Pro include</Link>
            </div>
            <table className="flex-[1_1_420px] border-separate border-spacing-y-2.5 text-[15px]">
              <caption className="sr-only">BillTap compared with the usual split app</caption>
              <thead>
                <tr className="text-[13px] font-bold tracking-[0.06em] uppercase text-[#5B6170] text-left">
                  <th scope="col" className="px-4 font-bold">The usual split app</th>
                  <th scope="col" className="px-4 font-bold">BillTap</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([them, us]) => (
                  <tr key={us}>
                    <td className="bg-[#F6F3EC] rounded-l-2xl px-4 py-3.5 text-[#4A5060] align-top">{them}</td>
                    <th scope="row" className="bg-[#FFF3D1] rounded-r-2xl px-4 py-3.5 font-semibold text-left align-top">{us}</th>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Restaurants */}
        <section className="max-w-[1200px] mx-auto px-6 pb-[110px]">
          <div className="bg-[#14181f] text-[#FFFBF2] rounded-[40px] flex flex-wrap items-center justify-between gap-8" style={{ padding: "clamp(28px, 5vw, 64px)" }}>
            <div className="flex-[1_1_420px] flex flex-col gap-3.5">
              <span className="text-[13px] font-bold tracking-[0.08em] uppercase text-[#f0b429]">For restaurants</span>
              <h2 className="m-0 font-bold tracking-[-0.035em] leading-[1.05]" style={{ ...OUTFIT, fontSize: "clamp(30px, 3.4vw, 44px)" }}>Hear about a bad night before the guest leaves.</h2>
              <p className="m-0 max-w-[520px] text-[17px] leading-relaxed text-[#C9CEDA]">BillTap&apos;s Guest Recovery System alerts the owner the moment a table rates you low, and sends every guest the same one-tap Google review link.</p>
            </div>
            <Link to="/restaurants" className="text-[17px] font-bold bg-[#f0b429] text-[#14181f] px-[26px] py-[18px] rounded-[18px]">See BillTap for restaurants</Link>
          </div>
        </section>

        {/* Final CTA */}
        <section className="max-w-[1200px] mx-auto px-6 pb-24">
          <div className="bg-[#f0b429] rounded-[48px] flex flex-col items-center gap-6 text-center" style={{ padding: "clamp(40px, 7vw, 96px) clamp(24px, 5vw, 64px)" }}>
            <h2 className="m-0 max-w-[820px] font-bold tracking-[-0.045em] leading-none" style={{ ...OUTFIT, fontSize: "clamp(38px, 5.6vw, 76px)" }}>Your next dinner is already split.</h2>
            <p className="m-0 max-w-[520px] text-lg leading-normal text-[#3A2D00]">Open BillTap in your browser, scan the check and send the link. That&apos;s the whole setup.</p>
            <Link to="/new-receipt" className="text-lg font-bold bg-[#14181f] text-[#FFFBF2] px-[30px] py-5 rounded-[18px]">Start a table</Link>
          </div>
        </section>
      </main>

      <footer className="max-w-[1200px] mx-auto px-6 pb-12 flex flex-wrap items-center justify-between gap-4 text-sm text-[#4A5060]">
        <span className="flex items-center gap-2.5"><Logo size={28} alt="" />BillTap · C&amp;H Consulting Services, LLC</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-[18px] gap-y-1.5">
          <a href="mailto:hello@billtap.app" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">hello@billtap.app</a>
          <Link to="/restaurants" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">For restaurants</Link>
          <Link to="/privacy" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Privacy</Link>
          <Link to="/terms" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Terms</Link>
          <Link to="/security" className="py-2.5 text-[#4A5060] underline-offset-4 hover:underline">Security</Link>
        </nav>
      </footer>
    </div>
  );
}
