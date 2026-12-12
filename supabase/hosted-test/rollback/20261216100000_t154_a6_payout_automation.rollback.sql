-- T154 A6 rollback for 20261216100000_t154_a6_payout_automation.sql.
-- NEVER automatic. Needs its own explicit approval. Runs as postgres in one transaction.
-- Refuses while the marketplace is on, while the payout cron is installed, or while any A6 data exists (tick runs,
-- marketplace ledger, admin actions, an observed merchant payout): it never deletes or rewrites finance data.
-- Restores the five A5 functions verbatim (extracted from 20261214100000_t154_a5_marketplace_payout.sql) with their
-- A5 grants, then drops every A6 object.
-- After it on a hosted target: `supabase migration repair --status reverted 20261216100000`, then the guard's
-- --verify-after.
begin;
do $$ begin
  if not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719' and name='t104_hosted_bootstrap_t100_t103_v2') then
    raise exception 'T154_A6_ROLLBACK_REFUSED: target is not the Hosted TEST line (no T104 bootstrap)';
  end if;
  if to_regclass('public.finance_payout_tick_runs') is null then
    raise exception 'T154_A6_ROLLBACK_REFUSED: A6 objects are not present on this target'; end if;
  if exists(select 1 from public.finance_runtime_config where merchant_model<>'standard') then
    raise exception 'T154_A6_ROLLBACK_REFUSED: switch the marketplace off (merchant_model=standard) first'; end if;
  if exists(select 1 from pg_catalog.pg_namespace where nspname='cron')
     and exists(select 1 from cron.job where jobname='hizmetpey-t154-payout-tick') then
    raise exception 'T154_A6_ROLLBACK_REFUSED: unschedule hizmetpey-t154-payout-tick first'; end if;
  if exists(select 1 from public.finance_payout_tick_runs) or exists(select 1 from public.finance_marketplace_ledger_entries)
     or exists(select 1 from public.finance_payout_admin_actions)
     or exists(select 1 from public.finance_marketplace_operations where observed_merchant_payout_minor is not null
       or observed_iyzi_commission_minor is not null or observed_iyzi_fee_minor is not null
       or observed_blockage_merchant_minor is not null or observed_blockage_submerchant_minor is not null) then
    raise exception 'T154_A6_ROLLBACK_REFUSED: A6 data exists; it must be reviewed, never dropped'; end if;
end $$;

drop function public.t154_admin_payout_action(uuid,text,uuid,uuid,text,text);
drop function public.t154_admin_payout_overview(uuid,integer);
drop function public.t154_payout_health();
drop function public.t154_install_payout_cron();
drop function public.t154_enqueue_payout_tick();
drop function public.t154_sweep_payout_tick_responses();
drop function public.t154_payout_tick_finish(bigint,text,text,jsonb);
drop function public.t154_payout_tick_begin();
drop function public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text,bigint,bigint,bigint,bigint,bigint);
drop function public.t154_payout_post_ledger(uuid,text);

-- A5 versions, verbatim ------------------------------------------------------------------------------------------------
create or replace function public.t154_payout_candidates(p_limit integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.t154_payout_runtime_ready() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('intentId',i.id,'purpose',case when i.purpose='initial' then 'service' else 'additional' end,
      'serviceRequestId',i.service_request_id,'paymentId',i.provider_reference,'basketId',o.basket_id,
      'authorizationAmount',to_char(i.authorized_amount,'FM999999999990.00'),
      'capturedAmount',to_char(i.captured_amount,'FM999999999990.00')) as x
    from public.finance_payment_intents i
    join public.t100_finalizations f on f.service_request_id=i.service_request_id and f.action='distribute' and f.state='verified'
    join lateral (select o.basket_id from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
      and o.signature_verified and o.operation=(case when i.purpose='initial' then 'capture' else 'direct_charge' end)
      order by o.created_at desc limit 1) o on true
    where i.provider='iyzico' and i.environment='sandbox' and i.status='captured' and i.provider_reference is not null
      and public.t154_merchant_model_at(i.created_at)='marketplace'
      and not exists(select 1 from public.finance_payment_items it where it.intent_id=i.id)
    order by i.created_at limit greatest(1,least(coalesce(p_limit,10),50))) q),'[]'::jsonb);
