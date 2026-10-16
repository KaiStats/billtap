-- Multi-room operators: extra rooms hang off one main restaurant.
--
-- A room is an ordinary restaurants row (its own slug, QR, ratings, alerts)
-- with parent_restaurant_id pointing at the owner's main restaurant. Billing
-- lives on the main row; worker/lib/rooms.js copies plan, period end,
-- subscription id and modules down to its rooms whenever the main row's
-- billing changes, so every existing entitlement check keeps working per row.
--
-- Rooms are added by the founder for now (billed as the $99 Additional Room
-- price), so there is no self-serve path that could create an unpaid room.
--
-- Idempotent, like every migration here: safe to paste twice.

alter table public.restaurants
  add column if not exists parent_restaurant_id uuid
    references public.restaurants(id) on delete set null;

create index if not exists restaurants_parent_restaurant_id_idx
  on public.restaurants (parent_restaurant_id)
  where parent_restaurant_id is not null;
