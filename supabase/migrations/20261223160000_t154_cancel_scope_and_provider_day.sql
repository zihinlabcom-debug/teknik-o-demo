-- TEST-only read scope for the unknown cancel: a single service-role RPC avoids
-- public REST policies and binds both reporting views to the signed PRE_AUTH.
create function public.t154_cancel_report_scope(p_finalization uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f public.t100_finalizations%rowtype; i public.finance_payment_intents%rowtype;
 o public.finance_iyzico_operations%rowtype; a public.finance_iyzico_operations%rowtype;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 Sandbox disabled'; end if;
 select * into strict f from public.t100_finalizations where id=p_finalization;
 select * into strict i from public.finance_payment_intents where id=f.intent_id;
 select * into strict o from public.finance_iyzico_operations
  where intent_id=i.id and operation_id=f.provider_operation_id;
 select * into strict a from public.finance_iyzico_operations
  where intent_id=i.id and operation='authorize' and state='succeeded' and signature_verified
   and payment_id=o.payment_id;
 if f.state<>'unknown' or f.source<>'technician_unavailable' or f.action<>'cancel' or f.amount<>0
   or i.provider<>'iyzico' or i.environment<>'sandbox' or i.purpose<>'initial'
   or i.service_request_id<>f.service_request_id or i.captured_amount<>0 or i.refunded_amount<>0
   or o.operation<>'cancel' or o.state<>'unknown' or o.signature_verified or o.environment<>'sandbox'
   or o.provider<>'iyzico' or o.currency<>'TRY' or o.amount<>i.authorized_amount
   or o.service_request_id<>f.service_request_id or o.payment_id is null or o.conversation_id is null
   or a.amount<>o.amount or a.currency<>'TRY' or a.conversation_id is null
 then raise exception 'T154 cancel report scope mismatch'; end if;
 return jsonb_build_object('paymentId',o.payment_id,'requestId',f.service_request_id,
  'authorizationConversationId',a.conversation_id,'conversationId',o.conversation_id,
  'amountMinor',round(o.amount*100)::bigint,'currency','TRY');
end $$;
revoke all on function public.t154_cancel_report_scope(uuid) from public,anon,authenticated;
grant execute on function public.t154_cancel_report_scope(uuid) to service_role;

-- Sandbox reporting's 2026-12-18 23:13:04Z for cancel 39445026 equals
-- the TEST DB's 20:13:04 UTC / 23:13:04 Istanbul. The provider's report day
-- is therefore compared to Istanbul's current date, not PostgreSQL's UTC day.
do $$
declare definition text;
begin
 select pg_get_functiondef('public.t154_close_reported_cancel(uuid,jsonb)'::regprocedure) into definition;
 if definition is null or position('v_date>current_date' in definition)=0
   or position('Europe/Istanbul' in definition)>0
 then raise exception 'T154 cancel date guard source mismatch'; end if;
 execute replace(definition,'v_date>current_date',
  'v_date>(clock_timestamp() at time zone ''Europe/Istanbul'')::date');
end $$;
