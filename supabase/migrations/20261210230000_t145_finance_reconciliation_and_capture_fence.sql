begin;

-- T145 is forward-only. It does not rewrite T142/T143/T144.
--
-- P1-B  A signed, late decline of a T143 direct charge must be applicable after the
--       app parked the intent in requires_review (the only path an unknown result takes).
-- P1-C  A provider capture must never be requested for money that is already captured:
--       (a) the finalization part claim settles such parts from evidence or blocks them,
--       (b) the provider-operation claim refuses any new capture on a captured intent.
-- P2    Manual review must not violate the intent state/amount invariant for captured
--       intents, and stale direct-charge review issues close once the signed outcome is
--       applied.

-- ---------------------------------------------------------------------------
-- P2: manual review never moves captured money into a pre-capture status
-- ---------------------------------------------------------------------------
create or replace function public.finance_iyzico_mark_manual_review(p_intent_id uuid,p_code text,p_detail jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=''as $$
declare v_intent public.finance_payment_intents%rowtype;v_issue_id uuid;
begin
  if p_code is null or p_code!~'^iyzico_[a-z0-9_]{3,92}$'
     or p_detail is null or jsonb_typeof(p_detail)<>'object'
     or octet_length(p_detail::text)>8192 then
    raise exception 'Invalid iyzico review code';
  end if;
  select * into v_intent from public.finance_payment_intents where id=p_intent_id for update;
  if not found or v_intent.provider<>'iyzico' or v_intent.environment<>'sandbox' then
    raise exception 'Iyzico Sandbox intent not found';
  end if;
  insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,status,detail)
  values(v_intent.service_request_id,v_intent.id,p_code,'open',p_detail)
  on conflict(intent_id,code) where status='open' do update set detail=excluded.detail
  returning id into v_issue_id;
  -- requires_review is a pre-capture status (captured_amount=0). Captured or refunded money
  -- keeps its status; the open issue is the review record.
  if v_intent.status in('pending_authorization','authorization_failed','authorized','capture_failed')
     and v_intent.captured_amount=0 and v_intent.refunded_amount=0 then
    update public.finance_payment_intents set status='requires_review' where id=v_intent.id returning * into v_intent;
  end if;
  return jsonb_build_object('intentId',v_intent.id,'intentStatus',v_intent.status,
    'manualReviewRequired',true,'issueId',v_issue_id);
end$$;

