/**
 * How it works, then the three plans.
 *
 * BillTap 2.0 (Figma "28 · /restaurants"): straight after the hero, so an
 * owner sees the loop and the price before the detail. The plans are PLANS in
 * ./content (shared/finance.js TIERS); they used to sit inside the sign-up
 * column. Copy guards in src/csp.test.mjs read every file in this folder.
 */
import { PLANS } from "./content";
import { Pill } from "@/components/ui/pill";

const STEPS = [
  ["Scan", "Guests scan the tent on the table or at the counter. No app: the check opens on their phone."],
  // Counter service has no split: the rating screen opens on its own.
  ["Split", "At a table, everyone pays their share the moment they're ready, with no waiting on the folder. At a counter there is nothing to split."],
  ["Rate", "One tap: how was it? Every guest gets the same one-tap route to your Google listing."],
  ["Recover", "A low rating emails your manager, who walks over while the guest is still there."],
];

export default function PlanSection() {
  return (
    <>
      <section id="how-it-works" aria-labelledby="how-it-works-title" className="bg-card-fill border-b border-card-edge scroll-mt-16">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16">
          <h2 id="how-it-works-title" className="font-display font-bold tracking-[-0.03em] text-ink text-[clamp(2.1rem,4.8vw,3.4rem)] leading-[1.05]">How it works</h2>
          <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-card-edge">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="lg:px-6 first:lg:pl-0 last:lg:pr-0">
                <h3 className="font-display font-bold text-xl text-ink"><span className="mono text-notice-ink mr-2">{i + 1}</span>{title}</h3>
                <p className="mt-2 max-w-[34ch] text-base leading-relaxed text-ink-2">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="pricing" aria-labelledby="pricing-title" className="border-b border-card-edge scroll-mt-16">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16">
          <h2 id="pricing-title" className="font-display font-bold tracking-[-0.03em] text-ink text-[clamp(2.1rem,4.8vw,3.4rem)] leading-[1.05]">Pricing</h2>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.id} data-plan={p.id}
                className={`rounded-2xl p-6 bg-card-fill shadow-surface flex flex-col ${p.best ? "border-2 border-ink" : "border border-card-edge"}`}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display font-bold text-xl text-ink">{p.name}</h3>
                  {p.best && (
                    <Pill className="shrink-0">Best value</Pill>
                  )}
                </div>
                <p className="mt-2 flex-1 text-base leading-relaxed text-ink-2">{p.desc}</p>
                <p className="mt-6 flex items-baseline gap-1.5">
                  <span className="font-display font-extrabold text-4xl tabular-nums tracking-[-0.03em] text-ink">${p.price}</span>
                  <span className="text-sm text-ink-2">/month</span>
                </p>
              </div>
            ))}
          </div>
          <p className="mt-5 text-base text-ink-2">
            30-day free trial, no contract, cancel anytime. Each extra location <span className="mono text-ink">$99/month</span>. Already on a trial? Switch Financial Intelligence on from your dashboard.
          </p>
        </div>
      </section>
    </>
  );
}
