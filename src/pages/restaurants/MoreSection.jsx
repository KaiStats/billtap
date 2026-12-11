/**
 * More detail, folded: table turns and Financial Intelligence.
 *
 * Part of the /restaurants page (src/pages/Restaurants.jsx), moved here
 * verbatim when that file was split by section. Copy guards in
 * src/csp.test.mjs read every file in this folder.
 */
import { Check, ChevronDown,
} from "lucide-react";
import { SAMPLE_RESTAURANT, FINANCE_SAMPLE, FINANCE_STEPS } from "./content";
import { TurnCalculator, Reveal } from "./widgets";

export default function MoreSection() {
  return (
    <>
      {/* ── More detail, folded ──────────────────────────────
          Table turns and Financial Intelligence are real, but secondary to
          guest recovery; folded so the main story reads in one pass. Opens
          itself when linked to #turns or #finances (blog posts link #turns). */}
      <section id="more" className="relative max-w-6xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24">
        <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>If you want the detail</p>
        {[
          { key: "turns", label: "Faster table turns, and the calculator", body: (
<section id="turns" className="px-6 pb-8">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-start">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>Turn tables faster</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              The meal is over. The table isn&apos;t.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
              The slowest part of a table is the end. Flag the server. Wait for the check.
              Work out who had what. Wait for the cards. Wait to sign. Meanwhile your
              host is quoting a wait to the party at the door.
            </p>
            <ul className="mt-6 space-y-3">
              {[
                "Guests split on their own phones the moment they're ready — no waiting to be noticed",
                "No server standing at the table doing math on six cards",
                "Your servers are back on the floor, not stuck at the terminal",
                "The table clears sooner, and the next party sits sooner",
              ].map((t) => (
                <li key={t} className="flex items-start gap-2.5 text-sm font-light" style={{ color: "var(--text-primary)" }}>
                  <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--money-owed)" }} aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm font-light" style={{ color: "var(--text-tertiary)" }}>
              Counter service already turns on its own — there, BillTap is about the reviews.
            </p>
          </Reveal>
          <Reveal delay={0.08}>
            <TurnCalculator />
          </Reveal>
        </div>
      </section>
          ) },
          { key: "finances", label: "Optional add-on: Financial Intelligence (your P&L, read for you)", body: (
<section id="finances" className="px-6 pb-8">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <p className="rst-eyebrow mb-4" style={{ color: "var(--notice-text)" }}>New · Financial Intelligence</p>
            <h2 className="font-display" style={{ fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", lineHeight: 1.05 }}>
              Your P&amp;L, read for you.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-relaxed font-light" style={{ color: "var(--text-secondary)" }}>
              Drop in last month&apos;s P&amp;L and get back the numbers that decide whether the month
              worked — prime cost, labor and margin — without retyping a spreadsheet. Then see them
              beside your guest ratings for the same month, so the money and the dining room are on
              one page.
            </p>
            <ol className="mt-8 space-y-5">
              {FINANCE_STEPS.map((s, i) => (
                <li key={s.t} className="flex gap-4">
                  <span className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold"
                    style={{ background: "rgba(240,180,41,.14)", color: "var(--notice-text)" }}>{i + 1}</span>
                  <div>
                    <p className="font-semibold" style={{ color: "var(--text-primary)" }}>{s.t}</p>
                    <p className="mt-1 text-sm font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-7 text-xs font-light leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Your files stay private to your account and the originals are deleted after 90 days.
              The AI never does the sums — every ratio is calculated from figures you confirmed.
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <figure>
              <div className="rounded-2xl p-5 sm:p-6" style={{ background: "#fff", color: "#111", boxShadow: "0 40px 90px -50px rgba(0,0,0,.95)" }}>
                <div className="rounded-xl p-5 mb-4" style={{ background: "#111827" }}>
                  <span className="float-right text-[10px] font-bold tracking-[.14em] px-2 py-0.5 rounded-full" style={{ background: "rgba(240,180,41,.18)", color: "var(--notice-text)", border: "1px solid rgba(240,180,41,.4)" }}>SAMPLE</span>
                  <p className="text-[11px] uppercase tracking-[.12em]" style={{ color: "var(--notice-text)" }}>September · Finances</p>
                  <p className="mt-1 text-xl font-bold" style={{ color: "#fff" }}>{SAMPLE_RESTAURANT}</p>
                </div>
                <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                  <tbody>
                    {FINANCE_SAMPLE.map(([k, v]) => (
                      <tr key={k}>
                        <td className="py-2.5 pr-3" style={{ color: "#666", borderBottom: "1px solid #eee" }}>{k}</td>
                        <td className="py-2.5 text-right font-bold" style={{ borderBottom: "1px solid #eee" }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4 text-xs leading-relaxed" style={{ color: "#888" }}>
                  In the same month, your average rating was 4.6 and three unhappy guests reached a manager in time.
                </p>
              </div>
              <figcaption className="mt-3 text-xs text-center font-light" style={{ color: "var(--text-secondary)" }}>
                Sample month for a sample restaurant — illustrative numbers, not a customer&apos;s results.
              </figcaption>
            </figure>
          </Reveal>
        </div>
      </section>
          ) },
        ].map(({ key, label, body }) => (
          <details key={key} className="rst-card mb-4 group">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-6 font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
              {label}
              <ChevronDown className="w-5 h-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--notice-text)" }} aria-hidden="true" />
            </summary>
            <div className="pt-6">{body}</div>
          </details>
        ))}
      </section>
    </>
  );
}
