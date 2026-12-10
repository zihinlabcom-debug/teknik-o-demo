begin;

-- T144 is forward-only. It does not rewrite T142/T143; it replaces only the T143
-- outcome recorder and narrowly extends the post-payment settlement chain.
--
-- F1: a reported direct-charge outcome is evidence, not authority. The case state
--     follows the locked provider journal row; a contradicting report is recorded
--     for reconciliation and never moves money-bearing state backwards.
-- F2: a fully verified T143 direct charge (signed AUTH + ledger) is recognised as
--     settled funding, and already-captured T143 parts are settled from existing
--     evidence instead of being sent to the provider for a second capture.

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------
create function t100_private.t144_open_issue(
 p_request_id uuid,p_intent_id uuid,p_code text,p_detail jsonb
)returns void language sql security definer set search_path=''as $$
 insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,status,detail)
 select p_request_id,p_intent_id,p_code,'open',p_detail
 where not exists(select 1 from public.finance_reconciliation_issues r
  where r.intent_id=p_intent_id and r.code=p_code and r.status='open');
$$;

-- Every accepted T143 case of a request is ready, verified and bound to the job's
-- accepted quote. Used by both F2 gates; never true for legacy (non-T143) requests.
create function t100_private.t144_request_t143_settled(p_request_id uuid,p_job_id uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select exists(select 1 from public.t142_additional_cost_cases c
   where c.service_request_id=p_request_id and c.decision='accepted'and c.additional_intent_id is not null)
 and not exists(
  select 1 from public.t142_additional_cost_cases c
  left join public.service_jobs j on j.id=c.job_id
  where c.service_request_id=p_request_id and c.decision='accepted'
   and not(c.state='ready_to_continue'and c.job_id=p_job_id and j.service_request_id=p_request_id
    and t100_private.t143_case_ready(c.id)
    and t100_private.t143_finance_scope_verified(c.id,p_request_id,j.accepted_quote_id)))
$$;

-- ---------------------------------------------------------------------------
-- F1: outcome recorder follows the locked provider journal
-- ---------------------------------------------------------------------------
create or replace function public.t143_record_direct_charge_outcome(p_intent_id uuid,p_operation_id text,p_outcome text)returns text
language plpgsql security definer set search_path=''as $$
declare i public.finance_payment_intents%rowtype;c public.t142_additional_cost_cases%rowtype;
 o public.finance_iyzico_operations%rowtype;v_actual text;v_state text;
begin
 if p_outcome is null or p_outcome not in('succeeded','declined','unknown')then raise exception 'T143 direct charge outcome mismatch';end if;
 -- Same lock order as finance_apply_iyzico_operation: intent, journal row, case.
 select * into i from public.finance_payment_intents where id=p_intent_id for update;
 select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id for update;
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 if i.id is null or c.id is null or o.id is null or o.operation<>'direct_charge'
  or c.decision<>'accepted'or c.additional_operation_id is distinct from p_operation_id
  or not exists(select 1 from public.t143_additional_payment_authorities a where a.case_id=c.id
   and a.intent_id=i.id and a.customer_id=c.customer_id and a.operation_id=p_operation_id)
 then raise exception 'T143 direct charge outcome mismatch';end if;

 -- Without signed terminal evidence an operation is never terminal.
 v_actual:=case when o.state='in_flight'then'unknown'else o.state end;
 if p_outcome is distinct from v_actual then
  perform t100_private.t144_open_issue(c.service_request_id,i.id,'t144_direct_charge_outcome_mismatch',
   jsonb_build_object('caseId',c.id,'operationId',p_operation_id,'reported',p_outcome,'journalState',o.state,'caseState',c.state));
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(c.service_request_id,c.job_id,'additional_cost.direct_payment_outcome_mismatch','additional_cost',c.additional_cost_id,
   jsonb_build_object('caseId',c.id,'reported',p_outcome,'journalState',o.state,'caseState',c.state));
  return c.state;
 end if;

 if v_actual='succeeded'then
  if c.state='ready_to_continue'then return c.state;end if;
  if c.state not in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')then
   perform t100_private.t144_open_issue(c.service_request_id,i.id,'t144_direct_charge_state_conflict',
    jsonb_build_object('caseId',c.id,'operationId',p_operation_id,'journalState',o.state,'caseState',c.state));
   return c.state;
  end if;
  if not t100_private.t143_case_ready(c.id)then raise exception 'T143 two verified captures required';end if;
  update public.t142_additional_cost_cases set state='ready_to_continue',updated_at=clock_timestamp()where id=c.id;
  update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
   detail=detail||jsonb_build_object('resolvedBy','t144_verified_direct_charge','operationId',p_operation_id)
   where intent_id=c.initial_intent_id and code='t144_direct_charge_unresolved'and status='open';
  -- A completion that was parked for missing funding may proceed now.
  update public.t100_completion_reports set prepare_blocked=false,prepare_next_at=null,prepare_error_code=null
   where service_request_id=c.service_request_id and voided_at is null and prepare_error_code='price_authorization_mismatch';
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(c.service_request_id,c.job_id,'additional_cost.direct_payment_confirmed','additional_cost',c.additional_cost_id,
   jsonb_build_object('caseId',c.id,'operationId',p_operation_id));
  return 'ready_to_continue';
 end if;

 if v_actual='declined'then
  if c.state='additional_payment_failed'then return c.state;end if;
  if c.state not in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')then
   perform t100_private.t144_open_issue(c.service_request_id,i.id,'t144_direct_charge_state_conflict',
    jsonb_build_object('caseId',c.id,'operationId',p_operation_id,'journalState',o.state,'caseState',c.state));
   return c.state;
  end if;
  if not o.signature_verified or not exists(select 1 from public.finance_transactions t where t.intent_id=i.id
   and t.idempotency_key='iyzico:'||o.operation_id and t.status='failed')
  then raise exception 'T144 signed decline must be applied first';end if;
  v_state:='additional_payment_failed';
 else
  if c.state in('additional_payment_unknown','awaiting_3ds')then return c.state;end if;
  if c.state<>'awaiting_additional_payment'then
   perform t100_private.t144_open_issue(c.service_request_id,i.id,'t144_direct_charge_state_conflict',
    jsonb_build_object('caseId',c.id,'operationId',p_operation_id,'journalState',o.state,'caseState',c.state));
   return c.state;
  end if;
  v_state:=case when o.error_code in('3ds_required','threeds_required')then'awaiting_3ds'else'additional_payment_unknown'end;
 end if;

 update public.t142_additional_cost_cases set state=v_state,updated_at=clock_timestamp()where id=c.id;
 if v_state='additional_payment_failed'then
  -- Only a signed decline justifies reviewing a refund of the initial capture.
  perform t100_private.t144_open_issue(c.service_request_id,c.initial_intent_id,'t143_initial_capture_refund_review',
   jsonb_build_object('caseId',c.id,'additionalIntentId',c.additional_intent_id,'additionalOperationId',p_operation_id,'additionalState',v_state));
  update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
   detail=detail||jsonb_build_object('resolvedBy','t144_signed_decline','operationId',p_operation_id)
   where intent_id=c.initial_intent_id and code='t144_direct_charge_unresolved'and status='open';
 else
  -- An unresolved charge may still succeed: hold the service, do not start a refund.
  perform t100_private.t144_open_issue(c.service_request_id,c.initial_intent_id,'t144_direct_charge_unresolved',
   jsonb_build_object('caseId',c.id,'additionalIntentId',c.additional_intent_id,'additionalOperationId',p_operation_id,'additionalState',v_state));
 end if;
 insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
 values(c.service_request_id,c.job_id,'additional_cost.direct_payment_review_required','additional_cost',c.additional_cost_id,
  jsonb_build_object('caseId',c.id,'state',v_state,'operationId',p_operation_id));
 return v_state;
end$$;

-- A signed success that was first observed as unknown / 3DS must still reach the
-- ledger. Only the case-state precondition widens; every evidence check is kept.
create or replace function public.finance_apply_iyzico_operation(p_intent_id uuid,p_operation_id text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare i public.finance_payment_intents%rowtype;o public.finance_iyzico_operations%rowtype;
 c public.t142_additional_cost_cases%rowtype;t public.finance_transactions%rowtype;
begin
 select * into i from public.finance_payment_intents where id=p_intent_id for update;
 select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id for update;
 if o.operation is distinct from'direct_charge'then return t100_private.pre_t143_apply(p_intent_id,p_operation_id);end if;
 select * into c from public.t142_additional_cost_cases where additional_intent_id=i.id for update;
 if c.id is null or c.additional_operation_id is distinct from p_operation_id
  or o.state not in('succeeded','declined')or not o.signature_verified or o.amount<>i.amount or o.currency<>i.currency
 then raise exception 'T143 verified direct charge required';end if;
 select * into t from public.finance_transactions where intent_id=i.id and idempotency_key='iyzico:'||o.operation_id;
 if t.id is not null then return jsonb_build_object('intentId',i.id,'intentStatus',i.status,'transactionId',t.id,'idempotentReplay',true);end if;
 if o.state='succeeded'then
  if o.provider_phase<>'AUTH'or o.payment_id is null or o.payment_transaction_id is null
   or c.state not in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')
   or not t100_private.t143_initial_capture_verified(c.id)
   or not exists(select 1 from public.t143_additional_payment_authorities a where a.case_id=c.id and a.operation_id=o.operation_id)
  then raise exception 'T143 direct charge evidence mismatch';end if;
  update public.finance_payment_intents set status='captured',authorized_amount=amount,captured_amount=amount,
   authorized_at=coalesce(authorized_at,clock_timestamp()),captured_at=clock_timestamp(),provider_reference=o.payment_id
   where id=i.id returning * into i;
  insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,provider_reference,metadata)
  values(i.id,i.service_request_id,'capture','succeeded',i.amount,i.currency,'iyzico:'||o.operation_id,o.payment_id,
   jsonb_build_object('purpose','t143_direct_additional_charge','providerOperation','direct_charge','providerPhase','AUTH','caseId',c.id,'jobId',c.job_id))returning * into t;
  insert into public.finance_ledger_entries(transaction_id,intent_id,service_request_id,account,direction,amount,currency)values
   (t.id,i.id,i.service_request_id,'provider_clearing','debit',t.amount,t.currency),
   (t.id,i.id,i.service_request_id,'service_settlement','credit',t.amount,t.currency);
 else
  update public.finance_payment_intents set status='authorization_failed'where id=i.id returning * into i;
  insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,provider_reference,error_code,metadata)
  values(i.id,i.service_request_id,'capture','failed',0,i.currency,'iyzico:'||o.operation_id,o.payment_id,
   coalesce(o.error_code,'provider_declined'),jsonb_build_object('purpose','t143_direct_additional_charge','providerOperation','direct_charge','caseId',c.id,'jobId',c.job_id))returning * into t;
 end if;
 return jsonb_build_object('intentId',i.id,'intentStatus',i.status,'transactionId',t.id,'idempotentReplay',false);