-- ---------------------------------------------------------------------------
-- P1-B: requires_review -> authorization_failed only for a signed T143 decline
-- ---------------------------------------------------------------------------
create or replace function public.guard_finance_intent_update()returns trigger
language plpgsql set search_path=''as $$
declare v_t143_direct boolean:=false;v_t145_decline boolean:=false;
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
 -- T145: a parked T143 additional intent may fail only on a signed decline of its own
 -- authorised direct charge. Money that was ever captured can never take this path.
 if old.purpose='additional'and old.status='requires_review'and new.status='authorization_failed'
  and old.captured_amount=0 and old.refunded_amount=0 and new.captured_amount=0 and new.refunded_amount=0
 then
  select exists(
   select 1 from public.t142_additional_cost_cases c
   join public.t143_additional_payment_authorities a on a.case_id=c.id and a.intent_id=old.id
   join public.finance_iyzico_operations o on o.intent_id=old.id and o.operation_id=a.operation_id
   where c.additional_intent_id=old.id and c.additional_operation_id=o.operation_id
    and c.state in('awaiting_additional_payment','additional_payment_unknown','awaiting_3ds')
    and o.operation='direct_charge'and o.state='declined'and o.signature_verified
    and o.amount=old.amount and o.currency=old.currency
    and not exists(select 1 from public.finance_iyzico_operations s where s.intent_id=old.id and s.state='succeeded'
     and s.operation in('authorize','direct_charge','capture'))
  )into v_t145_decline;
 end if;
 if new.status is distinct from old.status and not(v_t143_direct or v_t145_decline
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

-- ---------------------------------------------------------------------------
-- P2: a signed, applied direct-charge outcome closes its stale review issues
-- ---------------------------------------------------------------------------
alter function public.t143_record_direct_charge_outcome(uuid,text,text)set schema t100_private;
alter function t100_private.t143_record_direct_charge_outcome(uuid,text,text)rename to pre_t145_record_outcome;
create function public.t143_record_direct_charge_outcome(p_intent_id uuid,p_operation_id text,p_outcome text)returns text
language plpgsql security definer set search_path=''as $$
declare v_state text;o public.finance_iyzico_operations%rowtype;
begin
 v_state:=t100_private.pre_t145_record_outcome(p_intent_id,p_operation_id,p_outcome);
 select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id;
 if o.operation='direct_charge'and o.signature_verified and(
   v_state='ready_to_continue'and o.state='succeeded'and exists(select 1 from public.finance_transactions t
    where t.intent_id=p_intent_id and t.idempotency_key='iyzico:'||o.operation_id and t.status='succeeded')
   or v_state='additional_payment_failed'and o.state='declined'and exists(select 1 from public.finance_transactions t
    where t.intent_id=p_intent_id and t.idempotency_key='iyzico:'||o.operation_id and t.status='failed'))
 then
  update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
   detail=detail||jsonb_build_object('resolvedBy','t145_signed_direct_charge_outcome','operationId',o.operation_id,'outcome',o.state)
   where intent_id=p_intent_id and status='open'
    and code in('iyzico_direct_charge_unknown','iyzico_direct_charge_persistence_failed');
 end if;
 return v_state;
end$$;

-- ---------------------------------------------------------------------------
-- P1-A: a read-only provider lookup (retrieve) that itself timed out moves no money.
-- Before T145 such a lookup kept the T143 scope "uncertain" forever, so a later signed
-- success could be applied but never recorded. Every money-moving operation is still
-- required to be terminal; only retrieve is excluded (as in the T103/T142 claim guards).
-- ---------------------------------------------------------------------------
create or replace function t100_private.t143_finance_scope_verified(p_case_id uuid,p_request_id uuid,p_quote_id uuid)
returns boolean language sql stable security definer set search_path=''as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  join public.service_requests r on r.id=c.service_request_id and r.customer_id=c.customer_id
  join public.service_jobs j on j.id=c.job_id and j.service_request_id=c.service_request_id
  join public.service_quotes q on q.id=p_quote_id and q.service_request_id=c.service_request_id
  join public.finance_payment_intents initial_intent on initial_intent.id=c.initial_intent_id
  join public.finance_payment_intents additional_intent on additional_intent.id=c.additional_intent_id
  join public.t143_additional_payment_authorities authority on authority.case_id=c.id
  where c.id=p_case_id and c.decision='accepted' and c.service_request_id=p_request_id
   and q.status='accepted' and j.accepted_quote_id=q.id
   and initial_intent.service_request_id=r.id and initial_intent.customer_id=r.customer_id
   and initial_intent.quote_id=q.id and initial_intent.purpose='initial'
   and initial_intent.status='captured' and initial_intent.captured_amount=initial_intent.amount
   and initial_intent.authorized_amount=initial_intent.amount
   and initial_intent.currency=q.currency and initial_intent.amount=q.total_amount
   and additional_intent.service_request_id=r.id and additional_intent.customer_id=r.customer_id
   and additional_intent.quote_id=q.id and additional_intent.purpose='additional'
   and additional_intent.status='captured' and additional_intent.captured_amount=additional_intent.amount
   and additional_intent.currency=q.currency and additional_intent.amount>0
   and authority.intent_id=additional_intent.id and authority.customer_id=r.customer_id
   and authority.operation_id=c.additional_operation_id
   and not exists(select 1 from public.finance_iyzico_operations pending
     where pending.intent_id in(initial_intent.id,additional_intent.id)
       and pending.operation<>'retrieve'
       and pending.state in('in_flight','unknown'))
 )
$$;

-- ---------------------------------------------------------------------------
-- P1-C (a): evidence for a part whose money is already captured
-- ---------------------------------------------------------------------------
create function t100_private.t145_captured_part_evidence(p_part_id uuid)returns text
language plpgsql stable security definer set search_path=''as $$
declare p record;f public.t100_finalizations%rowtype;v_op text;
begin
 select x.*,i.purpose,i.status intent_status,i.amount intent_amount,i.captured_amount,i.refunded_amount,i.currency
  into p from public.t103_finance_parts x join public.finance_payment_intents i on i.id=x.intent_id where x.id=p_part_id;
 select * into f from public.t100_finalizations where id=p.finalization_id;
 if p.id is null or f.id is null or f.action<>'distribute'or not f.multi_payment or p.operation<>'capture'
  or p.intent_status<>'captured'or p.captured_amount<>p.amount or p.intent_amount<>p.amount or p.refunded_amount<>0 or p.currency<>'TRY'
  or not t100_private.t144_request_t143_settled(f.service_request_id,f.job_id)
 then return null;end if;
 if p.purpose='initial'then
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
 return v_op;
end$$;

