-- Rollback of 20261219120000_t154_g1_cancel_additional_cost_conflict (no data written by the forward migration).
begin;
drop trigger if exists t154_g1_cancel_vs_additional_conflict on public.t100_finalizations;
drop trigger if exists t154_g1_additional_vs_cancel_conflict on public.t142_additional_cost_cases;
drop function if exists t100_private.t154_g1_cancel_vs_additional_conflict();
commit;