end $$;

create or replace function public.t154_payout_claim_retrieve(p_intent_id uuid,p_assignment_id uuid,p_lease_token uuid,
  p_fingerprint text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype; n integer;
  op public.finance_marketplace_operations%rowtype; scope text;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  if p_assignment_id is not null then
    select * into a from public.finance_payout_assignments where id=p_assignment_id for update;
    select * into it from public.finance_payment_items where id=a.item_id;
    if a.id is null or it.intent_id<>p_intent_id or a.lease_token is distinct from p_lease_token
       or a.lease_expires_at<clock_timestamp() then raise exception 'T154 payout lease lost'; end if;
    scope:=a.id::text;
  else
    perform 1 from public.finance_payment_intents where id=p_intent_id for update;
    if not found then raise exception 'T154 payout intent missing'; end if;
    if exists(select 1 from public.finance_payment_items where intent_id=p_intent_id) then
      raise exception 'T154 payout item already registered'; end if;
    scope:=p_intent_id::text;
  end if;
  select count(*)+1 into n from public.finance_marketplace_operations where intent_id=p_intent_id
    and operation='item_retrieve' and assignment_id is not distinct from p_assignment_id;
  insert into public.finance_marketplace_operations(intent_id,item_id,assignment_id,environment,operation,operation_id,
    business_operation_key,conversation_id,fingerprint,assignment_revision,attempt,state,claim_token,lease_expires_at)
  values(p_intent_id,it.id,a.id,'sandbox','item_retrieve','t154r-'||scope||'-'||n,'t154:item_retrieve:'||scope||':'||n,
    't154cr-'||scope||'-'||n,p_fingerprint,a.assignment_revision,n,'in_flight',gen_random_uuid(),clock_timestamp()+interval '2 minutes')
  returning * into op;
  return jsonb_build_object('operationId',op.operation_id,'businessOperationKey',op.business_operation_key,
    'conversationId',op.conversation_id,'claimToken',op.claim_token,'attempt',op.attempt);
end $$;

create or replace function public.t154_payout_claim_next(p_lease_seconds integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype; basket text;
  now_ts timestamptz:=clock_timestamp(); lease integer:=greatest(30,least(coalesce(p_lease_seconds,120),600));
begin
  if not public.t154_payout_runtime_ready() then return null; end if;
  select * into a from public.finance_payout_assignments x
    where x.state in ('planned','updating','updated','verified','approving') and x.next_attempt_at<=now_ts
      and (x.lease_expires_at is null or x.lease_expires_at<now_ts)
      and (x.state<>'verified' or x.approve_not_before<=now_ts)
    order by x.next_attempt_at, x.id limit 1 for update skip locked;
  if a.id is null then return null; end if;
  -- an expired in-flight provider call of this assignment becomes unknown; only a signed retrieve resolves it
  update public.finance_marketplace_operations set state='unknown',claim_token=null,error_code='interrupted_before_confirmation'
    where assignment_id=a.id and state='in_flight' and lease_expires_at<now_ts;
  update public.finance_payout_assignments set lease_token=gen_random_uuid(),lease_expires_at=now_ts+make_interval(secs=>lease)
    where id=a.id returning * into a;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  select o.basket_id into basket from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
    and o.operation in ('capture','direct_charge','authorize') and o.basket_id is not null order by o.created_at desc limit 1;
  -- server-only payload: the target key never leaves the server process
  return jsonb_build_object('assignmentId',a.id,'leaseToken',a.lease_token,'state',a.state,'purpose',it.purpose,
    'assignmentRevision',a.assignment_revision,'intentId',i.id,'itemId',it.id,'paymentId',it.payment_id,
    'paymentTransactionId',it.payment_transaction_id,'basketId',basket,
    'itemPriceMinor',it.item_price_minor,'paidMinor',it.paid_price_minor,'technicianMinor',a.technician_minor,
    'submerchantPriceMinor',a.submerchant_price_minor,'targetSubmerchantKey',s.submerchant_key,
    'serviceCompletedAt',a.service_completed_at,'approveNotBefore',a.approve_not_before,'databaseNow',now_ts,
    'unresolvedOperations',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id
      and o.operation<>'item_retrieve' and o.state in ('unknown','accepted')),
    'updateAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_update'),
    'approveAttempts',(select count(*) from public.finance_marketplace_operations o where o.assignment_id=a.id and o.operation='item_approve'));
