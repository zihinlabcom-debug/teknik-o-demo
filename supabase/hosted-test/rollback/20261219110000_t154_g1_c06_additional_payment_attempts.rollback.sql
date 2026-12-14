-- Rollback of 20261219110000_t154_g1_c06_additional_payment_attempts.
-- Refuses (raises) when any case already holds a second attempt: re-adding the one-authority-per-case uniqueness
-- would then be impossible without deleting immutable payment evidence, which this rollback never does.
begin;
do $$begin
 if exists(select 1 from public.t143_additional_payment_authorities where attempt_no>1)then
  raise exception 'C06 rollback refused: retry attempts exist (immutable evidence is kept)';end if;
end$$;
drop trigger t154_g1_additional_attempts_exhausted on public.t142_additional_cost_cases;
drop function t100_private.t154_g1_additional_attempts_exhausted();
CREATE OR REPLACE FUNCTION public.t143_authorize_additional_payment(p_intent_id uuid, p_customer_id uuid, p_operation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end$function$

;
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
end$function$

;
alter table public.t143_additional_payment_authorities
 drop constraint t154_g1_authority_case_attempt_uq,
 drop constraint t154_g1_authority_intent_attempt_uq,
 add constraint t143_additional_payment_authorities_case_id_key unique(case_id),
 add constraint t143_additional_payment_authorities_intent_id_key unique(intent_id);
alter table public.t143_additional_payment_authorities drop column attempt_no;
commit;
