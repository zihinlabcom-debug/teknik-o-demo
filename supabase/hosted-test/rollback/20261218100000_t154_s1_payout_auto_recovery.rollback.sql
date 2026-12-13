-- T154 S1 rollback for 20261218100000_t154_s1_payout_auto_recovery.sql.
-- NEVER automatic. Needs its own explicit approval. Runs as postgres in one transaction.
-- Refuses once any recovery event exists: those rows are payout audit evidence and are never dropped; such a target
-- needs a reviewed forward fix instead. Restores the A6 t154_payout_plan_assignment verbatim (extracted from
-- 20261216100000_t154_a6_payout_automation.sql) with its A6 grants, then drops the S1 recovery objects.
-- After it on a hosted target: `supabase migration repair --status reverted 20261218100000`, then the guard's
-- --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T154_S1_RECOVERY_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)'; end if;
  if to_regclass('public.finance_payout_recovery_events') is null then
    raise exception 'T154_S1_RECOVERY_ROLLBACK_REFUSED: recovery objects are not present on this target'; end if;
  if exists(select 1 from public.finance_payout_recovery_events) then
    raise exception 'T154_S1_RECOVERY_ROLLBACK_REFUSED: recovery events exist; they must be reviewed, never dropped'; end if;
end $$;

drop function public.t154_payout_recover(integer);

-- Plans the live assignment of an item from server rows only (idempotent). A6: a new revision is allowed only after an
-- audited admin release_for_replan of the latest assignment, never for an item iyzico already approved, and never
-- while a mutation of that assignment is unresolved.
create or replace function public.t154_payout_plan_assignment(p_item_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  e jsonb; split jsonb; pv integer; existing uuid; id_out uuid; rev integer; tech bigint;
  latest public.finance_payout_assignments%rowtype;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  select * into it from public.finance_payment_items where id=p_item_id for update;
  if it.id is null then raise exception 'T154 payout item missing'; end if;
  select id into existing from public.finance_payout_assignments where item_id=it.id and state not in ('superseded','failed');
  if existing is not null then return existing; end if;
  select * into latest from public.finance_payout_assignments where item_id=it.id order by assignment_revision desc limit 1;
  if latest.id is not null and (it.provider_transaction_status=2
     or not exists(select 1 from public.finance_payout_admin_actions x where x.assignment_id=latest.id and x.action='release_for_replan')
     or exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=latest.id
               and o.operation<>'item_retrieve' and o.state in ('in_flight','unknown','accepted')))
  then raise exception 'T154 payout item needs manual review before a new assignment'; end if;
  select * into f from public.t100_finalizations where service_request_id=it.service_request_id;
  if f.id is null or f.action<>'distribute' or f.state<>'verified' or f.job_id is null then
    raise exception 'T154 payout finalization not verified'; end if;
  select * into j from public.service_jobs where id=f.job_id;
  if j.id is null or j.status<>'completed' then raise exception 'T154 payout job is not completed'; end if;
  e:=public.t154_submerchant_eligibility(it.environment,j.technician_id);
  if (e->>'eligible')::boolean is not true then raise exception 'T154 payout target is not eligible'; end if;
  pv:=public.finance_active_commission_policy(clock_timestamp());
  split:=public.finance_marketplace_split_for(it.paid_price_minor,pv,it.purpose);
  tech:=(split->>'technicianMinor')::bigint;
  rev:=coalesce(latest.assignment_revision,0)+1;
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,target_submerchant_id,
    policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
  values(it.id,f.id,j.id,j.technician_id,(e->>'submerchantId')::uuid,pv,it.paid_price_minor,tech,
    (split->>'platformMinor')::bigint,public.t154_submerchant_price_for(tech,it.item_price_minor,it.paid_price_minor),
    'planned',rev) returning id into id_out;
  return id_out;
end $$;
revoke all on function public.t154_payout_plan_assignment(uuid) from public,anon,authenticated,service_role;
grant execute on function public.t154_payout_plan_assignment(uuid) to service_role;

drop table public.finance_payout_recovery_events;

do $$ begin
  if to_regclass('public.finance_payout_recovery_events') is not null
     or to_regprocedure('public.t154_payout_recover(integer)') is not null
     or pg_get_functiondef('public.t154_payout_plan_assignment(uuid)'::regprocedure) ~ 'finance_payout_recovery_events'
  then raise exception 'T154_S1_RECOVERY_ROLLBACK: residue'; end if;
end $$;
commit;
