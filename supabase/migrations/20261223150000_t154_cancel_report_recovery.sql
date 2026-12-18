-- TEST Sandbox: a distinct, unsigned two-report evidence state for pre-auth cancellations.
-- A signed provider response is never fabricated. One service-role transaction closes the
-- existing zero-fee finalization after the application has read every daily page.
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check
 check ((state='in_flight' and claim_token is not null and error_code is null)
     or (state='unknown' and claim_token is null)
     or (state in ('succeeded','declined') and claim_token is null and signature_verified)
     or (state='report_verified' and operation='cancel' and claim_token is null and not signature_verified));

create table t100_private.t154_cancel_report_evidence(
 finalization_id uuid primary key references public.t100_finalizations(id),
 operation_id text not null unique,
 payment_id text not null,
 request_id uuid not null,
 conversation_id text not null,
 refund_id text not null unique check(refund_id ~ '^[0-9]{1,24}$'),
 amount_minor bigint not null check(amount_minor>0),
 currency text not null check(currency='TRY'),
 transaction_date date not null,
 pages integer not null check(pages between 1 and 100),
 evidence_level text not null check(evidence_level='provider_report_dual_unsigned'),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(payment_id,refund_id)
);
alter table t100_private.t154_cancel_report_evidence enable row level security;
revoke all on t100_private.t154_cancel_report_evidence from public,anon,authenticated,service_role;

create function public.t154_close_reported_cancel(p_finalization uuid,p_evidence jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare f public.t100_finalizations%rowtype; o public.finance_iyzico_operations%rowtype;
 i public.finance_payment_intents%rowtype; e t100_private.t154_cancel_report_evidence%rowtype;
 v_refund text; v_payment text; v_conversation text; v_amount bigint; v_request uuid;
 v_date date; v_pages integer; v_tx uuid;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 Sandbox disabled'; end if;
 select service_request_id into v_request from public.t100_finalizations where id=p_finalization;
 perform 1 from public.service_requests where id=v_request for update;
 select * into strict f from public.t100_finalizations where id=p_finalization for update;
 select * into e from t100_private.t154_cancel_report_evidence where finalization_id=f.id;
 if f.state='verified' and e.finalization_id=f.id then
  if p_evidence->>'refundId' is distinct from e.refund_id
    or p_evidence->>'paymentId' is distinct from e.payment_id
    or p_evidence->>'conversationId' is distinct from e.conversation_id
    or p_evidence->>'requestId' is distinct from e.request_id::text
    or p_evidence->>'amountMinor' is distinct from e.amount_minor::text
    or p_evidence->>'evidenceLevel' is distinct from e.evidence_level
  then raise exception 'T154 report replay mismatch'; end if;
  return 'verified';
 end if;
 if f.state<>'unknown' or f.source<>'technician_unavailable' or f.action<>'cancel' or f.amount<>0
   or f.provider_operation_id is null or f.multi_payment
 then raise exception 'T154 cancel scope'; end if;
 select * into strict i from public.finance_payment_intents where id=f.intent_id for update;
 select * into strict o from public.finance_iyzico_operations where intent_id=i.id and operation_id=f.provider_operation_id for update;
 if i.provider<>'iyzico' or i.environment<>'sandbox' or i.purpose<>'initial'
   or i.status not in ('authorized','requires_review') or i.captured_amount<>0 or i.refunded_amount<>0
   or o.operation<>'cancel' or o.state<>'unknown' or o.signature_verified
   or o.environment<>'sandbox' or o.provider<>'iyzico' or o.currency<>'TRY'
   or o.payment_id is null or o.conversation_id is null or o.amount<>i.authorized_amount
   or o.service_request_id<>f.service_request_id or i.service_request_id<>f.service_request_id
   or exists(select 1 from public.service_jobs where service_request_id=f.service_request_id
       and status in ('assigned','in_progress','completed'))
 then raise exception 'T154 cancel operation mismatch'; end if;
 if not exists(select 1 from public.finance_iyzico_operations a where a.intent_id=i.id
   and a.operation='authorize' and a.state='succeeded' and a.signature_verified
   and a.payment_id=o.payment_id and a.amount=o.amount and a.currency='TRY')
 then raise exception 'T154 signed authorization missing'; end if;
 v_payment:=p_evidence->>'paymentId'; v_conversation:=p_evidence->>'conversationId';
 v_refund:=p_evidence->>'refundId';
 if p_evidence->>'requestId' is distinct from f.service_request_id::text
   or p_evidence->>'currency' is distinct from 'TRY'
   or p_evidence->>'evidenceLevel' is distinct from 'provider_report_dual_unsigned'
   or v_payment is distinct from o.payment_id or v_conversation is distinct from o.conversation_id
   or v_refund is null or v_refund !~ '^[0-9]{1,24}$'
   or p_evidence->>'amountMinor' !~ '^[0-9]{1,15}$'
   or p_evidence->>'pages' !~ '^[0-9]{1,3}$'
   or p_evidence->>'transactionDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 then raise exception 'T154 report identity mismatch'; end if;
 v_amount:=(p_evidence->>'amountMinor')::bigint;
 v_pages:=(p_evidence->>'pages')::integer;
 v_date:=(p_evidence->>'transactionDate')::date;
 if v_amount<>round(o.amount*100)::bigint or v_pages not between 1 and 100
   or v_date<o.created_at::date-1 or v_date>current_date
 then raise exception 'T154 report amount or date mismatch'; end if;
 insert into t100_private.t154_cancel_report_evidence(finalization_id,operation_id,payment_id,request_id,
  conversation_id,refund_id,amount_minor,currency,transaction_date,pages,evidence_level)
 values(f.id,o.operation_id,v_payment,f.service_request_id,v_conversation,v_refund,v_amount,'TRY',v_date,'provider_report_dual_unsigned');
 update public.finance_iyzico_operations set state='report_verified',signature_verified=false,
  error_code=null,revision=revision+1,updated_at=clock_timestamp() where id=o.id;
 update public.finance_payment_intents set status='voided',voided_at=clock_timestamp() where id=i.id;
 insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,
  idempotency_key,provider_reference,metadata)
 values(i.id,i.service_request_id,'void','succeeded',i.authorized_amount,'TRY','iyzico:'||o.operation_id,
  o.payment_id,jsonb_build_object('providerOperationId',o.operation_id,'evidenceLevel','provider_report_dual_unsigned',
   'refundId',v_refund,'transactionDate',v_date,'pages',v_pages)) returning id into v_tx;
 perform t100_private.commit_verified_finalization(f.id);
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp()
 where intent_id=i.id and code='iyzico_cancel_unknown' and status='open';
 insert into public.operational_events(service_request_id,event_type,entity_type,entity_id,payload)
 values(f.service_request_id,'finance.t154_cancel_report_closed','t100_finalization',f.id,
  jsonb_build_object('evidenceLevel','provider_report_dual_unsigned','refundId',v_refund,
   'transactionId',v_tx,'signatureVerified',false));
 return 'verified';
end $$;
revoke all on function public.t154_close_reported_cancel(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.t154_close_reported_cancel(uuid,jsonb) to service_role;
