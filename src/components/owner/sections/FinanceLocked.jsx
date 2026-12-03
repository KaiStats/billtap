import LockedSection from "./LockedSection";
import { GOLD } from "../ownerStyles";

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
          <div className="mt-6 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
            style={{ background: "rgba(240,180,41,.08)", border: "1px solid rgba(240,180,41,.3)" }}>
            <p className="text-sm">
              <strong>New: Financial Intelligence.</strong>{" "}
              <span style={{ color: "var(--text-secondary)" }}>Upload your P&amp;L and see your costs beside your guest ratings. Free for the rest of your trial.</span>
            </p>
            <button type="button" onClick={startFinanceTrial} disabled={financeTrial === "starting"}
              className="text-sm font-semibold px-4 py-2 rounded-full" style={{ background: GOLD, color: "var(--text-primary)" }}>
              {financeTrial === "starting" ? "Turning on…" : "Try it"}
            </button>
            {financeTrial === "failed" && <p className="w-full text-xs" style={{ color: "var(--error-text)" }}>Couldn&apos;t turn it on. Try again, or call (702) 844-0938.</p>}
          </div>
        )}
        {!financeOn && (restaurant.plan === "active" || restaurant.plan === "past_due") && !restaurant.demo && (
          <p className="mb-4 text-sm" style={{ color: "var(--text-secondary)" }}>
            Want Financial Intelligence too? Email <a href="mailto:hello@billtap.app" className="underline">hello@billtap.app</a> and we&apos;ll move your plan over.
          </p>
        )}
          </LockedSection>
  );
}
