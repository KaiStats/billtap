import LockedSection from "./LockedSection";

/**
 * Financial Intelligence, for a restaurant whose plan does not have it: what it
 * is (`children`, which differs between Overview and its own section) and the
 * trial offer or the upgrade note. Was two copies.
 */
export default function FinanceLocked({ restaurant, financeOn, financeTrial, startFinanceTrial, children }) {
  return (
          <LockedSection title="Financial Intelligence">
            {children}
        {!financeOn && restaurant.plan === "trial" && !restaurant.demo && (
          <div className="mt-6 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 bg-warning-muted border border-warning/30">
            <p className="text-sm">
              <strong>New: Financial Intelligence.</strong>{" "}
              <span className="text-ink-2">Upload your P&amp;L and see your costs beside your guest ratings. Free for the rest of your trial.</span>
            </p>
            <button type="button" onClick={startFinanceTrial} disabled={financeTrial === "starting"}
              className="text-sm font-semibold h-11 px-4 rounded-xl bg-primary text-ink shadow-surface">
              {financeTrial === "starting" ? "Turning on…" : "Try it"}
            </button>
            {financeTrial === "failed" && <p className="w-full text-xs text-error-ink">Couldn&apos;t turn it on. Try again, or call (702) 844-0938.</p>}
          </div>
        )}
        {!financeOn && (restaurant.plan === "active" || restaurant.plan === "past_due") && !restaurant.demo && (
          <p className="mb-4 text-sm text-ink-2">
            Want Financial Intelligence too? Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll move your plan over.
          </p>
        )}
          </LockedSection>
  );
}
