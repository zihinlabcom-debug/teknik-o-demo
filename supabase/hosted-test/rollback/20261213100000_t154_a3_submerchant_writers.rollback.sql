-- T154 A3 rollback for 20261213100000_t154_a3_submerchant_writers.sql.
-- NEVER automatic. Needs its own explicit approval. Runs as postgres in one transaction.
-- Removes only the A3 functions and triggers. It deletes and rewrites no data: finance_submerchants rows written
-- through the A3 writers stay as they are (A1 owns the table). Refuses while the marketplace is switched on.
-- After it on a hosted target: `supabase migration repair --status reverted 20261213100000`, then the guard's
-- --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T154_A3_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)';
  end if;
  if to_regprocedure('public.t154_submerchant_reserve(text,text,uuid,text)') is null then
    raise exception 'T154_A3_ROLLBACK_REFUSED: A3 objects are not present on this target';
  end if;
  if exists(select 1 from public.finance_runtime_config where merchant_model<>'standard') then
    raise exception 'T154_A3_ROLLBACK_REFUSED: switch the marketplace off (merchant_model=standard) first';
  end if;
  if exists(select 1 from public.finance_payout_assignments) then
    raise exception 'T154_A3_ROLLBACK_REFUSED: payout assignments exist; the eligibility guard must stay';
  end if;
end $$;
drop trigger finance_payout_assignments_target_eligible on public.finance_payout_assignments;
drop trigger finance_submerchants_status_guard on public.finance_submerchants;
drop function public.t154_platform_submerchant_ready(text);
drop function public.t154_submerchant_eligibility(text,uuid);
drop function public.t154_submerchant_get(text,text,uuid);
drop function public.t154_submerchant_set_status(uuid,integer,text);
drop function public.t154_submerchant_activate(uuid,integer,text,text);
drop function public.t154_submerchant_record_key(uuid,integer,text);
drop function public.t154_submerchant_release(uuid,integer);
drop function public.t154_submerchant_mark_submitted(uuid,integer,text,text);
drop function public.t154_submerchant_reserve(text,text,uuid,text);
drop function public.t154_submerchant_runtime_check(text);
drop function public.t154_submerchant_json(public.finance_submerchants);
drop function public.t154_guard_payout_target_eligible();
drop function public.t154_guard_submerchant_status();
do $$ begin
  if to_regprocedure('public.t154_submerchant_reserve(text,text,uuid,text)') is not null
     or exists(select 1 from pg_trigger where tgname in ('finance_submerchants_status_guard','finance_payout_assignments_target_eligible'))
  then raise exception 'T154_A3_ROLLBACK: residue remains'; end if;
end $$;
commit;
