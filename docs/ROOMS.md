# Multi-room restaurants

One owner, several rooms. Each room is an ordinary `restaurants` row with its
own slug, QR codes, ratings and alerts; `parent_restaurant_id` (migration 0030)
points it at the owner's main restaurant.

## How it works

- **Switching rooms.** The dashboard shows a Room picker when the owner has
  more than one (`listMyRooms`). The choice is kept in the browser and sent as
  the `X-BillTap-Room` header. `findOrAdoptRestaurant` only picks among rows the
  signed-in owner already owns, so the header can never reach another owner's
  restaurant; an unknown id falls back to the main restaurant.
- **Billing.** Stripe checkout, the webhook and the nightly reconcile only
  write the main restaurant. `worker/lib/rooms.js` copies plan, period end,
  subscription id and modules down to its rooms, so every per-row check keeps
  working.
- **Adding a room (self-serve).** Dashboard → "Rooms and locations" → Add
  room (`addRoom`). On a paid plan the "BillTap Additional Room" line
  ($99/month, `STRIPE_ROOM_PRICE_ID`, falling back to the live price
  `price_1UPrUKRiJY0jzqFsu53LL4Gp` with a live key) is set to the new room
  count, prorated, *before* the row is created; if Stripe refuses, no room is
  created. After the create, the line is set again to the rooms that actually
  exist, which settles concurrent adds and undoes the charge if the create
  failed. On the trial nothing is charged, and create-checkout adds one room
  line per room when the owner subscribes. Up to 10 rooms online.
- **Combined view.** The same panel shows every room's last 30 days and a
  total (`getRoomsSummary`). The monthly email to the main restaurant has an
  "All rooms" table (`combineRooms`); each room still gets its own full
  report as well.

## Not built yet

- Removing a room online (email hello@billtap.app; lower the room line in
  Stripe by hand).
