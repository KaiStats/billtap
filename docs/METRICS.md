# Conversion and retention metrics

Plan step 4.3. Five read-only views in the private `metrics` schema
(migration `0033_metrics_views.sql`, applied to production 2026-11-17). Run
them in the Supabase dashboard → SQL editor. They return counts and rates only:
no names, emails or per-person amounts.

They are not reachable from the app. PostgREST serves only the `public`
schema, and usage on `metrics` is revoked from `anon` and `authenticated`
(checked after applying: both return `false`).

```sql
select * from metrics.split_funnel        order by week desc;          -- diners
select * from metrics.host_retention      order by cohort_week desc;   -- repeat hosts
select * from metrics.restaurant_funnel   order by signup_month desc;  -- restaurants
select * from metrics.pro_funnel          order by month desc;         -- diner Pro
select * from metrics.restaurant_activity;                             -- who is using it
```

## What each one answers

| View | Question | Key columns |
|------|----------|-------------|
| `split_funnel` | Of the splits started each week, how many did anyone join, and how many were settled? | `scans`, `splits_created`, `itemized`, `join_rate`, `settle_rate`, `itemized_settle_rate`, `even_settle_rate`, `scan_to_split_rate` |
| `host_retention` | Did a signed-in host start another split within 30 days of their first? | `new_hosts`, `returned_30d`, `return_rate` |
| `restaurant_funnel` | Of restaurants signing up each month, how many started a subscription and are still on one? | `signed_up`, `subscription_started`, `active_or_trialing_now`, `past_due_now` |
| `pro_funnel` | Of diner accounts each month, how many are on Pro? | `accounts`, `pro_now`, `pro_subscription_started` |
| `restaurant_activity` | How many restaurants had a rating or a split in the last 30 days? | `restaurants`, `rated_last_30d`, `split_last_30d` |

## Read these with the caveats

- **Scans** come from the daily budget counter, which exists only from
  migration 0032 (16 November 2026). Earlier weeks show no scan count.
- **Photo or not cannot be measured after 30 days.** The retention job clears
  `image_url` and line items on old splits, so the funnel splits by
  `split_mode` instead, which survives: *itemized* (diners claim their own
  lines, from a scan or typed) versus *even* (one total divided by heads).
- **"Active" restaurants include trials.** A trialing restaurant is stored as
  `plan = 'active'` (audit SEC-026). Paid versus trialing is Stripe's answer;
  check the Stripe dashboard before quoting revenue.
- **Host retention only sees signed-in hosts.** Guest hosts from a table tent
  have no account to follow.
- Small numbers: at today's volume a single split moves a rate a long way.

## First reading (17 November 2026)

| | Splits | Joined | Settled |
|---|---|---|---|
| Itemized, all time | 17 | 15 | 10 (59%) |
| Even, all time | 121 | 42 | 8 (7%) |
| Since 14 September (all even) | 50 | **0** | 0 |

Two things worth acting on:

1. **Itemized splits settle about eight times as often as even ones.** The
   receipt-scan path is the product working; the typed-total path mostly is
   not. Steer hosts toward scanning.
2. **No split since 14 September has been joined by anyone.** In August, 69–89%
   were. Either these 50 are test splits nobody meant to share, or diners could
   not get in during that period (a fixed regression on even splits, described in
   `scripts/ui.browser.mjs` "an even split still asks", is one candidate). The
   data cannot tell which. Check the real-phone run in plan step 3.1 first, and
   watch `join_rate` over the next few weeks now that Week 3 is live.
