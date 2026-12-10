begin;

-- T143 is forward-only. It preserves T142 rejected-cost decisions and replaces
-- only the accepted additional-cost PRE_AUTH with a customer-authorized sale.
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_operation_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_operation_check
 check(operation in('authorize','direct_charge','capture','cancel','refund','retrieve'));
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_provider_phase_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_provider_phase_check
 check(provider_phase is null or provider_phase in('AUTH','PRE_AUTH','POST_AUTH'));
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_reference_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_reference_check check(
 (operation in('authorize','direct_charge')and basket_id is not null)
 or(operation='capture'and basket_id is not null and payment_id is not null and job_id is not null)
 or(operation='cancel'and payment_id is not null)
 or(operation='refund'and payment_id is not null and payment_transaction_id is not null)
 or(operation='retrieve'and basket_id is not null and(payment_id is not null or payment_conversation_id is not null))
);

alter table public.t142_additional_cost_cases drop constraint t142_additional_cost_cases_state_check;
alter table public.t142_additional_cost_cases add constraint t142_additional_cost_cases_state_check check(state in(
 'pending_initial_capture','awaiting_additional_authorization','awaiting_additional_payment',
 'additional_payment_failed','additional_payment_unknown','awaiting_3ds','refund_review_required',
 'ready_to_continue','admin_review','pending_initial_cancel','pending_partial_capture',
 'resolved_customer_favour','resolved_partial_capture','unknown','requires_review'
));

create table public.t143_additional_payment_authorities(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null unique references public.t142_additional_cost_cases(id) on delete no action,
 intent_id uuid not null unique references public.finance_payment_intents(id) on delete no action,
 customer_id uuid not null references public.users(id) on delete no action,
 operation_id text not null unique check(operation_id~'^[A-Za-z0-9:_-]{8,128}$'),
 authorized_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default(clock_timestamp()+interval'15 minutes'),
 check(expires_at>authorized_at)
);
alter table public.t143_additional_payment_authorities enable row level security;
revoke all on public.t143_additional_payment_authorities from public,anon,authenticated,service_role;
grant select on public.t143_additional_payment_authorities to service_role;
create trigger t143_additional_payment_authority_immutable before update or delete
 on public.t143_additional_payment_authorities for each row
 execute function public.stage10_reject_immutable_mutation();

create function t100_private.t143_initial_capture_verified(p_case_id uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  where c.id=p_case_id and c.decision='accepted'and c.action_operation_id is not null
   and t100_private.t142_case_finance_evidence_verified(c.id,c.action_operation_id)
 )
$$;

create function t100_private.t143_direct_charge_verified(p_case_id uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  join public.t143_additional_payment_authorities a on a.case_id=c.id
  join public.finance_payment_intents i on i.id=c.additional_intent_id
  join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=a.operation_id
  join public.finance_transactions t on t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id
  where c.id=p_case_id and c.decision='accepted'and c.additional_operation_id=a.operation_id
   and o.operation='direct_charge'and o.state='succeeded'and o.signature_verified
   and o.provider_phase='AUTH'and o.amount=i.amount and o.currency=i.currency
   and o.payment_id=i.provider_reference and i.purpose='additional'and i.status='captured'
   and i.authorized_amount=i.amount and i.captured_amount=i.amount and i.refunded_amount=0
   and t.operation='capture'and t.status='succeeded'and t.amount=i.amount and t.currency=i.currency
   and not exists(select 1 from public.finance_iyzico_operations u where u.intent_id=i.id
    and u.operation in('direct_charge','capture','cancel','refund')and u.state in('in_flight','unknown'))
 )
$$;

-- The two signed payments are necessary but not sufficient: the case, job,
-- accepted quote, both intents and customer must all belong to one request.
-- This helper is private and cannot be invoked directly through the Data API.
create function t100_private.t143_finance_scope_verified(
 p_case_id uuid,p_request_id uuid,p_quote_id uuid
)returns boolean language sql stable security definer set search_path=''as $$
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
       and pending.state in('in_flight','unknown'))
 )
$$;

create function t100_private.t143_case_ready(p_case_id uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  join public.finance_payment_intents i on i.id=c.initial_intent_id
  where c.id=p_case_id and c.decision='accepted'
   and t100_private.t143_finance_scope_verified(c.id,c.service_request_id,i.quote_id)
   and t100_private.t143_initial_capture_verified(c.id)
   and t100_private.t143_direct_charge_verified(c.id)
 )
$$;

