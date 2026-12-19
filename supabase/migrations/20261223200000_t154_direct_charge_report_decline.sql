-- T154 G13 §5 (founder-approved, narrow): an additional-cost direct charge may end in a verified decline
-- without a response signature only when BOTH hold: (1) our server received iyzico's own status=failure,
-- errorCode=10051 answer for that attempt over the pinned Sandbox transport (stored as unknown/10051), and
-- (2) the authenticated reporting detail for the same conversation shows exactly one payment with
-- paymentStatus=0 and the same amount/currency, with no contradicting success/refund and no PAYMENT row for it
-- in any page of the daily report. The evidence is kept apart as 'report_declined' (signature_verified stays
-- false). Timeouts, lost responses and every other code stay unknown. The decline only re-opens the existing
-- customer attempt path (three attempts total, enforced below and in the claim fence); nothing charges a card.


alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check
 check ((state='in_flight' and claim_token is not null and error_code is null)
     or (state='unknown' and claim_token is null)
     or (state in ('succeeded','declined') and claim_token is null and signature_verified)
     or (state='report_verified' and operation in ('cancel','refund') and claim_token is null and not signature_verified)
     or (state='report_declined' and operation='direct_charge' and claim_token is null and not signature_verified
         and error_code='10051' and payment_id is null));

