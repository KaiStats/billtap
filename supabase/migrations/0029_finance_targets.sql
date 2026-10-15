-- Financial Intelligence: the owner's own targets.
--
-- One small object per restaurant, set from the Finances tab, e.g.
--   {"prime_cost_pct": 0.60, "labor_pct": 0.30, "cogs_pct": 0.30, "net_margin": 0.08}
-- Fractions, not percents. Every key is optional; a missing key means no
-- target for that number. The values are the owner's, never a benchmark of
-- ours: shared/finance.js validateTargets is the only writer.
--
-- Idempotent, like every migration here: safe to paste twice.

alter table public.restaurants add column if not exists finance_targets jsonb;
