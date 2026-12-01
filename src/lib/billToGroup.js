/**
 * A restaurant split as group entries: the bill as one expense with each
 * diner's exact share, and a confirmed payment for anyone who already paid at
 * the table. Used by src/components/groups/AddToGroupSheet.jsx; kept free of
 * React so it can be tested on its own.
 */
import { localDate } from "../../shared/group-ledger.js";

const cents = (n) => Math.round((Number(n) || 0) * 100);

/**
 * The day the meal happened, on the diner's own calendar.
 *
 * These entries used to go up with no date, and the Worker filled in its own
 * "today" — UTC. Bills are added at dinner, and after 4pm Pacific UTC is
 * already tomorrow, so last night's dinner landed on the next day; on the last
 * evening of a month it dropped out of "This month" on /spending altogether.
 * The phone knows the local date; the server cannot. So the date is set here:
 * the day the split was created (a bill added to the group the next morning
 * still belongs to the night it was eaten), or today if the split has no
 * timestamp.
 */
function mealDate(session, now) {
  const created = session?.created_date ? new Date(session.created_date) : null;
  return localDate(created && !Number.isNaN(created.getTime()) ? created : now);
}
export const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/**
 * The expense and payments to add, for a group whose members are `members`.
 * Pure, so it can be tested without a browser.
 *
 * @param {{ id?: string, title?: string, created_date?: string, total_amount?: number, participants?: Array<{ name: string, amount_owed?: number, paid_amount?: number|null, payment_status?: string }> }} session
 * @param {Array<{ id: string, name: string }>} members after any missing diners were added
 * @param {string} payerId the host's member id
 * @param {Date} [now] the clock, for tests
 */
export function billToEntries(session, members, payerId, now = new Date()) {
  const occurred_on = mealDate(session, now);
  const total = cents(session.total_amount);
  const amounts = {};
  const payments = [];
  for (const p of session.participants || []) {
    const m = members.find((x) => sameName(x.name, p.name));
    if (!m) continue;
    const owe = cents(p.amount_owed);
    if (owe > 0) amounts[m.id] = (amounts[m.id] || 0) + owe;
    if (p.payment_status === "paid" && m.id !== payerId) {
      const paid = cents(p.paid_amount ?? p.amount_owed);
      if (paid > 0) payments.push({ type: "payment", from: m.id, to: payerId, amount_cents: paid, method: "other", description: `Paid at the table`, occurred_on });
    }
  }
  const claimed = Object.values(amounts).reduce((a, b) => a + b, 0);
  // Unclaimed dishes stay with whoever paid the restaurant.
  if (total > claimed) amounts[payerId] = (amounts[payerId] || 0) + (total - claimed);
  return {
    expense: {
      type: "expense",
      description: (session.title || "Restaurant bill").slice(0, 120),
      amount_cents: Math.max(total, claimed),
      paid_by: payerId,
      category: "dining",
      occurred_on,
      split: { mode: "exact", amounts },
      // Links the expense to the split, so Spending counts the meal once.
      ...(session.id ? { split_id: session.id } : {}),
    },
    payments,
  };
}

