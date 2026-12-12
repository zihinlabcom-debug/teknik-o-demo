-- T154 A5 rollback for 20261214100000_t154_a5_marketplace_payout.sql.
-- NEVER automatic. Needs its own explicit approval. Runs as postgres in one transaction.
-- Refuses while the marketplace is on or while any A5 data exists (the A5 ledger, model history, items or payout
-- assignments): it never deletes or rewrites finance data. Restores the A1 guard functions verbatim and the A1
-- "initial share = 0" item check, then drops every A5 object.
-- After it on a hosted target: `supabase migration repair --status reverted 20261214100000`, then the guard's
-- --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T154_A5_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)';
  end if;
  if to_regclass('public.finance_marketplace_operations') is null then
    raise exception 'T154_A5_ROLLBACK_REFUSED: A5 objects are not present on this target'; end if;
  if exists(select 1 from public.finance_runtime_config where merchant_model<>'standard') then
    raise exception 'T154_A5_ROLLBACK_REFUSED: switch the marketplace off (merchant_model=standard) first'; end if;
  if exists(select 1 from public.finance_marketplace_operations) or exists(select 1 from public.finance_merchant_model_history)
     or exists(select 1 from public.finance_payment_items) or exists(select 1 from public.finance_payout_assignments) then
    raise exception 'T154_A5_ROLLBACK_REFUSED: A5 data exists; it must be reviewed, never dropped'; end if;
end $$;

drop function public.t154_payout_release(uuid,uuid,integer,text);
drop function public.t154_payout_finalize_mutation(text,uuid,text,text);
drop function public.t154_payout_claim_mutation(uuid,uuid,text,text,integer,text,bigint,bigint);
drop function public.t154_payout_claim_next(integer);
drop function public.t154_payout_plan_assignment(uuid);
drop function public.t154_payout_register_item(uuid,text);
drop function public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text);
drop function public.t154_payout_claim_retrieve(uuid,uuid,uuid,text);
drop function public.t154_payout_candidates(integer);
drop function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer);
drop function public.t154_payout_block(uuid,text);
drop function public.t154_payout_open_issue(uuid,text,jsonb);
drop function public.t154_payout_runtime_ready();
drop trigger finance_marketplace_operations_guard on public.finance_marketplace_operations;
drop table public.finance_marketplace_operations;
drop function public.t154_guard_marketplace_operation();
drop trigger finance_runtime_config_merchant_model_lock on public.finance_runtime_config;
drop function public.t154_guard_merchant_model_change();
drop function public.t154_finance_work_in_progress();
drop function public.t154_merchant_model_at(timestamptz);
drop table public.finance_merchant_model_history;

-- A1 guard functions, verbatim from 20261212100000_t154_a1_marketplace_foundation.sql
create or replace function public.t154_guard_payout_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype;
  j public.service_jobs%rowtype; s public.finance_submerchants%rowtype; split jsonb;
begin
  if tg_op='DELETE' then raise exception 'T154 payout assignments are never deleted'; end if;
  if tg_op='INSERT' then
    select * into it from public.finance_payment_items where id=new.item_id;
    select * into f  from public.t100_finalizations where id=new.finalization_id;
    select * into j  from public.service_jobs where id=new.job_id;
    select * into s  from public.finance_submerchants where id=new.target_submerchant_id;
    -- the target is the finalized job's technician; never the platform, never another environment
    if it.id is null or f.id is null or j.id is null or s.id is null
       or f.service_request_id<>it.service_request_id or f.job_id is distinct from new.job_id
       or j.service_request_id<>it.service_request_id or j.technician_id is distinct from new.technician_id
       or s.role<>'technician' or s.user_id<>new.technician_id or s.environment<>it.environment
    then raise exception 'T154 payout assignment scope mismatch'; end if;
    -- amounts: only after capture, equal to the captured amount, split by the central policy
    split:=public.finance_marketplace_split(new.paid_minor,new.policy_version);
    if it.paid_price_minor<=0 or new.paid_minor<>it.paid_price_minor
       or new.technician_minor<>(split->>'technicianMinor')::bigint
       or new.platform_minor<>(split->>'platformMinor')::bigint
    then raise exception 'T154 payout assignment amount mismatch'; end if;
    if new.state<>'planned' then raise exception 'T154 payout assignment must start planned'; end if;
    new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.item_id<>old.item_id or new.finalization_id<>old.finalization_id
     or new.job_id<>old.job_id or new.technician_id<>old.technician_id
     or new.target_submerchant_id<>old.target_submerchant_id or new.policy_version<>old.policy_version
     or new.paid_minor<>old.paid_minor or new.technician_minor<>old.technician_minor
     or new.platform_minor<>old.platform_minor or new.submerchant_price_minor<>old.submerchant_price_minor
     or new.assignment_revision<>old.assignment_revision
  then raise exception 'T154 payout assignment target and amounts are immutable; supersede instead'; end if;
  if old.state='approved' then raise exception 'T154 approved payout assignment is final'; end if;
  -- forward-only state machine
  if not (old.state=new.state
     or (old.state,new.state) in (('planned','updating'),('updating','updated'),('updating','failed'),
        ('updated','updating'),('updated','verified'),('updated','blocked'),('verified','approving'),
        ('approving','approved'),('approving','blocked'),('approving','failed'),
        ('planned','superseded'),('updating','superseded'),('updated','superseded'),
        ('verified','superseded'),('blocked','superseded')))
  then raise exception 'T154 payout assignment transition % -> % refused',old.state,new.state; end if;
  new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;