end$$;

create or replace function public.guard_finance_intent_update()returns trigger
language plpgsql set search_path=''as $$
declare v_t143_direct boolean:=false;
begin
 if new.service_request_id is distinct from old.service_request_id or new.quote_id is distinct from old.quote_id
  or new.customer_id is distinct from old.customer_id or new.provider is distinct from old.provider
  or new.environment is distinct from old.environment or new.purpose is distinct from old.purpose
  or new.currency is distinct from old.currency or new.amount is distinct from old.amount
  or new.creation_idempotency_key is distinct from old.creation_idempotency_key
 then raise exception 'Finance intent identity is immutable';end if;
 if old.purpose='additional'and old.status in('pending_authorization','authorization_failed','requires_review')
  and new.status='captured'and new.authorized_amount=new.amount and new.captured_amount=new.amount and new.refunded_amount=0
 then
  select exists(
   select 1 from public.t142_additional_cost_cases c
   join public.t143_additional_payment_authorities a on a.case_id=c.id and a.intent_id=old.id
   join public.finance_iyzico_operations o on o.intent_id=old.id and o.operation_id=a.operation_id
   where c.additional_intent_id=old.id and c.state in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')
    and o.operation='direct_charge'and o.state='succeeded'and o.signature_verified and o.provider_phase='AUTH'
    and o.amount=old.amount and o.currency=old.currency and o.payment_id=new.provider_reference
  )into v_t143_direct;
 end if;
 if new.status is distinct from old.status and not(v_t143_direct
  or old.status='pending_authorization'and new.status in('authorization_failed','authorized','cancelled','requires_review')
  or old.status='authorization_failed'and new.status in('authorized','cancelled','requires_review')
  or old.status='authorized'and new.status in('capture_failed','captured','voided','requires_review')
  or old.status='capture_failed'and new.status in('captured','voided','requires_review')
  or old.status='captured'and new.status in('partially_refunded','refunded','requires_review')
  or old.status='partially_refunded'and new.status in('partially_refunded','refunded','requires_review')
  or old.status='requires_review'and new.status in('authorized','capture_failed','captured','voided','partially_refunded','refunded'))
 then raise exception 'Invalid finance intent transition: % -> %',old.status,new.status;end if;
 if new.version is distinct from old.version then raise exception 'Finance intent version is server managed';end if;
 new.version:=old.version+1;new.updated_at:=now();return new;
