/**
 * Multi-room billing: a room's plan follows its main restaurant.
 *
 * Billing (Stripe checkout, the webhook, the nightly reconcile) only ever
 * writes the main row. Each room is its own restaurants row so that every
 * per-row check (entitlement, alerts, the guest page) keeps working without
 * knowing rooms exist; this copies the billing fields down after each write.
 *
 * Never throws: a failure here must not undo or block the main restaurant's
 * own billing update. It is logged instead, and the next billing event or the
 * nightly reconcile tries again.
 */
const BILLING_FIELDS = ['plan', 'current_period_end', 'stripe_subscription_id', 'modules', 'trial_ends_at'];

export async function syncRoomBilling(svc, parentId, patch) {
  if (!parentId || !patch) return 0;
  const fields = Object.fromEntries(BILLING_FIELDS.filter((f) => f in patch).map((f) => [f, patch[f]]));
  if (!Object.keys(fields).length) return 0;
  try {
    // Re-checked here as well as in the query: a billing write must only ever
    // reach this restaurant's own rooms, never the restaurant itself or another.
    const rooms = (await svc.entity('Restaurant').filter({ parent_restaurant_id: parentId }, { select: 'id,parent_restaurant_id' }))
      .filter((row) => row.parent_restaurant_id === parentId && row.id !== parentId);
    for (const room of rooms) await svc.entity('Restaurant').update(room.id, fields);
    return rooms.length;
  } catch (error) {
    console.error('rooms: could not copy billing to rooms of', parentId, error?.message);
    return 0;
  }
}