create or replace function public.t154_guard_payment_item() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype;
begin
  if tg_op='DELETE' then raise exception 'T154 payment items are never deleted'; end if;
  if tg_op='INSERT' then
    select * into i from public.finance_payment_intents where id=new.intent_id;
    select * into s from public.finance_submerchants where id=new.initial_submerchant_id;
    if i.id is null or i.provider<>'iyzico' or i.environment<>new.environment
       or s.id is null or s.role<>'platform' or s.environment<>new.environment
    then raise exception 'T154 payment item scope mismatch'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.intent_id<>old.intent_id or new.service_request_id<>old.service_request_id
     or new.environment<>old.environment or new.payment_id<>old.payment_id
     or new.payment_transaction_id<>old.payment_transaction_id
     or new.item_price_minor<>old.item_price_minor
     or new.initial_submerchant_id<>old.initial_submerchant_id
     or new.initial_submerchant_price_minor<>old.initial_submerchant_price_minor
  then raise exception 'T154 payment item identity is immutable'; end if;
  -- the captured amount is set once (0 -> captured) and never moves
  if old.paid_price_minor<>0 and new.paid_price_minor<>old.paid_price_minor then
    raise exception 'T154 payment item paid amount is final'; end if;
  -- approval is terminal (iyzico 5223: an approved item cannot be updated)
  if old.provider_transaction_status=2 and new.provider_transaction_status is distinct from 2 then
    raise exception 'T154 approved payment item is final'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;

drop index public.finance_payout_queue_idx;
alter table public.finance_payout_assignments
  drop constraint finance_payout_lease_check,
  drop constraint finance_payout_hold_check,
  drop column last_error_code,
  drop column lease_expires_at,
  drop column lease_token,
  drop column attempt_count,
  drop column next_attempt_at,
  drop column approve_not_before,
  drop column service_completed_at;
alter table public.finance_payment_items drop constraint finance_payment_items_initial_price_check;
alter table public.finance_payment_items drop column purpose;
alter table public.finance_payment_items add constraint finance_payment_items_initial_submerchant_price_minor_check
  check (initial_submerchant_price_minor=0);
drop function public.t154_submerchant_price_for(bigint,bigint,bigint);
drop function public.finance_marketplace_split_for(bigint,integer,text);
drop function public.t154_key_sha256(text);

do $$ begin
  if to_regclass('public.finance_marketplace_operations') is not null
     or to_regclass('public.finance_merchant_model_history') is not null
     or to_regprocedure('public.t154_payout_claim_next(integer)') is not null
     or exists(select 1 from information_schema.columns where table_schema='public' and table_name='finance_payment_items' and column_name='purpose')
     or exists(select 1 from information_schema.columns where table_schema='public' and table_name='finance_payout_assignments' and column_name='approve_not_before')
     or exists(select 1 from pg_trigger where tgname='finance_runtime_config_merchant_model_lock')
  then raise exception 'T154_A5_ROLLBACK: residue remains'; end if;
end $$;
commit;