end $$;

create or replace function public.t154_payout_plan_assignment(p_item_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  e jsonb; split jsonb; pv integer; existing uuid; id_out uuid; rev integer; tech bigint;
begin
  if not public.t154_payout_runtime_ready() then raise exception 'T154 marketplace disabled'; end if;
  select * into it from public.finance_payment_items where id=p_item_id for update;
  if it.id is null then raise exception 'T154 payout item missing'; end if;
  select id into existing from public.finance_payout_assignments where item_id=it.id and state not in ('superseded','failed');
  if existing is not null then return existing; end if;
  if exists(select 1 from public.finance_payout_assignments where item_id=it.id) then
    raise exception 'T154 payout item needs manual review before a new assignment'; end if;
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
  rev:=1;
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,target_submerchant_id,
    policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
  values(it.id,f.id,j.id,j.technician_id,(e->>'submerchantId')::uuid,pv,it.paid_price_minor,tech,
    (split->>'platformMinor')::bigint,public.t154_submerchant_price_for(tech,it.item_price_minor,it.paid_price_minor),
    'planned',rev) returning id into id_out;
  return id_out;
end $$;

create function public.t154_payout_finalize_retrieve(p_operation_id text,p_claim_token uuid,p_signed boolean,
  p_error_code text,p_payment_transaction_id text,p_key_sha256 text,p_price_minor bigint,p_paid_minor bigint,
  p_submerchant_price_minor bigint,p_payout_minor bigint,p_transaction_status smallint,p_phase text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.finance_marketplace_operations%rowtype; a public.finance_payout_assignments%rowtype;
  it public.finance_payment_items%rowtype; s public.finance_submerchants%rowtype; m public.finance_marketplace_operations%rowtype;
  match boolean; attempts integer;
begin
  select * into op from public.finance_marketplace_operations where environment='sandbox' and operation_id=p_operation_id for update;
  if op.id is null or op.operation<>'item_retrieve' or op.state<>'in_flight' or op.claim_token is distinct from p_claim_token
  then raise exception 'T154 marketplace operation not claimed'; end if;
  if p_signed is not true then
    update public.finance_marketplace_operations set state='unknown',claim_token=null,
      error_code=coalesce(p_error_code,'item_retrieve_unverified') where id=op.id;
    return jsonb_build_object('state','unknown');
  end if;
  update public.finance_marketplace_operations set state='succeeded',claim_token=null,signature_verified=true,
    observed_payment_transaction_id=p_payment_transaction_id,observed_key_sha256=p_key_sha256,
    observed_price_minor=p_price_minor,observed_paid_minor=p_paid_minor,
    observed_submerchant_price_minor=p_submerchant_price_minor,observed_payout_minor=p_payout_minor,
    observed_transaction_status=p_transaction_status,observed_phase=p_phase where id=op.id returning * into op;
  if op.assignment_id is null then return jsonb_build_object('state','evidence'); end if;

  select * into a from public.finance_payout_assignments where id=op.assignment_id for update;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if p_payment_transaction_id is distinct from it.payment_transaction_id or p_price_minor is distinct from it.item_price_minor
     or p_paid_minor is distinct from it.paid_price_minor then
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  match:=p_key_sha256=public.t154_key_sha256(s.submerchant_key) and p_submerchant_price_minor=a.submerchant_price_minor
    and p_payout_minor=a.technician_minor;
  if p_transaction_status is not null and it.provider_transaction_status is distinct from 2 then
    update public.finance_payment_items set provider_transaction_status=p_transaction_status,
      approved_at=case when p_transaction_status=2 then clock_timestamp() else null end where id=it.id;
  end if;

  if a.state in ('planned','updating','updated','verified') then
    if match and p_transaction_status=1 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      if a.state in ('planned','updating') then update public.finance_payout_assignments set state='updated' where id=a.id; end if;
      update public.finance_payout_assignments set state='verified',verified_evidence_operation_id=op.operation_id,
        verified_at=clock_timestamp(),last_error_code=null where id=a.id;
      return jsonb_build_object('state','verified');
    end if;
    if a.state='planned' and p_transaction_status=1 and p_key_sha256 is not distinct from
       (select public.t154_key_sha256(x.submerchant_key) from public.finance_submerchants x where x.id=it.initial_submerchant_id)
       and p_submerchant_price_minor=it.initial_submerchant_price_minor then
      return jsonb_build_object('state','planned');                    -- still on the initial target: item_update next
    end if;
    if a.state='updating' and p_transaction_status=1 then
      -- the last mutation did not land: mark it not applied; a bounded retry with the same target follows
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_update' and state in ('accepted','unknown');
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_update';
      if attempts>=3 then
        perform public.t154_payout_block(a.id,'marketplace_item_update_exhausted');
        return jsonb_build_object('state','blocked','code','marketplace_item_update_exhausted');
      end if;
      return jsonb_build_object('state','updating');
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;

  if a.state='approving' then
    select * into m from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve'
      order by created_at desc, id desc limit 1;
    if match and p_transaction_status=2 then
      update public.finance_marketplace_operations set state='succeeded',resolution_evidence_operation_id=op.operation_id
        where assignment_id=a.id and operation='item_approve' and state in ('accepted','unknown');
      update public.finance_payout_assignments set state='approved',approved_at=clock_timestamp(),lease_token=null,
        lease_expires_at=null,last_error_code=null where id=a.id;
      return jsonb_build_object('state','approved');
    end if;
    if match and p_transaction_status=1 and m.state in ('accepted','unknown') then
      update public.finance_marketplace_operations set state='not_applied',resolution_evidence_operation_id=op.operation_id
        where id=m.id;
      update public.finance_payout_assignments set verified_evidence_operation_id=op.operation_id,verified_at=clock_timestamp()
        where id=a.id;
      select count(*) into attempts from public.finance_marketplace_operations where assignment_id=a.id and operation='item_approve';
      if attempts>=2 then
        perform public.t154_payout_block(a.id,'marketplace_item_approve_unresolved');
        return jsonb_build_object('state','blocked','code','marketplace_item_approve_unresolved');
      end if;
      return jsonb_build_object('state','approving');                  -- one bounded retry
    end if;
    perform public.t154_payout_block(a.id,'marketplace_payout_mismatch');
    return jsonb_build_object('state','blocked','code','marketplace_payout_mismatch');
  end if;
  return jsonb_build_object('state',a.state);
end $$;

drop function public.t154_payout_registration_scan();
drop function public.t154_payout_registration_attempts(uuid);
drop function public.t154_payout_expire_stale_operations();
drop table public.finance_payout_admin_actions;
drop trigger finance_marketplace_ledger_balance on public.finance_marketplace_ledger_entries;
drop table public.finance_marketplace_ledger_entries;
drop function public.t154_check_marketplace_ledger_balance();
drop table public.finance_payout_tick_runs;
drop function public.t154_guard_payout_tick_run();
alter table public.finance_marketplace_operations drop column observed_merchant_payout_minor,
  drop column observed_iyzi_commission_minor,drop column observed_iyzi_fee_minor,
  drop column observed_blockage_merchant_minor,drop column observed_blockage_submerchant_minor;

revoke all on function public.t154_payout_candidates(integer),public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_claim_next(integer),public.t154_payout_plan_assignment(uuid),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text)
  from public,anon,authenticated,service_role;
grant execute on function public.t154_payout_candidates(integer),public.t154_payout_claim_retrieve(uuid,uuid,uuid,text),
  public.t154_payout_claim_next(integer),public.t154_payout_plan_assignment(uuid),
  public.t154_payout_finalize_retrieve(text,uuid,boolean,text,text,text,bigint,bigint,bigint,bigint,smallint,text)
  to service_role;
commit;
