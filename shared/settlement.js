/**
 * Where the money on a split stands, in dollars, for the host.
 *
 * The host screens counted people ("3 of 5 confirmed"), which answers the
 * wrong question. The host is the one who paid the restaurant, so what they
 * need is: how much of the bill is back, how much is said to be on its way,
 * how much nobody has paid yet, and how much nobody has even claimed. That
 * last one is the money that silently becomes the host's.
 *
 * One function for every screen that shows it, so the session host screen and
 * the bill detail screen cannot disagree about the same bill.
 *
 * Amounts are rounded to cents at the end, never in the middle.
 */

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

const lineTotal = (item) => (Number(item?.price) || 0) * (Number(item?.quantity) || 1);

/**
 * @param {{
 *   total_amount?: number, tax?: number, tip?: number, split_mode?: string,
 *   items?: Array<{ price?: number, quantity?: number, claimed_by?: string[] }>,
 *   participants?: Array<{ payment_status?: string, amount_owed?: number, paid_amount?: number | null }>,
 * }} session
 */
export function settlementSummary(session) {
  const total = cents(session?.total_amount);
  const participants = Array.isArray(session?.participants) ? session.participants : [];
  const items = Array.isArray(session?.items) ? session.items : [];

  let collected = 0;
  let waiting = 0;
  let unpaid = 0;
  const counts = { people: participants.length, paid: 0, waiting: 0, unpaid: 0 };

  for (const p of participants) {
    const owes = Number(p?.amount_owed) || 0;
    if (p?.payment_status === 'paid') {
      counts.paid += 1;
      collected += p.paid_amount ?? owes;
    } else if (p?.payment_status === 'pending_verification') {
      counts.waiting += 1;
      waiting += owes;
    } else {
      counts.unpaid += 1;
      unpaid += owes;
    }
  }

  // Only an itemized split can have dishes nobody is paying for. An even or
  // custom split assigns the whole bill to whoever is at the table.
  let unclaimed = 0;
  let unclaimedItems = 0;
  if ((session?.split_mode || 'itemized') === 'itemized' && items.length) {
    const allSub = items.reduce((s, i) => s + lineTotal(i), 0);
    const openSub = items
      .filter((i) => !(Array.isArray(i?.claimed_by) && i.claimed_by.length))
      .reduce((s, i) => { unclaimedItems += 1; return s + lineTotal(i); }, 0);
    // Tax and tip follow the dishes in the same proportion the server uses
    // when it works out each diner's share (joinSession's shareFor).
    const extras = (Number(session?.tax) || 0) + (Number(session?.tip) || 0);
    unclaimed = allSub > 0 ? openSub + extras * (openSub / allSub) : 0;
  }

  const remaining = Math.max(0, cents(total - collected));
  return {
    total,
    collected: cents(collected),
    waiting: cents(waiting),
    unpaid: cents(unpaid),
    unclaimed: cents(unclaimed),
    unclaimedItems,
    remaining,
    counts,
    // Settled means the money is back, not that every row is ticked: a diner
    // confirmed at $26 who later claimed more is "paid" and still short.
    settled: counts.people > 0 && counts.paid === counts.people && remaining <= 0.01,
  };
}

/** The words a host sees for a session status, instead of the raw database value. */
export function sessionStatusLabel(status) {
  switch (status) {
    case 'waiting': return 'Waiting for the table';
    case 'claiming': return 'In progress';
    case 'completed': return 'Settled';
    default: return status ? String(status) : '';
  }
}
