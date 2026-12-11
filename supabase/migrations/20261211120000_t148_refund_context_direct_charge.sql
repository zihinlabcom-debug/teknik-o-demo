-- T148 / B5: refunds of directly charged additional costs.
--
-- finance_iyzico_refund_context only looked for a succeeded, signed 'authorize' operation to find
-- the iyzico paymentTransactionId. Additional costs are paid with a one-step AUTH
-- ('direct_charge', purpose 'additional'), so their refund context always failed with
-- "Verified iyzico transaction reference required" and the T103 refund part stayed 'unknown'.
--
-- The new body keeps every existing rule (sandbox gate, intent ownership, test customer,
-- captured/partially_refunded status, FOR SHARE lock, remaining = captured - refunded > 0) and
-- selects the transaction reference only from the money-taking operation of THIS intent:
--   * 'authorize' (PRE_AUTH, legacy behaviour unchanged), or
--   * 'direct_charge' with provider_phase 'AUTH', only for purpose 'additional';
-- and additionally requires that operation to
--   * belong to the same intent, customer and service request,
--   * be succeeded, signature-verified and carry a transaction reference,
--   * carry the intent's provider payment id (provider_reference),
--   * cover the captured amount (operation amount >= captured_amount),
--   * be the only candidate reference of the intent (ambiguity fails closed), and
--   * use a transaction reference no other intent's charge/authorization uses.
--
-- Forward-only: earlier migrations, including T147, are not edited. The function stays VOLATILE
-- (T147), SECURITY DEFINER with an empty search_path, owned by the same role, service-role only.

do $$
begin
  if to_regprocedure('public.finance_iyzico_refund_context(uuid,uuid)') is null then
    raise exception 'T148: finance_iyzico_refund_context(uuid,uuid) prerequisite is missing';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='finance_iyzico_refund_context' and p.prokind='f'
      and p.prosecdef and p.provolatile='v' and p.proconfig @> array['search_path=""']
      and pg_get_function_identity_arguments(p.oid)='p_intent_id uuid, p_customer_id uuid'
      and p.prorettype='jsonb'::regtype
  ) then
    raise exception 'T148: finance_iyzico_refund_context contract mismatch (T147 must be applied first)';
  end if;
end
$$;

create or replace function public.finance_iyzico_refund_context(p_intent_id uuid, p_customer_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_config public.finance_runtime_config%rowtype;
  v_intent public.finance_payment_intents%rowtype;
  v_reference text;
  v_candidates integer;
  v_remaining numeric;
begin
  select * into v_config from public.finance_runtime_config where id=1;
  if not found or not v_config.iyzico_sandbox_enabled
     or v_config.gate_mode<>'test_only' or v_config.provider<>'iyzico'
     or v_config.environment<>'sandbox' then
    raise exception 'Iyzico Sandbox integration is disabled';
  end if;

  select * into v_intent from public.finance_payment_intents
  where id=p_intent_id and customer_id=p_customer_id and provider='iyzico'
    and environment='sandbox' and purpose in ('initial','additional') for share;
  if not found or v_intent.status not in ('captured','partially_refunded')
     or not exists(select 1 from public.users where id=p_customer_id
       and role='customer' and is_active and is_test) then
    raise exception 'Refundable iyzico Sandbox intent not found';
  end if;

  -- The money-taking operation of this intent: legacy PRE_AUTH authorization, or the one-step
  -- AUTH direct charge of an additional cost.
  select count(distinct o.payment_transaction_id), min(o.payment_transaction_id)
    into v_candidates, v_reference
  from public.finance_iyzico_operations o
  where o.intent_id=v_intent.id
    and o.customer_id=v_intent.customer_id
    and o.service_request_id=v_intent.service_request_id
    and o.provider='iyzico' and o.environment='sandbox'
    and o.state='succeeded' and o.signature_verified
    and o.payment_transaction_id is not null
    and v_intent.provider_reference is not null
    and o.payment_id=v_intent.provider_reference
    and o.currency=v_intent.currency
    and o.amount>=v_intent.captured_amount
    and (o.operation='authorize'
         or (o.operation='direct_charge' and o.provider_phase='AUTH' and v_intent.purpose='additional'));
  if v_candidates=0 then raise exception 'Verified iyzico transaction reference required'; end if;
  if v_candidates>1 then raise exception 'Ambiguous iyzico transaction reference'; end if;

  if exists(select 1 from public.finance_iyzico_operations o
            where o.payment_transaction_id=v_reference
              and o.operation in ('authorize','direct_charge')
              and o.intent_id<>v_intent.id) then
    raise exception 'iyzico transaction reference belongs to another intent';
  end if;

  v_remaining:=v_intent.captured_amount-v_intent.refunded_amount;
  if v_remaining<=0 then raise exception 'No refundable iyzico balance'; end if;
  return jsonb_build_object('remainingAmount',v_remaining::text,'paymentTransactionId',v_reference);
end
$$;

revoke all on function public.finance_iyzico_refund_context(uuid,uuid) from public, anon, authenticated;
grant execute on function public.finance_iyzico_refund_context(uuid,uuid) to service_role;

comment on function public.finance_iyzico_refund_context(uuid,uuid) is
  'T148: refund context for a captured iyzico Sandbox intent. Transaction reference comes only from this intent''s own signed, succeeded authorize (PRE_AUTH) or additional-cost direct_charge (AUTH); must stay VOLATILE (FOR SHARE).';

do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='finance_iyzico_refund_context'
      and p.provolatile='v' and p.prosecdef and p.proconfig @> array['search_path=""']
  ) then
    raise exception 'T148: finance_iyzico_refund_context lost VOLATILE/SECURITY DEFINER/search_path';
  end if;
  if has_function_privilege('anon','public.finance_iyzico_refund_context(uuid,uuid)','execute')
     or has_function_privilege('authenticated','public.finance_iyzico_refund_context(uuid,uuid)','execute') then
    raise exception 'T148: finance_iyzico_refund_context is executable by a client role';
  end if;
end
$$;