-- P1-C (a): the durable part claim never hands a captured intent to the provider worker.
alter function public.t103_claim_part(uuid,uuid)set schema t100_private;
alter function t100_private.t103_claim_part(uuid,uuid)rename to pre_t145_claim_part;
create function public.t103_claim_part(p_id uuid,p_parent_reservation uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare p public.t103_finance_parts%rowtype;f public.t100_finalizations%rowtype;i public.finance_payment_intents%rowtype;
 v_op text;v_parent text;
begin
 -- Same lock order as the pre-T145 claim: request, parent, part, intent.
 select f0.* into f from public.t100_finalizations f0 join public.t103_finance_parts x on x.finalization_id=f0.id where x.id=p_id;
 perform 1 from public.service_requests where id=f.service_request_id for update;
 select * into f from public.t100_finalizations where id=f.id for update;
 select * into p from public.t103_finance_parts where id=p_id for update;
 if f.id is null or f.state<>'running'or f.reservation is distinct from p_parent_reservation then raise exception 'T103 parent reservation mismatch';end if;
 select * into i from public.finance_payment_intents where id=p.intent_id for update;
 if p.state='pending'and p.operation='capture'
  and(i.status in('captured','partially_refunded','refunded')or i.captured_amount>0 or i.refunded_amount>0
   or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
    and(o.operation='capture'or o.operation='direct_charge')))
 then
  v_op:=t100_private.t145_captured_part_evidence(p.id);
  if v_op is not null then
   update public.t103_finance_parts set state='verified',verified_at=clock_timestamp(),provider_operation_id=v_op where id=p.id;
   insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
   values(f.service_request_id,f.job_id,'finance.t145_part_settled_at_claim','t103_finance_part',p.id,
    jsonb_build_object('operationId',v_op,'providerMutation',false));
   v_parent:=t100_private.t103_refresh_parent(f.id);
   return jsonb_build_object('claimed',false,'state','verified','parentState',v_parent,'settledFromEvidence',true);
  end if;
  update public.t103_finance_parts set state='blocked'where id=p.id;
  perform t100_private.t144_open_issue(f.service_request_id,i.id,'t145_captured_part_blocked',
   jsonb_build_object('partId',p.id,'finalizationId',f.id,'intentStatus',i.status,'capturedAmount',i.captured_amount,'partAmount',p.amount));
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(f.service_request_id,f.job_id,'finance.t145_capture_after_capture_blocked','t103_finance_part',p.id,
   jsonb_build_object('intentId',i.id,'providerMutation',false));
  v_parent:=t100_private.t103_refresh_parent(f.id);
  return jsonb_build_object('claimed',false,'state','blocked','parentState',v_parent);
 end if;
 return t100_private.pre_t145_claim_part(p_id,p_parent_reservation);
end$$;

-- P1-C (b): last fence before any provider call, independent of the caller.
alter function public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)set schema t100_private;
alter function t100_private.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)rename to pre_t145_claim;
create function public.finance_iyzico_claim_operation(p_intent_id uuid,p_service_request_id uuid,p_customer_id uuid,p_job_id uuid,
 p_operation text,p_operation_id text,p_business_operation_key text,p_conversation_id text,p_fingerprint text,p_amount numeric,
 p_currency text,p_basket_id text,p_payment_id text,p_payment_transaction_id text,p_payment_conversation_id text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare i public.finance_payment_intents%rowtype;
begin
 if p_operation in('capture','direct_charge')then
  select * into i from public.finance_payment_intents where id=p_intent_id for update;
  -- Replays of an existing operation id keep their idempotent answer from the original claim.
  if i.id is not null and not exists(select 1 from public.finance_iyzico_operations o
    where o.provider='iyzico'and o.environment='sandbox'and o.operation_id=p_operation_id)
   and(i.status in('captured','partially_refunded','refunded')or i.captured_amount>0 or i.refunded_amount>0
    or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.state='succeeded'
     and o.operation in('capture','direct_charge')))
  then raise exception 'T145 provider charge refused: intent already captured';end if;
 end if;
 return t100_private.pre_t145_claim(p_intent_id,p_service_request_id,p_customer_id,p_job_id,p_operation,p_operation_id,
  p_business_operation_key,p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,p_payment_id,p_payment_transaction_id,p_payment_conversation_id);
end$$;

-- ---------------------------------------------------------------------------
-- ACL: entry points stay service_role only; helpers stay private.
-- ---------------------------------------------------------------------------
revoke all on function public.finance_iyzico_mark_manual_review(uuid,text,jsonb),public.t143_record_direct_charge_outcome(uuid,text,text),
 public.t103_claim_part(uuid,uuid),
 public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)
 from public,anon,authenticated;
grant execute on function public.finance_iyzico_mark_manual_review(uuid,text,jsonb),public.t143_record_direct_charge_outcome(uuid,text,text),
 public.t103_claim_part(uuid,uuid),
 public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)
 to service_role;
revoke all on all functions in schema t100_private from public,anon,authenticated,service_role;

commit;