create function public.t143_authorize_additional_payment(
 p_intent_id uuid,p_customer_id uuid,p_operation_id text
)returns jsonb language plpgsql security definer set search_path=''as $$
declare c public.t142_additional_cost_cases%rowtype;a public.t143_additional_payment_authorities%rowtype;
begin
 perform t100_private.assert_actor(p_customer_id,'customer');
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 if c.id is null or c.customer_id is distinct from p_customer_id or c.decision<>'accepted'
  or c.state<>'awaiting_additional_payment'or not t100_private.t143_initial_capture_verified(c.id)
  or p_operation_id is null or p_operation_id!~'^[A-Za-z0-9:_-]{8,128}$'
 then raise exception 'T143 direct payment authority denied';end if;
 insert into public.t143_additional_payment_authorities(case_id,intent_id,customer_id,operation_id)
 values(c.id,p_intent_id,p_customer_id,p_operation_id)on conflict(case_id)do nothing returning * into a;
 if a.id is null then
  select * into a from public.t143_additional_payment_authorities where case_id=c.id;
  if a.intent_id is distinct from p_intent_id or a.customer_id is distinct from p_customer_id
   or a.operation_id is distinct from p_operation_id then raise exception 'T143 payment authority conflict';end if;
 end if;
 return jsonb_build_object('authorityId',a.id,'operationId',a.operation_id,'expiresAt',a.expires_at);
end$$;

-- A T142 initial capture used to hand off to an additional PRE_AUTH. Convert
-- that single transition to a direct-payment wait state without changing T142.
create function t100_private.t143_replace_additional_authorization_state()returns trigger
language plpgsql security definer set search_path=''as $$
begin
 if new.decision='accepted'and new.state='awaiting_additional_authorization'then
  update public.t142_additional_cost_cases set state=case when exists(
    select 1 from public.finance_iyzico_operations o where o.intent_id=new.additional_intent_id
     and o.operation<>'direct_charge')then'requires_review'else'awaiting_additional_payment'end,
   updated_at=clock_timestamp()
   where id=new.id and state='awaiting_additional_authorization';
 end if;return null;
end$$;
create trigger t143_replace_additional_authorization_state after insert or update of state
 on public.t142_additional_cost_cases for each row
 execute function t100_private.t143_replace_additional_authorization_state();
update public.t142_additional_cost_cases set state=case when exists(
  select 1 from public.finance_iyzico_operations o where o.intent_id=additional_intent_id
   and o.operation<>'direct_charge')then'requires_review'else'awaiting_additional_payment'end,
 updated_at=clock_timestamp()
 where decision='accepted'and state='awaiting_additional_authorization';

-- Provider admission: T143 additional intents categorically reject PRE_AUTH and
-- accept one exact direct charge only after explicit, unexpired customer authority.
alter function public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)
 set schema t100_private;
alter function t100_private.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)
 rename to pre_t143_claim;
create function public.finance_iyzico_claim_operation(
 p_intent_id uuid,p_service_request_id uuid,p_customer_id uuid,p_job_id uuid,p_operation text,p_operation_id text,
 p_business_operation_key text,p_conversation_id text,p_fingerprint text,p_amount numeric,p_currency text,p_basket_id text,
 p_payment_id text,p_payment_transaction_id text,p_payment_conversation_id text
)returns jsonb language plpgsql security definer set search_path=''as $$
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
 if exists(select 1 from public.finance_iyzico_operations x where x.intent_id=i.id
  and x.operation in('authorize','direct_charge')and x.operation_id<>p_operation_id)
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
end$$;

alter function public.finance_iyzico_finalize_operation(text,uuid,text,text,text,text,text,boolean,boolean,text)
 set schema t100_private;
alter function t100_private.finance_iyzico_finalize_operation(text,uuid,text,text,text,text,text,boolean,boolean,text)
 rename to pre_t143_finalize;
