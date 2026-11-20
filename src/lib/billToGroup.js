/**
 * A restaurant split as group entries: the bill as one expense with each
 * diner's exact share, and a confirmed payment for anyone who already paid at
 * the table. Used by src/components/groups/AddToGroupSheet.jsx; kept free of
 * React so it can be tested on its own.
 */
const cents = (n) => Math.round((Number(n) || 0) * 100);
export const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/**
 * The expense and payments to add, for a group whose members are `members`.
 * Pure, so it can be tested without a browser.
 *
 * @param {{ id?: string, title?: string, total_amount?: number, participants?: Array<{ name: string, amount_owed?: number, paid_amount?: number|null, payment_status?: string }> }} session
 * @param {Array<{ id: string, name: string }>} members after any missing diners were added
 * @param {string} payerId the host's member id
 */
export function billToEntries(session, members, payerId) {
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
      if (paid > 0) payments.push({ type: "payment", from: m.id, to: payerId, amount_cents: paid, method: "other", description: `Paid at the table` });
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
      split: { mode: "exact", amounts },
      // Links the expense to the split, so Spending counts the meal once.
      ...(session.id ? { split_id: session.id } : {}),
    },
    payments,
  };
}

