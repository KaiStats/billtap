import { CreditCard, Loader2 } from "lucide-react";
import { TIERS } from "../../../../shared/finance.js";
import { GOLD } from "../ownerStyles";

/**
 * The plan, what it costs, and the way to change it. Shown on Settings, and on
 * the Overview while a checkout result is news (Stripe returns the owner
 * there). One component now; these were two identical copies.
 */
export default function BillingCard({ restaurant, plan, billing, startCheckout, openPortal }) {
  const { tone: billingTone, heading: billingHeading, detail: billingDetail } = plan;
  return (
        <section className="mt-12">
          <div className="p-6 rounded-2xl flex flex-wrap gap-5 items-center justify-between"
            style={{ background: `${billingTone}12`, border: `1px solid ${billingTone}47` }}>
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <CreditCard className="w-4 h-4" style={{ color: billingTone }} />
                {billingHeading}
              </h2>
              <p className="mt-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                {billingDetail}
              </p>
              {billing === "cancelled" && (
                <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                  Checkout cancelled — nothing was charged.
                </p>
              )}
              {billing === "failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  We couldn't confirm that payment. Nothing was charged twice — call (702) 844-0938.
                </p>
              )}
              {/* Its own message: a signed-out session and a Stripe outage send
                  somebody to look in completely different places. */}
              {billing === "not_yours" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  You're signed in to a different account than this restaurant belongs to.
                  Sign in as its owner and try again — nothing was charged.
                </p>
              )}
              {billing === "portal_failed" && (
                <p className="mt-2 text-sm" role="alert" style={{ color: "var(--error-text)" }}>
                  Couldn't open billing just now. Email hello@billtap.app or call (702) 844-0938 and we'll handle it the same day.
                </p>
              )}
            </div>

            {(restaurant.plan === "active" || restaurant.plan === "past_due") && (
              <button onClick={openPortal} disabled={billing === "portal"}
                className="px-6 py-3 rounded-2xl font-bold flex items-center gap-2 disabled:opacity-60"
                style={{ border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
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
                    className="px-6 py-3 rounded-2xl font-black flex items-center justify-between gap-4 disabled:opacity-60"
                    style={i === 0 ? { background: GOLD, color: "var(--text-primary)" } : { border: "1px solid hsl(var(--input))", color: "var(--text-primary)" }}>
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