create function public.finance_iyzico_finalize_operation(
 p_operation_id text,p_claim_token uuid,p_outcome text,p_payment_id text,p_payment_transaction_id text,
 p_host_reference text,p_provider_phase text,p_signature_verified boolean,p_retryable boolean,p_error_code text
)returns jsonb language plpgsql security definer set search_path=''as $$
declare o public.finance_iyzico_operations%rowtype;
begin
 select * into o from public.finance_iyzico_operations where operation_id=p_operation_id for update;
 if o.operation is distinct from'direct_charge'then
  return t100_private.pre_t143_finalize(p_operation_id,p_claim_token,p_outcome,p_payment_id,p_payment_transaction_id,p_host_reference,p_provider_phase,p_signature_verified,p_retryable,p_error_code);
 end if;
 if o.state<>'in_flight'or o.claim_token is distinct from p_claim_token
  or p_outcome not in('succeeded','declined','unknown')or p_signature_verified is null or p_retryable is null
  or(p_outcome in('succeeded','declined')and not p_signature_verified)
  or(p_outcome='succeeded'and(p_provider_phase<>'AUTH'or p_payment_id is null or p_payment_transaction_id is null))
 then raise exception 'Invalid T143 direct charge result';end if;
 update public.finance_iyzico_operations set state=p_outcome,payment_id=coalesce(p_payment_id,payment_id),
  payment_transaction_id=coalesce(p_payment_transaction_id,payment_transaction_id),host_reference=p_host_reference,
  provider_phase=p_provider_phase,signature_verified=p_signature_verified,retryable=p_retryable,error_code=p_error_code,
  claim_token=null,revision=revision+1,updated_at=clock_timestamp()where id=o.id returning * into o;
 return public.finance_iyzico_operation_json(o);
end$$;

alter function public.finance_iyzico_resolve_unknown(text,integer,text,text)set schema t100_private;
alter function t100_private.finance_iyzico_resolve_unknown(text,integer,text,text)rename to pre_t143_resolve_unknown;
create function public.finance_iyzico_resolve_unknown(
 p_operation_id text,p_expected_revision integer,p_evidence_operation_id text,p_outcome text
)returns jsonb language plpgsql security definer set search_path=''as $$
declare o public.finance_iyzico_operations%rowtype;e public.finance_iyzico_operations%rowtype;
begin
 select * into o from public.finance_iyzico_operations where operation_id=p_operation_id for update;
 if o.operation is distinct from'direct_charge'then
  return t100_private.pre_t143_resolve_unknown(p_operation_id,p_expected_revision,p_evidence_operation_id,p_outcome);
 end if;
 select * into e from public.finance_iyzico_operations where operation_id=p_evidence_operation_id for update;
 if o.state<>'unknown'or o.revision<>p_expected_revision or e.operation<>'retrieve'
  or e.state not in('succeeded','declined')or not e.signature_verified or e.state<>p_outcome
  or e.intent_id<>o.intent_id or e.amount<>o.amount or e.currency<>o.currency
  or e.basket_id is distinct from o.basket_id or e.payment_conversation_id is distinct from o.conversation_id
  or(p_outcome='succeeded'and e.provider_phase<>'AUTH')
 then raise exception 'T143 direct charge evidence mismatch';end if;
 update public.finance_iyzico_operations set state=p_outcome,payment_id=coalesce(e.payment_id,payment_id),
  payment_transaction_id=coalesce(e.payment_transaction_id,payment_transaction_id),host_reference=e.host_reference,
  provider_phase=e.provider_phase,signature_verified=true,retryable=false,error_code=e.error_code,
  resolution_evidence_operation_id=p_evidence_operation_id,revision=revision+1,updated_at=clock_timestamp()
 where id=o.id returning * into o;
 return public.finance_iyzico_operation_json(o);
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
   where c.additional_intent_id=old.id and c.state='awaiting_additional_payment'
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

-- Permit the additional sale transaction before completion only when the exact
-- T143 authority and signed AUTH operation already exist.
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
   where c.additional_intent_id=new.intent_id and c.state='awaiting_additional_payment'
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

alter function public.finance_apply_iyzico_operation(uuid,text)set schema t100_private;
alter function t100_private.finance_apply_iyzico_operation(uuid,text)rename to pre_t143_apply;
create function public.finance_apply_iyzico_operation(p_intent_id uuid,p_operation_id text)returns jsonb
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
   or c.state<>'awaiting_additional_payment'or not t100_private.t143_initial_capture_verified(c.id)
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