end$$;

create or replace function t100_private.t111_guard_completion()returns trigger
language plpgsql security definer set search_path=''as $$
declare f public.t100_finalizations%rowtype;s text;
begin
 if tg_table_name='service_jobs'then
  if new.status='completed'and old.status is distinct from'completed'then select resolution into s from public.t100_completion_reports where job_id=new.id;perform t100_private.t111_assert_completion(new.id,s);end if;
 elsif tg_table_name='t100_finalizations'then
  if new.action='distribute'then perform t100_private.t111_assert_completion(new.job_id,new.source);end if;
 elsif tg_table_name='finance_transactions'then
  if new.operation='capture'and new.status='succeeded'then
  if new.metadata->>'purpose'='t143_direct_additional_charge'and exists(
   select 1 from public.t142_additional_cost_cases c join public.t143_additional_payment_authorities a on a.case_id=c.id
   join public.finance_iyzico_operations o on o.intent_id=c.additional_intent_id and o.operation_id=a.operation_id
   where c.additional_intent_id=new.intent_id and c.state in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')
    and o.operation='direct_charge'and o.state='succeeded'and o.signature_verified and o.provider_phase='AUTH'
    and new.idempotency_key='iyzico:'||o.operation_id and new.amount=o.amount and new.currency=o.currency
  )then return new;end if;
  if exists(
   select 1 from public.t142_additional_cost_cases c join public.finance_payment_intents i on i.id=c.initial_intent_id
   join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=c.action_operation_id
   left join public.t142_additional_cost_admin_decisions d on d.case_id=c.id
   where c.initial_intent_id=new.intent_id and c.action_reservation is not null and c.state in('pending_initial_capture','pending_partial_capture')
    and o.operation='capture'and o.state='succeeded'and o.signature_verified and o.provider_phase='POST_AUTH'
    and o.currency=i.currency and o.payment_id=i.provider_reference and new.idempotency_key='iyzico:'||o.operation_id
    and new.currency=i.currency and new.amount=case when c.state='pending_partial_capture'then d.capture_amount else i.amount end and o.amount=new.amount
  )then return new;end if;
  select * into f from public.t100_finalizations where service_request_id=new.service_request_id;
  if f.action='cancel'then
   if(new.metadata->>'purpose'is distinct from'cancellation_fee'and not coalesce((f.multi_payment and new.metadata->>'provider'='fake'
    and new.metadata->>'finalizationId'=f.id::text and exists(select 1 from public.t103_finance_parts p join public.finance_payment_intents i on i.id=p.intent_id
     where p.finalization_id=f.id and p.intent_id=new.intent_id and p.operation='capture'and p.state='pending'and p.amount=new.amount
      and new.metadata->>'partId'=p.id::text and new.idempotency_key='t103-part:'||p.id::text
      and i.service_request_id=f.service_request_id and i.provider='fake'and i.environment='sandbox')),false))
    or f.amount<=0 or new.amount<=0 or new.currency<>'TRY'or f.amount>least(100,public.t100_approved_total(f.service_request_id))
    or coalesce((select sum(t.amount)from public.finance_transactions t where t.service_request_id=f.service_request_id and t.operation='capture'and t.status='succeeded'and t.id<>new.id),0)+new.amount>f.amount
   then raise exception 'T111 verified cancellation fee capture required';end if;return new;
  end if;
  if f.id is null or f.action<>'distribute'then raise exception 'T111 service capture requires finalization';end if;
  perform t100_private.t111_assert_completion(f.job_id,f.source);
  end if;
 elsif tg_table_name='t100_distribution_simulations'and new.purpose='service'then
  select * into f from public.t100_finalizations where id=new.finalization_id;
  if f.id is null or f.action<>'distribute'or f.state<>'verified'then raise exception 'T111 distribution requires verified completion';end if;
  perform t100_private.t111_assert_completion(f.job_id,f.source);
 end if;return new;
