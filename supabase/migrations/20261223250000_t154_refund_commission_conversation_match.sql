-- T154 kalan işler §5 fix: iyzico echoes our refund conversationId as refundConversationId, not our operation id.
-- Older refunds (T149 path) use different values for the two, so their commission rows were refused as unmatched.
-- The match now uses the conversation id; the stored key stays our own operation id. Every other check is unchanged.
create or replace function public.t154_record_refund_commissions(p_intent uuid,p_report jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents; o public.finance_iyzico_operations; r jsonb; c t100_private.g13_refund_commission;
 dec constant text:='^[0-9]{1,12}(\.[0-9]{1,20})?$'; total numeric:=0; added integer:=0; kept integer:=0;
begin
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled) then raise exception 'T154 Sandbox disabled'; end if;
 select * into i from public.finance_payment_intents where id=p_intent for update;
 if i.id is null or i.provider<>'iyzico' or i.environment<>'sandbox' or i.currency<>'TRY'
    or p_report->>'paymentId' is distinct from i.provider_reference
    or coalesce(p_report->>'paymentTransactionId','') !~ '^[0-9]{1,24}$'
    or coalesce(p_report->>'initialRate','') !~ dec or coalesce(p_report->>'initialFixed','') !~ dec
    or jsonb_typeof(p_report->'refunds') is distinct from 'array' or jsonb_array_length(p_report->'refunds') not between 1 and 10
 then raise exception 'T154 refund commission scope'; end if;
 for r in select value from jsonb_array_elements(p_report->'refunds') loop
  if coalesce(r->>'rate','') !~ dec or coalesce(r->>'refundTxId','') !~ '^[0-9]{1,24}$'
     or coalesce(r->>'amountMinor','') !~ '^[0-9]{1,15}$' or r->>'status' is distinct from '1' or r->>'currency' is distinct from 'TRY'
  then raise exception 'T154 refund commission row'; end if;
  -- Founder decision: the fixed fee is never refunded. A report saying otherwise is a contradiction to review.
  if r->>'fixed' is not null and (r->>'fixed' !~ dec or (r->>'fixed')::numeric<>0) then
   raise exception 'T154 fixed fee refund reported'; end if;
  select * into o from public.finance_iyzico_operations x where x.intent_id=i.id and x.operation='refund'
   and x.conversation_id=r->>'operationId';
  if o.id is null or not (o.state='succeeded' and o.signature_verified or o.state='report_verified')
     or o.payment_id is distinct from i.provider_reference or o.payment_transaction_id is distinct from p_report->>'paymentTransactionId'
     or round(o.amount*100)::bigint<>(r->>'amountMinor')::bigint
  then raise exception 'T154 refund commission unmatched'; end if;
  if o.state='report_verified' and exists(select from public.finance_transactions t where t.intent_id=i.id
     and t.idempotency_key='iyzico:'||o.operation_id and t.metadata->>'refundTxId' is distinct from r->>'refundTxId')
  then raise exception 'T154 refund commission unmatched'; end if;
  total:=total+(r->>'rate')::numeric;
 end loop;
 if total>(p_report->>'initialRate')::numeric then raise exception 'T154 refunded commission exceeds the deduction'; end if;
 for r in select value from jsonb_array_elements(p_report->'refunds') loop
  select * into o from public.finance_iyzico_operations x where x.intent_id=i.id and x.operation='refund'
   and x.conversation_id=r->>'operationId';
  select * into c from t100_private.g13_refund_commission where refund_operation_id=o.operation_id
     or (payment_id=i.provider_reference and refund_tx_id=r->>'refundTxId');
  if c.refund_operation_id is not null then
   if c.refund_operation_id<>o.operation_id or c.refund_tx_id<>r->>'refundTxId' or c.rate_raw<>r->>'rate'
      or c.initial_rate_raw<>p_report->>'initialRate' then raise exception 'T154 refund commission changed'; end if;
   kept:=kept+1; continue;
  end if;
  insert into t100_private.g13_refund_commission(refund_operation_id,intent_id,payment_id,payment_transaction_id,refund_tx_id,
   refund_minor,rate_raw,rate,initial_rate_raw,initial_fixed_raw,evidence_level)
  values(o.operation_id,i.id,i.provider_reference,p_report->>'paymentTransactionId',r->>'refundTxId',
   (r->>'amountMinor')::bigint,r->>'rate',(r->>'rate')::numeric,p_report->>'initialRate',p_report->>'initialFixed','provider_report_unsigned');
  added:=added+1;
 end loop;
 return jsonb_build_object('recorded',added,'existing',kept);
end $$;
