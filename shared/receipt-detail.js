/**
 * A scanned receipt, turned into lines a group can assign, with anything that
 * needs a person's eye flagged.
 *
 * ── What gets flagged, and why nothing is fixed silently ────────────────────
 *
 *   uncertain   the model said it could not read the line clearly
 *   no price    a line read as $0.00, which is usually a misread
 *   duplicate   two lines with the same name and price. Often that is two
 *               burgers; sometimes it is one burger read twice. When dropping
 *               one copy makes the receipt add up to its printed total
 *               exactly, it is marked "probably read twice", and still left in
 *               place for the person to remove.
 *
 * A receipt that does not add up says by how much. Discounts and fees are kept
 * off the item lines (the detailed read returns them separately), and are then
 * spread over everybody's items in proportion, the same way tax and tip are, by
 * entering the printed total as the expense amount.
 *
 * Amounts are integer cents throughout, like shared/group-ledger.js.
 */

const cents = (n) => Math.round((Number(n) || 0) * 100);
const key = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * @param {{ items?: Array<{ name: string, price: number, quantity?: number, uncertain?: boolean }>,
 *   tax?: number, tip?: number, fees?: number, discount?: number, total?: number, title?: string }} scan
 * @param {string[]} memberIds who each line is assigned to at first
 */
export function itemsFromScan(scan, memberIds) {
  const raw = Array.isArray(scan?.items) ? scan.items : [];
  const items = raw.map((it, i) => {
    const qty = Number(it.quantity) > 1 ? Math.round(Number(it.quantity)) : 1;
    const unit = cents(it.price);
    const flags = [];
    if (it.uncertain) flags.push('uncertain');
    if (unit <= 0) flags.push('no price');
    return {
      key: `scan-${i}`,
      name: String(it.name || 'Item').trim() || 'Item',
      qty,
      unitCents: unit,
      cents: unit * qty,
      members: [...memberIds],
      flags,
    };
  });

  // Same name and same price, more than once.
  const seen = new Map();
  for (const item of items) {
    const k = `${key(item.name)}|${item.cents}`;
    if (!key(item.name)) continue;
    if (seen.has(k)) {
      item.flags.push('duplicate');
      const first = seen.get(k);
      if (!first.flags.includes('duplicate')) first.flags.push('duplicate');
    } else {
      seen.set(k, item);
    }
  }

  const extras = {
    tax: cents(scan?.tax),
    tip: cents(scan?.tip),
    fees: cents(scan?.fees),
    discount: Math.abs(cents(scan?.discount)),
  };
  const itemsCents = items.reduce((s, i) => s + i.cents, 0);
  const totalCents = cents(scan?.total);
  const calculated = itemsCents + extras.tax + extras.tip + extras.fees - extras.discount;
  const mismatchCents = totalCents ? calculated - totalCents : 0;

  // A mismatch that one duplicate explains exactly: that copy was probably read twice.
  if (mismatchCents > 0) {
    const twice = items.find((i) => i.flags.includes('duplicate') && i.cents === mismatchCents
      && items.indexOf(i) !== items.findIndex((j) => key(j.name) === key(i.name) && j.cents === i.cents));
    if (twice) twice.flags.push('read twice?');
  }

  return {
    title: scan?.title && scan.title !== 'Receipt' ? String(scan.title) : '',
    items,
    extras,
    itemsCents,
    totalCents: totalCents || calculated,
    mismatchCents,
  };
}

/**
 * One line of N into N lines of one, so three iced teas can go to three people
 * and a shared appetizer can be one line split among whoever had it.
 */
export function splitLine(item) {
  const qty = Number(item?.qty) > 1 ? item.qty : 1;
  if (qty === 1) return [item];
  const base = String(item.name).replace(/\s*×\d+$/, '');
  return Array.from({ length: qty }, (_, n) => ({
    ...item,
    key: `${item.key}-${n}`,
    name: `${base} (${n + 1} of ${qty})`,
    qty: 1,
    cents: item.unitCents,
    flags: item.flags.filter((f) => f !== 'duplicate'),
  }));
}

/** Words for a flag, for the screen. */
export function flagText(flag) {
  switch (flag) {
    case 'uncertain': return 'Hard to read. Check the name and price';
    case 'no price': return 'Read as $0.00. Check the price';
    case 'duplicate': return 'Appears twice. Two of them, or read twice?';
    case 'read twice?': return 'Probably read twice: removing it makes the receipt add up';
    default: return flag;
  }
}
