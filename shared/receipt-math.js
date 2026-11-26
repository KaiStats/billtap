/**
 * Does the arithmetic on a scanned receipt add up?
 *
 * Shared, because it runs in both places and the two must not drift. The
 * browser runs it during a scan; the /api/fn/validateReceiptParse endpoint runs
 * the same code for any caller that wants the check server-side.
 *
 * It used to run ONLY on the server, and the scan awaited it before showing the
 * diner anything. That is a network round trip — on a restaurant's wifi, several
 * hundred milliseconds — spent asking a server to add up a column of numbers
 * that the phone was already holding. It touches no database and needs no
 * credentials: the entire body is a reduce and a comparison. Every one of those
 * milliseconds was in front of a person waiting to see their receipt.
 */

/** Cents, not floats. 0.1 + 0.2 must not surface as 0.30000000000000004. */
const round = (n) => Math.round(n * 100) / 100;

export function validateReceiptParse({ items, tax, tip, total, fees = 0, discount = 0 }) {
  if (!Array.isArray(items)) return { error: 'Invalid items array' };

  const itemSum = items.reduce(
    (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
    0,
  );
  // fees and discount exist only on the detailed read Groups asks for; a
  // restaurant scan never has them, so for it this is the sum it always was.
  const calculated = itemSum + (Number(tax) || 0) + (Number(tip) || 0) + (Number(fees) || 0) - (Number(discount) || 0);
  const difference = Math.abs(calculated - (Number(total) || 0));

  const warnings = [];
  if (Number(total) && difference > 0.05) {
    warnings.push(
      `Items add up to $${calculated.toFixed(2)} but the total reads $${Number(total).toFixed(2)}.`,
    );
  }
  for (const item of items) {
    if (!item.name || !String(item.name).trim()) warnings.push('An item has no name.');
    if (!Number.isFinite(Number(item.price)) || Number(item.price) < 0) {
      warnings.push(`"${String(item.name || 'An item')}" has an unreadable price.`);
    }
  }

  return {
    valid: warnings.length === 0,
    warnings: warnings.slice(0, 5),
    item_sum: round(itemSum),
    calculated_total: round(calculated),
  };
}

/**
 * How much to trust this parse, in the terms the review screen uses.
 *
 * 'low' opens the editor by itself, so it is reserved for a receipt whose
 * numbers genuinely do not reconcile — being wrong in this direction asks
 * someone to check nineteen fields that were already right.
 */
export function parseConfidence(result) {
  if (!result || result.error) return null;

  const sumMismatch = result.warnings.some((w) => w.startsWith('Items add up to'));
  const unreadable = result.warnings.some((w) => w.includes('unreadable price'));

  if (sumMismatch || unreadable) {
    return {
      confidence: 'low',
      issues: {
        sumMismatch,
        calculatedTotal: result.calculated_total?.toFixed(2),
        expectedTotal: null,
      },
      warnings: result.warnings,
    };
  }
  if (result.warnings.length) {
    return { confidence: 'medium', issues: {}, warnings: result.warnings };
  }
  return { confidence: 'high', issues: {}, warnings: [] };
}

/**
 * Does the bill as it now stands still add up to what the receipt printed?
 *
 * parseConfidence answers once, at scan time. This answers live, as the host
 * edits prices, so the warning cannot go stale: fix the misread line and it
 * says so; break a good line and it says that too.
 *
 * The tip is the one printed on the receipt, not whatever the host has chosen
 * since. A tip added at the table is a deliberate change to the total, not a
 * misread, and must not trip the check.
 *
 * @param {{ items: Array<{price?: any, quantity?: any}>, tax?: any, scannedTip?: any, printedTotal?: any }} input
 * @returns {{ status: 'match' | 'mismatch' | 'no_total', calculated: number, printed: number, difference: number }}
 */
export function reconcileReceipt({ items, tax, scannedTip, printedTotal }) {
  const printed = round(Number(printedTotal) || 0);
  const itemSum = (Array.isArray(items) ? items : []).reduce(
    (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
    0,
  );
  const calculated = round(itemSum + (Number(tax) || 0) + (Number(scannedTip) || 0));
  if (!printed) return { status: 'no_total', calculated, printed: 0, difference: 0 };
  const difference = round(calculated - printed);
  return {
    status: Math.abs(difference) > 0.05 ? 'mismatch' : 'match',
    calculated,
    printed,
    difference,
  };
}

/**
 * Which line most likely makes the bill disagree with the receipt, if one
 * line explains it exactly.
 *
 * Only two misreads are named, because only these can be read off the gap
 * alone:
 *  - a line read twice, or one that is not on the receipt: the lines add up
 *    to MORE than the receipt by exactly that line's amount;
 *  - a quantity misread upwards ("2×" for one): MORE by exactly one unit.
 * When the lines add up to LESS, something is missing, and a missing line
 * cannot be pointed at.
 *
 * Returns the index only when exactly one line fits. Two lines of the same
 * price both fit, and guessing between them would send the host to fix the
 * wrong one, so then it says nothing and the plain warning stands.
 *
 * @param {Array<{price?: any, quantity?: any}>} items
 * @param {number} difference  calculated − printed, from reconcileReceipt
 * @returns {{ index: number, reason: 'extra' | 'quantity' } | null}
 */
export function suspectLine(items, difference) {
  const gap = round(Number(difference) || 0);
  if (!(gap > 0.05) || !Array.isArray(items)) return null;
  const fits = [];
  items.forEach((item, index) => {
    const price = Number(item?.price) || 0;
    const qty = Number(item?.quantity) || 1;
    if (price <= 0) return;
    if (Math.abs(round(price * qty) - gap) <= 0.01) fits.push({ index, reason: 'extra' });
    else if (qty > 1 && Math.abs(round(price) - gap) <= 0.01) fits.push({ index, reason: 'quantity' });
  });
  return fits.length === 1 ? fits[0] : null;
}
