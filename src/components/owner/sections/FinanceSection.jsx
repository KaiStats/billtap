import FinanceModule from "@/components/FinanceModule";
import FinanceLocked from "./FinanceLocked";

/** Financial Intelligence, or what it would show and how to get it. */
export default function FinanceSection({ restaurant, ratings, financeOn, financeTrial, startFinanceTrial }) {
  return financeOn ? (
        <FinanceModule view="finances" ratings={ratings} threshold={restaurant?.rating_threshold ?? 3} />
      ) : (
        <FinanceLocked restaurant={restaurant} financeOn={financeOn} financeTrial={financeTrial} startFinanceTrial={startFinanceTrial}>
          <p>Upload your monthly P&amp;L. BillTap reads it, you check the numbers, and your prime cost, labor and margin sit beside what guests said that month.</p>
        </FinanceLocked>
  );
}