create function public.t143_record_direct_charge_outcome(p_intent_id uuid,p_operation_id text,p_outcome text)returns text
language plpgsql security definer set search_path=''as $$
declare c public.t142_additional_cost_cases%rowtype;o public.finance_iyzico_operations%rowtype;v_state text;
begin
 select * into c from public.t142_additional_cost_cases where additional_intent_id=p_intent_id for update;
 select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id;
 if c.id is null or c.additional_operation_id is distinct from p_operation_id or o.operation<>'direct_charge'
  or p_outcome not in('succeeded','declined','unknown')then raise exception 'T143 direct charge outcome mismatch';end if;
 if p_outcome='succeeded'then
  if not t100_private.t143_case_ready(c.id)then raise exception 'T143 two verified captures required';end if;
  v_state:='ready_to_continue';
 elsif p_outcome='declined'then v_state:='additional_payment_failed';
 elsif o.error_code in('3ds_required','threeds_required')then v_state:='awaiting_3ds';
 else v_state:='additional_payment_unknown';end if;
 update public.t142_additional_cost_cases set state=v_state,updated_at=clock_timestamp()where id=c.id;
 if v_state<>'ready_to_continue'then
  insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,status,detail)
  select c.service_request_id,c.initial_intent_id,'t143_initial_capture_refund_review','open',
   jsonb_build_object('caseId',c.id,'additionalIntentId',c.additional_intent_id,'additionalOperationId',p_operation_id,'additionalState',v_state)
  where not exists(select 1 from public.finance_reconciliation_issues r where r.intent_id=c.initial_intent_id
   and r.code='t143_initial_capture_refund_review'and r.status='open');
  insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
  values(c.service_request_id,c.job_id,'additional_cost.direct_payment_review_required','additional_cost',c.additional_cost_id,
   jsonb_build_object('caseId',c.id,'state',v_state,'operationId',p_operation_id));
 end if;return v_state;
end$$;

-- Accepted cases pause work until both signed captures are present. Rejected
-- T142 decisions retain their existing pause semantics.
create or replace function t100_private.t142_guard_rejected_cost_work()returns trigger
language plpgsql security definer set search_path=''as $$
declare v_job_id uuid;
begin
 if tg_table_name='service_jobs'then v_job_id:=new.id;else v_job_id:=new.job_id;end if;
 if exists(select 1 from public.t142_additional_cost_cases c where c.job_id=v_job_id and(
  c.decision='rejected'and c.state in('admin_review','pending_initial_cancel','pending_partial_capture','unknown','requires_review')
  or c.decision='accepted'and(c.state<>'ready_to_continue'or not t100_private.t143_case_ready(c.id))))
 then raise exception 'T143 additional cost finance pauses service progress';end if;
 return new;
end$$;

alter function public.finance_assert_distribution_ready(uuid,uuid)set schema t100_private;
alter function t100_private.finance_assert_distribution_ready(uuid,uuid)rename to pre_t143_distribution_ready;
create function public.finance_assert_distribution_ready(p_request_id uuid,p_quote_id uuid)returns boolean
language plpgsql security definer set search_path=''as $$
declare c public.t142_additional_cost_cases%rowtype;
begin
 select * into c from public.t142_additional_cost_cases where service_request_id=p_request_id and decision='accepted' order by created_at desc limit 1;
 if c.id is null then return t100_private.pre_t143_distribution_ready(p_request_id,p_quote_id);end if;
 -- Never let a captured initial intent bypass the legacy quote/amount gate
 -- unless *every* accepted T143 case is ready and bound to this exact quote.
 if p_quote_id is null or exists(
  select 1 from public.t142_additional_cost_cases x
  where x.service_request_id=p_request_id and x.decision='accepted'
   and (x.state<>'ready_to_continue'
    or not t100_private.t143_finance_scope_verified(x.id,p_request_id,p_quote_id)
    or not t100_private.t143_case_ready(x.id))
 ) then raise exception 'Two verified T143 captures and matching finance scope required before distribution';end if;
 return true;
end$$;

revoke all on function public.t143_authorize_additional_payment(uuid,uuid,text),
 public.t143_record_direct_charge_outcome(uuid,text,text),
 public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text),
 public.finance_iyzico_finalize_operation(text,uuid,text,text,text,text,text,boolean,boolean,text),
 public.finance_iyzico_resolve_unknown(text,integer,text,text),
 public.finance_apply_iyzico_operation(uuid,text),public.finance_assert_distribution_ready(uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.t143_authorize_additional_payment(uuid,uuid,text),
 public.t143_record_direct_charge_outcome(uuid,text,text),
 public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text),
 public.finance_iyzico_finalize_operation(text,uuid,text,text,text,text,text,boolean,boolean,text),
 public.finance_iyzico_resolve_unknown(text,integer,text,text),
 public.finance_apply_iyzico_operation(uuid,text),public.finance_assert_distribution_ready(uuid,uuid)
 to service_role;
revoke all on all functions in schema t100_private from public,anon,authenticated,service_role;

commit;
