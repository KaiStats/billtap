import { CreditCard, Loader2 } from "lucide-react";
import { TIERS } from "../../../../shared/finance.js";

/**
 * The plan, what it costs, and the way to change it. Shown on Settings, and on
 * the Overview while a checkout result is news (Stripe returns the owner
 * there). One component now; these were two identical copies.
 */
export default function BillingCard({ restaurant, plan, billing, startCheckout, openPortal }) {
  const { tone: billingTone, heading: billingHeading, detail: billingDetail } = plan;
  return (
        // BillTap 2.0 (Figma "23 · Settings"): a white card like the others,
        // "Plan and billing" as its label, the plan in the display face. The
        // plan's tone (good / needs action) stays on the card icon.
        <section className="mt-8">
          <div className="p-5 sm:p-6 rounded-2xl flex flex-wrap gap-5 items-center justify-between bg-card-fill border border-card-edge shadow-surface">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-2">Plan and billing</p>
              <h2 className="mt-1 font-display text-xl font-bold flex items-center gap-2 text-ink">
                <CreditCard className="w-5 h-5 shrink-0" style={{ color: billingTone }} aria-hidden="true" />
                {billingHeading}
              </h2>
              <p className="mt-1.5 text-sm text-ink-2">
                {billingDetail}
              </p>
              {billing === "cancelled" && (
                <p className="mt-2 text-sm text-ink-2">
                  Checkout cancelled — nothing was charged.
                </p>
              )}
              {billing === "failed" && (
                <p className="mt-2 text-sm text-error-ink" role="alert">
                  We couldn't confirm that payment. Nothing was charged twice — call (702) 844-0938.
                </p>
              )}
              {/* Its own message: a signed-out session and a Stripe outage send
                  somebody to look in completely different places. */}
              {billing === "not_yours" && (
                <p className="mt-2 text-sm text-error-ink" role="alert">
                  You're signed in to a different account than this restaurant belongs to.
                  Sign in as its owner and try again — nothing was charged.
                </p>
              )}
              {billing === "portal_failed" && (
                <p className="mt-2 text-sm text-error-ink" role="alert">
                  Couldn't open billing just now. Email hello@billtap.app or call (702) 844-0938 and we'll handle it the same day.
                </p>
              )}
            </div>

            {(restaurant.plan === "active" || restaurant.plan === "past_due") && (
              <button onClick={openPortal} disabled={billing === "portal"}
                className="h-11 px-5 rounded-xl font-semibold flex items-center gap-2 disabled:opacity-60 bg-card-fill border border-card-edge text-ink hover:bg-secondary">
                {billing === "portal" && <Loader2 className="w-4 h-4 animate-spin" />}
                Manage billing or cancel
              </button>
            )}

            {restaurant.plan !== "active" && restaurant.plan !== "past_due" && (
              <div className="flex flex-col gap-2">
                {/* One button per plan. Guest Recovery stays first and gold: it is
                    the plan every existing page and email has sold. */}
                {TIERS.map((t, i) => (
                  <button key={t.id} onClick={() => startCheckout(t.id)} disabled={billing === "starting" || billing === "verifying"}
                    className={`min-h-12 px-5 py-2.5 rounded-xl font-semibold flex items-center justify-between gap-4 disabled:opacity-60 text-ink ${i === 0 ? "bg-primary shadow-surface" : "bg-card-fill border border-card-edge hover:bg-secondary"}`}>
                    <span>{billing === "verifying" ? "Confirming" : t.label}</span>
                    <span className="flex items-center gap-2">
                      {(billing === "starting" || billing === "verifying") && <Loader2 className="w-4 h-4 animate-spin" />}
                      ${t.price}/mo
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
  );
}
