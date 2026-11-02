-- Financial Intelligence: vendor invoices and price-creep alerts.
--
-- An owner uploads a supplier invoice. Claude reads its lines into a draft;
-- the owner checks them, says which product each line is, and confirms. Only
-- confirmed lines are stored here, and only confirmed lines are compared.
--
--   vendor_items    one product the restaurant buys from one vendor, in one
--                   unit ("Chicken breast, 40 lb case"). `aliases` holds every
--                   invoice description the owner has matched to it, so the
--                   next invoice from that vendor is matched for them.
--   invoice_lines   one confirmed line of one invoice. The price comparison in
--                   shared/invoices.js reads nothing else.
--
-- Same conventions as 0028: money is numeric, dates are dates, every other
-- timestamp is epoch ms, RLS on with no policies (the Worker is the only
-- reader), and safe to paste twice.

alter table financial_uploads drop constraint if exists financial_uploads_kind_check;
alter table financial_uploads add constraint financial_uploads_kind_check
  check (kind in ('pnl', 'payroll', 'bank', 'sales', 'invoice', 'other'));

-- The owner's own alert threshold, as a fraction: 0.05 alerts on a 5% rise.
alter table restaurants add column if not exists price_alert_pct numeric(5,4)
  check (price_alert_pct is null or (price_alert_pct > 0 and price_alert_pct <= 1));

create table if not exists vendor_items (
  id             text primary key default billtap_id(),
  restaurant_id  text not null references restaurants(id) on delete cascade,
  vendor         text not null,
  -- Lowercased, punctuation stripped: "SYSCO Corp." and "Sysco Corp" are one vendor.
  vendor_key     text not null,
  name           text not null,
  unit           text,
  aliases        text[] not null default '{}',
  created_at     bigint not null,
  created_date   timestamptz not null default now()
);
create index if not exists vendor_items_restaurant on vendor_items (restaurant_id, vendor_key);

create table if not exists invoice_lines (
  id              text primary key default billtap_id(),
  restaurant_id   text not null references restaurants(id) on delete cascade,
  upload_id       text references financial_uploads(id) on delete set null,
  -- Null for a line the owner chose not to track (delivery fee, tax).
  item_id         text references vendor_items(id) on delete set null,
  vendor          text not null,
  invoice_date    date not null,
  invoice_number  text,
  description     text not null,
  quantity        numeric(14,3) check (quantity is null or quantity > 0),
  unit            text,
  unit_price      numeric(14,4) check (unit_price is null or unit_price >= 0),
  extended        numeric(14,2) check (extended is null or extended >= 0),
  created_at      bigint not null,
  created_date    timestamptz not null default now()
);
create index if not exists invoice_lines_restaurant on invoice_lines (restaurant_id, invoice_date desc);
create index if not exists invoice_lines_item on invoice_lines (item_id);
create index if not exists invoice_lines_upload on invoice_lines (upload_id);

alter table vendor_items  enable row level security;
alter table invoice_lines enable row level security;