end$$;

-- ---------------------------------------------------------------------------
-- F2a: funding state recognises a fully verified T143 direct charge
-- ---------------------------------------------------------------------------
alter function public.t103_funding_state(uuid,uuid)set schema t100_private;
alter function t100_private.t103_funding_state(uuid,uuid)rename to pre_t144_funding_state;
create function public.t103_funding_state(p_request_id uuid,p_actor_id uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare base jsonb;part jsonb;parts jsonb:='[]'::jsonb;secured numeric:=0;c public.t142_additional_cost_cases%rowtype;
 v_uncertain boolean;v_t143 boolean;v_job uuid;
begin
 -- Authorization and every legacy rule stay in the unchanged pre-T144 body.
 base:=t100_private.pre_t144_funding_state(p_request_id,p_actor_id);
 if not exists(select 1 from public.t142_additional_cost_cases x where x.service_request_id=p_request_id
  and x.decision='accepted'and x.additional_intent_id is not null)then return base;end if;
 for part in select value from jsonb_array_elements(base->'parts')loop
  v_uncertain:=exists(select 1 from public.finance_iyzico_operations u where u.intent_id=(part->>'intentId')::uuid
   and u.operation='direct_charge'and u.state in('in_flight','unknown'));
  v_t143:=false;
  if part->>'purpose'='additional'then
   select * into c from public.t142_additional_cost_cases x where x.additional_intent_id=(part->>'intentId')::uuid and x.decision='accepted';
   if c.id is not null then
    select job_id into v_job from public.t142_additional_cost_cases where id=c.id;
    v_t143:=not v_uncertain and t100_private.t144_request_t143_settled(p_request_id,v_job);
   end if;
  end if;
  if v_uncertain then part:=part||jsonb_build_object('uncertain',true,'secured',false);
  elsif v_t143 then part:=part||jsonb_build_object('secured',true,'evidence','t143_direct_charge');end if;
  if coalesce((part->>'secured')::boolean,false)then secured:=secured+(part->>'amountMinor')::numeric;end if;
  parts:=parts||jsonb_build_array(part);
 end loop;
 return base||jsonb_build_object('securedMinor',secured,'parts',parts,
  'fullySecured',(base->>'approvedMinor')::numeric>0 and(base->>'approvedMinor')::numeric=secured);
end$$;

-- ---------------------------------------------------------------------------
-- F2b: already-captured T143 parts are settled from evidence, never re-captured
-- ---------------------------------------------------------------------------
create function t100_private.t144_settle_t143_parts(p_finalization_id uuid)returns text
language plpgsql security definer set search_path=''as $$
declare f public.t100_finalizations%rowtype;p record;v_op text;v_ok boolean;
begin
 select * into f from public.t100_finalizations where id=p_finalization_id for update;
 if f.id is null or f.action<>'distribute'or not f.multi_payment or f.state<>'pending'then return 'not_applicable';end if;
 if not t100_private.t144_request_t143_settled(f.service_request_id,f.job_id)then return 'not_applicable';end if;
 for p in select x.*,i.purpose,i.status intent_status,i.amount intent_amount,i.captured_amount,i.refunded_amount,i.currency
  from public.t103_finance_parts x join public.finance_payment_intents i on i.id=x.intent_id
  where x.finalization_id=f.id for update of x
 loop
  if p.state='verified'then continue;end if;
  v_op:=null;v_ok:=false;
  if p.state='pending'and p.operation='capture'and p.intent_status='captured'and p.captured_amount=p.amount
   and p.intent_amount=p.amount and p.refunded_amount=0 and p.currency='TRY'then
   if p.purpose='initial'then
    -- the T142 POST_AUTH capture of the full initial amount, already in the ledger
    select c.action_operation_id into v_op from public.t142_additional_cost_cases c
    join public.finance_iyzico_operations o on o.intent_id=c.initial_intent_id and o.operation_id=c.action_operation_id
    join public.finance_transactions t on t.intent_id=o.intent_id and t.idempotency_key='iyzico:'||o.operation_id
    where c.initial_intent_id=p.intent_id and c.service_request_id=f.service_request_id and c.decision='accepted'
     and t100_private.t143_initial_capture_verified(c.id)
     and o.operation='capture'and o.state='succeeded'and o.signature_verified and o.provider_phase='POST_AUTH'and o.amount=p.amount
     and t.operation='capture'and t.status='succeeded'and t.amount=p.amount
    order by c.created_at limit 1;
   else
    select c.additional_operation_id into v_op from public.t142_additional_cost_cases c
    where c.additional_intent_id=p.intent_id and c.service_request_id=f.service_request_id and c.decision='accepted'
     and t100_private.t143_direct_charge_verified(c.id);
   end if;
   v_ok:=v_op is not null;
  end if;
  if not v_ok then return 'not_settled';end if;
  update public.t103_finance_parts set state='verified',verified_at=clock_timestamp(),provider_operation_id=v_op where id=p.id;
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(f.service_request_id,f.job_id,'finance.t144_part_settled_from_evidence','t103_finance_part',p.id,
   jsonb_build_object('operationId',v_op,'purpose',p.purpose,'providerMutation',false));
 end loop;
 return t100_private.t103_refresh_parent(f.id);
end$$;

alter function public.t100_prepare_finalization(uuid)set schema t100_private;
alter function t100_private.t100_prepare_finalization(uuid)rename to pre_t144_prepare;
create function public.t100_prepare_finalization(p_job_id uuid)returns uuid
language plpgsql security definer set search_path=''as $$
declare v_id uuid;
begin
 v_id:=t100_private.pre_t144_prepare(p_job_id);
 perform t100_private.t144_settle_t143_parts(v_id);
 return v_id;
end$$;

-- ---------------------------------------------------------------------------
-- ACL: public entry points stay service_role only; helpers stay private.
-- ---------------------------------------------------------------------------
revoke all on function public.t143_record_direct_charge_outcome(uuid,text,text),public.finance_apply_iyzico_operation(uuid,text),
 public.t103_funding_state(uuid,uuid),public.t100_prepare_finalization(uuid)from public,anon,authenticated;
grant execute on function public.t143_record_direct_charge_outcome(uuid,text,text),public.finance_apply_iyzico_operation(uuid,text),
 public.t103_funding_state(uuid,uuid),public.t100_prepare_finalization(uuid)to service_role;
revoke all on all functions in schema t100_private from public,anon,authenticated,service_role;

commit;
