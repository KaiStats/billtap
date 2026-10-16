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
- **Charging for rooms.** Each extra room is the $99/month "BillTap Additional
  Room" price, added to the owner's Stripe subscription by hand for now.

## Adding a room (founder, for now)

There is no self-serve "add a room" yet, on purpose: a room nobody is billed
for would be free service. After adding the $99 line to their subscription,
run in the Supabase SQL editor:

```sql
insert into restaurants (name, slug, owner_id, alert_email, service_style,
  plan, trial_ends_at, current_period_end, stripe_subscription_id, modules,
  parent_restaurant_id)
select '<Restaurant> – <Room>', '<new-unique-slug>', owner_id, alert_email,
  service_style, plan, trial_ends_at, current_period_end,
  stripe_subscription_id, modules, id
from restaurants where slug = '<main-slug>';
```

## Still to build

- One combined monthly report across rooms.
- Self-serve "add a room" that adds the $99 line in Stripe at the same time.
