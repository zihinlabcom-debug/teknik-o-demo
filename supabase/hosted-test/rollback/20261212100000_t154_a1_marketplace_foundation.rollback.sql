-- T154 A1 rollback for 20261212100000_t154_a1_marketplace_foundation.sql.
-- NEVER automatic. Needs its own explicit approval. Runs as postgres in one transaction.
-- Deletes no data: it refuses unless every A1 table is still empty (only the commission decision row, version 1)
-- and the runtime is still 'standard'. Once marketplace data exists, A1 is never rolled back; the marketplace is
-- switched off with finance_runtime_config.merchant_model='standard' instead.
-- After it on a hosted target: `supabase migration repair --status reverted 20261212100000`, then the guard's
-- --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T154_A1_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)';
  end if;
  if to_regclass('public.finance_submerchants') is null or to_regclass('public.finance_payout_assignments') is null
     or to_regclass('public.finance_payment_items') is null or to_regclass('public.finance_commission_policies') is null then
    raise exception 'T154_A1_ROLLBACK_REFUSED: A1 objects are not present on this target';
  end if;
  if exists(select 1 from public.finance_submerchants) or exists(select 1 from public.finance_payment_items)
     or exists(select 1 from public.finance_payout_assignments)
     or exists(select 1 from public.finance_commission_policies where version<>1)
     or exists(select 1 from public.finance_runtime_config where merchant_model<>'standard') then
    raise exception 'T154_A1_ROLLBACK_REFUSED: marketplace data or flag present; switch off with merchant_model=standard instead';
  end if;
end $$;
drop table public.finance_payout_assignments;
drop table public.finance_payment_items;
drop table public.finance_submerchants;
drop table public.finance_commission_policies;
drop function public.finance_marketplace_split(bigint,integer);
drop function public.finance_active_commission_policy(timestamptz);
drop function public.t154_guard_payout_assignment();
drop function public.t154_guard_payment_item();
drop function public.t154_guard_submerchant();
alter table public.finance_runtime_config
  drop constraint finance_runtime_marketplace_provider_check,
  drop constraint finance_runtime_config_merchant_model_check,
  drop column merchant_model;
commit;