create table t100_private.t154_direct_charge_decline_evidence(
 operation_id text primary key,
 intent_id uuid not null references public.finance_payment_intents(id),
 service_request_id uuid not null,
 conversation_id text not null unique,
 provider_payment_id text not null unique check(provider_payment_id ~ '^[0-9]{1,24}$'),
 amount_minor bigint not null check(amount_minor>0),
 currency text not null check(currency='TRY'),
 direct_error_code text not null check(direct_error_code='10051'),
 report_payment_status smallint not null check(report_payment_status=0),
 transaction_dates date[] not null check(cardinality(transaction_dates) between 1 and 2),
 pages integer not null check(pages between 1 and 200),
 evidence_level text not null check(evidence_level='direct_failure_10051_report_unsigned'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table t100_private.t154_direct_charge_decline_evidence enable row level security;
revoke all on t100_private.t154_direct_charge_decline_evidence from public,anon,authenticated,service_role;

create function public.t154_close_reported_decline(p_intent_id uuid,p_operation_id text,p_evidence jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; o public.finance_iyzico_operations%rowtype;
 c public.t142_additional_cost_cases%rowtype; e t100_private.t154_direct_charge_decline_evidence%rowtype;
 v_amount bigint; v_pages integer; v_dates date[]; v_tx uuid;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 Sandbox disabled'; end if;
 -- Same lock order as finance_apply_iyzico_operation / t143_record_direct_charge_outcome.
 select * into i from public.finance_payment_intents where id=p_intent_id for update;
 select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id for update;
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 if i.id is null or o.id is null or c.id is null then raise exception 'T154 decline scope'; end if;
 select * into e from t100_private.t154_direct_charge_decline_evidence where operation_id=o.operation_id;
 if o.state='report_declined' and e.operation_id is not null then
  if p_evidence->>'conversationId' is distinct from e.conversation_id
    or p_evidence->>'providerPaymentId' is distinct from e.provider_payment_id
    or p_evidence->>'amountMinor' is distinct from e.amount_minor::text
  then raise exception 'T154 decline replay mismatch'; end if;
  return 'report_declined';
 end if;
 if i.provider<>'iyzico' or i.environment<>'sandbox' or i.purpose<>'additional'
   or i.status not in('pending_authorization','authorization_failed','requires_review') or i.captured_amount<>0 or i.refunded_amount<>0
   or o.operation<>'direct_charge' or o.state<>'unknown' or o.signature_verified or o.claim_token is not null
   or o.error_code is distinct from '10051' or o.payment_id is not null or o.payment_transaction_id is not null
   or o.provider<>'iyzico' or o.environment<>'sandbox' or o.currency<>'TRY' or o.amount<>i.amount
   or o.conversation_id is null or o.service_request_id<>i.service_request_id
   or c.decision<>'accepted' or c.additional_operation_id is distinct from o.operation_id
   or c.state not in('awaiting_additional_payment','additional_payment_unknown')
   or not exists(select 1 from public.t143_additional_payment_authorities a where a.case_id=c.id
     and a.intent_id=i.id and a.customer_id=c.customer_id and a.operation_id=o.operation_id)
   -- Contradicting or pending evidence on this intent keeps the attempt unknown.
   or exists(select 1 from public.finance_iyzico_operations x where x.intent_id=i.id
     and (x.state in('succeeded','in_flight') or x.operation_id<>o.operation_id and x.operation='direct_charge' and x.state='unknown'))
   or exists(select 1 from public.finance_transactions t where t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id)
 then raise exception 'T154 decline operation mismatch'; end if;
 if p_evidence->>'conversationId' is distinct from o.conversation_id
   or p_evidence->>'currency' is distinct from 'TRY'
   or p_evidence->>'paymentStatus' is distinct from '0'
   or p_evidence->>'directErrorCode' is distinct from '10051'
   or p_evidence->>'evidenceLevel' is distinct from 'direct_failure_10051_report_unsigned'
   or coalesce(p_evidence->>'providerPaymentId','') !~ '^[0-9]{1,24}$'
   or coalesce(p_evidence->>'amountMinor','') !~ '^[0-9]{1,15}$'
   or coalesce(p_evidence->>'pages','') !~ '^[0-9]{1,3}$'
   or jsonb_typeof(p_evidence->'transactionDates')<>'array'
 then raise exception 'T154 decline report identity mismatch'; end if;
 v_amount:=(p_evidence->>'amountMinor')::bigint; v_pages:=(p_evidence->>'pages')::integer;
 select array_agg(d::date order by d) into v_dates from jsonb_array_elements_text(p_evidence->'transactionDates') d
  where d ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
 if v_amount<>round(o.amount*100)::bigint or v_pages not between 1 and 200
   or coalesce(cardinality(v_dates),0) not between 1 and 2
   or cardinality(v_dates)<>jsonb_array_length(p_evidence->'transactionDates')
   or v_dates[1]<o.created_at::date-1 or v_dates[cardinality(v_dates)]>current_date+1
 then raise exception 'T154 decline report amount or date mismatch'; end if;
 insert into t100_private.t154_direct_charge_decline_evidence(operation_id,intent_id,service_request_id,conversation_id,
  provider_payment_id,amount_minor,currency,direct_error_code,report_payment_status,transaction_dates,pages,evidence_level)
 values(o.operation_id,i.id,i.service_request_id,o.conversation_id,p_evidence->>'providerPaymentId',v_amount,'TRY',
  '10051',0,v_dates,v_pages,'direct_failure_10051_report_unsigned');
 update public.finance_iyzico_operations set state='report_declined',retryable=false,revision=revision+1,
  updated_at=clock_timestamp() where id=o.id returning * into o;
 -- Same money effect as an applied signed decline: nothing was captured, the attempt failed.
 if i.status<>'authorization_failed' then
  update public.finance_payment_intents set status='authorization_failed' where id=i.id returning * into i;
 end if;
 insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,
  provider_reference,error_code,metadata)
 values(i.id,i.service_request_id,'capture','failed',0,i.currency,'iyzico:'||o.operation_id,null,'10051',
  jsonb_build_object('purpose','t143_direct_additional_charge','providerOperation','direct_charge','caseId',c.id,
   'jobId',c.job_id,'evidenceLevel','direct_failure_10051_report_unsigned','signatureVerified',false,
   'reportPaymentId',p_evidence->>'providerPaymentId')) returning id into v_tx;
 update public.t142_additional_cost_cases set state='additional_payment_failed',updated_at=clock_timestamp() where id=c.id;
 perform t100_private.t144_open_issue(c.service_request_id,c.initial_intent_id,'t143_initial_capture_refund_review',
  jsonb_build_object('caseId',c.id,'additionalIntentId',c.additional_intent_id,'additionalOperationId',o.operation_id,
   'additionalState','additional_payment_failed','evidenceLevel','direct_failure_10051_report_unsigned'));
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
  detail=detail||jsonb_build_object('resolvedBy','t154_report_verified_decline','operationId',o.operation_id)
  where status='open' and (intent_id=c.initial_intent_id and code='t144_direct_charge_unresolved'
   or intent_id=i.id and code in('iyzico_direct_charge_unknown','iyzico_direct_charge_persistence_failed'));
 insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
 values(c.service_request_id,c.job_id,'finance.t154_direct_charge_report_declined','additional_cost',c.additional_cost_id,
  jsonb_build_object('caseId',c.id,'operationId',o.operation_id,'transactionId',v_tx,'signatureVerified',false,
   'evidenceLevel','direct_failure_10051_report_unsigned'));
 return 'report_declined';
end $$;
revoke all on function public.t154_close_reported_decline(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.t154_close_reported_decline(uuid,text,jsonb) to service_role;

-- Accept the report-verified decline wherever a signed direct-charge decline re-opens an attempt.

CREATE OR REPLACE FUNCTION public.guard_finance_intent_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    and o.operation='direct_charge'and(o.state='declined'and o.signature_verified or o.state='report_declined')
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
end$function$;

CREATE OR REPLACE FUNCTION public.t143_authorize_additional_payment(p_intent_id uuid, p_customer_id uuid, p_operation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.t142_additional_cost_cases%rowtype;a public.t143_additional_payment_authorities%rowtype;
 v_last public.t143_additional_payment_authorities%rowtype;v_used integer;
begin
 perform t100_private.assert_actor(p_customer_id,'customer');
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 if c.id is null or c.customer_id is distinct from p_customer_id or c.decision<>'accepted'
  or not t100_private.t143_initial_capture_verified(c.id)
  or p_operation_id is null or p_operation_id!~'^[A-Za-z0-9:_-]{8,128}$'
 then raise exception 'T143 direct payment authority denied';end if;
 -- Idempotent replay of the same attempt (same server-derived operation id).
 select * into a from public.t143_additional_payment_authorities where case_id=c.id and operation_id=p_operation_id;
 if a.id is not null then
  if a.intent_id is distinct from p_intent_id or a.customer_id is distinct from p_customer_id then
   raise exception 'T143 payment authority conflict';end if;
  return jsonb_build_object('authorityId',a.id,'operationId',a.operation_id,'expiresAt',a.expires_at,'attempt',a.attempt_no);
 end if;
 select * into v_last from public.t143_additional_payment_authorities where case_id=c.id order by attempt_no desc limit 1;
 if v_last.id is null then
  if c.state<>'awaiting_additional_payment'then raise exception 'T143 direct payment authority denied';end if;
  insert into public.t143_additional_payment_authorities(case_id,intent_id,customer_id,operation_id,attempt_no)
  values(c.id,p_intent_id,p_customer_id,p_operation_id,1)returning * into a;
 else
  select count(*) into v_used from public.finance_iyzico_operations o where o.intent_id=p_intent_id and o.operation='direct_charge';
  if v_used>=3 or v_last.attempt_no>=3 then raise exception 'T154 additional payment attempt limit reached';end if;
  -- The previous attempt must have ended in a verified, applied decline, and nothing may be unresolved.
  if c.state<>'additional_payment_failed'
   or not exists(select 1 from public.finance_iyzico_operations o where o.intent_id=p_intent_id
    and o.operation_id=v_last.operation_id and o.operation='direct_charge'and(o.state='declined'and o.signature_verified or o.state='report_declined'))
   or not exists(select 1 from public.finance_transactions t where t.intent_id=p_intent_id
    and t.idempotency_key='iyzico:'||v_last.operation_id and t.status='failed')
   or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=p_intent_id
    and o.operation in('authorize','direct_charge')and not(o.state='declined'and o.signature_verified or o.operation='direct_charge'and o.state='report_declined'))
  then raise exception 'T143 payment authority conflict';end if;
  insert into public.t143_additional_payment_authorities(case_id,intent_id,customer_id,operation_id,attempt_no)
  values(c.id,p_intent_id,p_customer_id,p_operation_id,v_last.attempt_no+1)returning * into a;
  update public.t142_additional_cost_cases set state='awaiting_additional_payment',updated_at=clock_timestamp()where id=c.id;
  -- The earlier decline is no longer final: its refund review is superseded while a new attempt runs.
  update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp(),
   detail=detail||jsonb_build_object('resolvedBy','t154_g1_additional_payment_retry','attempt',a.attempt_no)
   where intent_id=c.initial_intent_id and code='t143_initial_capture_refund_review'and status='open'
    and detail->>'caseId'=c.id::text;
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(c.service_request_id,c.job_id,'additional_cost.direct_payment_retry_opened','additional_cost',c.additional_cost_id,
   jsonb_build_object('caseId',c.id,'attempt',a.attempt_no,'maxAttempts',3));
 end if;
 return jsonb_build_object('authorityId',a.id,'operationId',a.operation_id,'expiresAt',a.expires_at,'attempt',a.attempt_no);
end$function$;

CREATE OR REPLACE FUNCTION t100_private.pre_t145_claim(p_intent_id uuid, p_service_request_id uuid, p_customer_id uuid, p_job_id uuid, p_operation text, p_operation_id text, p_business_operation_key text, p_conversation_id text, p_fingerprint text, p_amount numeric, p_currency text, p_basket_id text, p_payment_id text, p_payment_transaction_id text, p_payment_conversation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.finance_payment_intents%rowtype;c public.t142_additional_cost_cases%rowtype;
 a public.t143_additional_payment_authorities%rowtype;o public.finance_iyzico_operations%rowtype;
 cfg public.finance_runtime_config%rowtype;v_token uuid:=gen_random_uuid();v_reason text;
begin
 select * into i from public.finance_payment_intents where id=p_intent_id for update;
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 if c.id is null then return t100_private.pre_t143_claim(p_intent_id,p_service_request_id,p_customer_id,p_job_id,p_operation,p_operation_id,p_business_operation_key,p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,p_payment_id,p_payment_transaction_id,p_payment_conversation_id);end if;
 if p_operation='authorize'then raise exception 'T143 additional PRE_AUTH is forbidden';end if;
 if p_operation<>'direct_charge'then
  return t100_private.pre_t143_claim(p_intent_id,p_service_request_id,p_customer_id,p_job_id,p_operation,p_operation_id,p_business_operation_key,p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,p_payment_id,p_payment_transaction_id,p_payment_conversation_id);
 end if;
 select * into o from public.finance_iyzico_operations where provider='iyzico'and environment='sandbox'and operation_id=p_operation_id;
 if found and o.intent_id=p_intent_id and o.operation='direct_charge'
  and o.business_operation_key=p_business_operation_key and o.conversation_id=p_conversation_id
  and o.fingerprint=p_fingerprint and o.amount=p_amount and o.currency=p_currency
 then return jsonb_build_object('kind','existing','record',public.finance_iyzico_operation_json(o));end if;
 select * into cfg from public.finance_runtime_config where id=1;
 select * into a from public.t143_additional_payment_authorities where case_id=c.id and operation_id=p_operation_id;
 if cfg.iyzico_sandbox_enabled is not true or cfg.gate_mode<>'test_only'or cfg.provider<>'iyzico'or cfg.environment<>'sandbox'
  or i.id is null or i.provider<>'iyzico'or i.environment<>'sandbox'or i.purpose<>'additional'
  or i.status not in('pending_authorization','authorization_failed','requires_review')
  or c.state<>'awaiting_additional_payment'or c.customer_id is distinct from p_customer_id
  or c.service_request_id is distinct from p_service_request_id or i.amount is distinct from p_amount
  or p_job_id is not null
  or i.currency is distinct from p_currency or p_currency<>'TRY'or p_basket_id is distinct from c.service_request_id::text
  or not exists(select 1 from public.finance_payment_intents initial_intent
    where initial_intent.id=c.initial_intent_id and initial_intent.purpose='initial'
      and initial_intent.service_request_id=c.service_request_id
      and initial_intent.customer_id=c.customer_id and initial_intent.quote_id=i.quote_id)
  or p_payment_id is not null or p_payment_transaction_id is not null or p_payment_conversation_id is not null
  or a.id is null or a.customer_id is distinct from p_customer_id or a.expires_at<=clock_timestamp()
  or not t100_private.t143_initial_capture_verified(c.id)
  or not exists(select 1 from public.users where id=p_customer_id and role='customer'and is_active and is_test)
 then raise exception 'T143 direct charge reservation mismatch';end if;
 -- T154 G1 / C06: an earlier direct charge on this intent blocks a new one unless it ended in a verified
 -- (signed) decline; a PRE_AUTH never coexists. At most three direct charges ever exist per additional intent.
 if exists(select 1 from public.finance_iyzico_operations x where x.intent_id=i.id
  and x.operation in('authorize','direct_charge')and x.operation_id<>p_operation_id
  and not(x.operation='direct_charge'and(x.state='declined'and x.signature_verified or x.state='report_declined')))
  or(select count(*)from public.finance_iyzico_operations x where x.intent_id=i.id and x.operation='direct_charge')>=3
 then raise exception 'T143 additional payment already reserved';end if;
 begin
  insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,job_id,operation,operation_id,
   business_operation_key,conversation_id,fingerprint,amount,currency,basket_id,claim_token,lease_expires_at)
  values(i.id,c.service_request_id,c.customer_id,null,'direct_charge',p_operation_id,p_business_operation_key,
   p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,v_token,clock_timestamp()+interval'5 minutes')
  returning * into o;
  update public.t142_additional_cost_cases set additional_operation_id=p_operation_id,
   additional_reserved_at=clock_timestamp(),updated_at=clock_timestamp()where id=c.id;
  return jsonb_build_object('kind','claimed','claimToken',v_token::text,'record',public.finance_iyzico_operation_json(o));
 exception when unique_violation then
  select * into o from public.finance_iyzico_operations where provider='iyzico'and environment='sandbox'and operation_id=p_operation_id;
  if found and o.operation='direct_charge'and o.business_operation_key=p_business_operation_key and o.fingerprint=p_fingerprint then
   return jsonb_build_object('kind','existing','record',public.finance_iyzico_operation_json(o));
  end if;
  if found then v_reason:='operation_id';else
   select * into o from public.finance_iyzico_operations where provider='iyzico'and environment='sandbox'and operation='direct_charge'and business_operation_key=p_business_operation_key;
   if found then v_reason:='business_operation';else
    select * into o from public.finance_iyzico_operations where provider='iyzico'and environment='sandbox'and conversation_id=p_conversation_id;v_reason:='conversation_id';
   end if;
  end if;
  if not found then raise exception 'T143 unique operation owner missing';end if;
  return jsonb_build_object('kind','conflict','reason',v_reason,'record',public.finance_iyzico_operation_json(o));
 end;
end$function$;

CREATE OR REPLACE FUNCTION t100_private.t154_g1_additional_attempts_exhausted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.state='additional_payment_failed'and old.state is distinct from new.state
  and(select count(*)from public.finance_iyzico_operations o where o.intent_id=new.additional_intent_id
   and o.operation='direct_charge'and(o.state='declined'and o.signature_verified or o.state='report_declined'))>=3
  and not exists(select 1 from public.operational_events e where e.service_request_id=new.service_request_id
   and e.event_type='additional_cost.direct_payment_attempts_exhausted'and e.entity_id=new.additional_cost_id)
 then
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(new.service_request_id,new.job_id,'additional_cost.direct_payment_attempts_exhausted','additional_cost',new.additional_cost_id,
   jsonb_build_object('caseId',new.id,'attempts',3,'mainServiceCancelled',false));
 end if;
 return null;
end$function$;
