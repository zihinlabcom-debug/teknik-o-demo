-- TEST Sandbox: one narrow recovery of a dispatched partial refund, corroborated
-- by complete reporting detail and daily REFUND pages. Reporting is unsigned.
alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check
 check ((state='in_flight' and claim_token is not null and error_code is null)
     or (state='unknown' and claim_token is null)
     or (state in ('succeeded','declined') and claim_token is null and signature_verified)
     or (state='report_verified' and operation in ('cancel','refund') and claim_token is null and not signature_verified));

create table t100_private.g13_refund_dual_evidence(
 decision_id uuid primary key references public.t154_refund_decisions(id),
 operation_id text not null unique,
 payment_id text not null,
 payment_transaction_id text not null,
 request_id uuid not null,
 refund_tx_id text not null unique check(refund_tx_id ~ '^[0-9]{1,24}$'),
 amount_minor bigint not null check(amount_minor>0),
 currency text not null check(currency='TRY'),
 transaction_date date not null,
 pages integer not null check(pages between 1 and 100),
 evidence_level text not null check(evidence_level='provider_report_dual_unsigned'),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(payment_id,refund_tx_id)
);
alter table t100_private.g13_refund_dual_evidence enable row level security;
revoke all on t100_private.g13_refund_dual_evidence from public,anon,authenticated,service_role;

create table t100_private.g13_refund_probe(
 decision_id uuid primary key references public.t154_refund_decisions(id),
 checked_at timestamptz not null
);
revoke all on t100_private.g13_refund_probe from public,anon,authenticated,service_role;

create function public.t154_claim_dual_refund_probe() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
  and environment='sandbox' and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then return null; end if;
 with eligible as (
  select d.id,d.intent_id,i.service_request_id,o.operation_id,o.payment_id,o.payment_transaction_id,
   d.amount_minor,r.refund_tx_id
  from public.t154_refund_decisions d join public.finance_payment_intents i on i.id=d.intent_id
  join public.finance_payout_assignments a on a.id=d.assignment_id
  join public.finance_payment_items it on it.id=a.item_id
  join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=t100_private.t154_refund_key(i.id,d.id)
  join t100_private.g10_refund_progress g on g.decision_id=d.id
  join t100_private.g12_refund_report r on r.decision_id=d.id
  left join t100_private.g13_refund_probe p on p.decision_id=d.id
  where d.amount_minor>0 and d.prior_minor=0 and d.g7_full=false
   and i.provider='iyzico' and i.environment='sandbox' and i.status='captured'
   and a.state='verified' and a.approved_at is null and it.approved_at is null
   and o.operation='refund' and o.state='in_flight' and g.dispatched_at is not null
   and r.state='reported_success' and not r.conflict
   and not exists(select 1 from t100_private.g13_refund_dual_evidence e where e.decision_id=d.id)
   and (p.checked_at is null or p.checked_at<clock_timestamp()-interval '15 minutes')
  order by d.created_at limit 1 for update of d skip locked
 ), claimed as (
  insert into t100_private.g13_refund_probe(decision_id,checked_at)
  select id,clock_timestamp() from eligible
  on conflict(decision_id) do update set checked_at=excluded.checked_at
  returning decision_id
 )
 select jsonb_build_object('decisionId',e.id,'paymentId',e.payment_id,
  'paymentTransactionId',e.payment_transaction_id,'requestId',e.service_request_id,
  'operationId',e.operation_id,'amountMinor',e.amount_minor)
 into result from eligible e join claimed c on c.decision_id=e.id;
 return result;
end $$;
revoke all on function public.t154_claim_dual_refund_probe() from public,anon,authenticated;
grant execute on function public.t154_claim_dual_refund_probe() to service_role;

create function public.t154_close_reported_refund(p_decision uuid,p_evidence jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare d public.t154_refund_decisions%rowtype; i public.finance_payment_intents%rowtype;
 o public.finance_iyzico_operations%rowtype; a public.finance_payout_assignments%rowtype;
 it public.finance_payment_items%rowtype; g t100_private.g10_refund_progress%rowtype;
 rr t100_private.g12_refund_report%rowtype; e t100_private.g13_refund_dual_evidence%rowtype;
 v_refund text; v_minor bigint; v_date date; v_pages integer; v_tx uuid; v_tech bigint;
begin
 if not exists(select 1 from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 Sandbox disabled'; end if;
 select * into strict d from public.t154_refund_decisions where id=p_decision;
 perform 1 from public.service_requests r join public.finance_payment_intents x on x.service_request_id=r.id
  where x.id=d.intent_id for update of r;
 select * into strict d from public.t154_refund_decisions where id=p_decision for update;
 select * into e from t100_private.g13_refund_dual_evidence where decision_id=d.id;
 if e.decision_id is not null then
  if p_evidence->>'refundTxId' is distinct from e.refund_tx_id
   or p_evidence->>'paymentId' is distinct from e.payment_id
   or p_evidence->>'paymentTransactionId' is distinct from e.payment_transaction_id
   or p_evidence->>'requestId' is distinct from e.request_id::text
   or p_evidence->>'operationId' is distinct from e.operation_id
   or p_evidence->>'amountMinor' is distinct from e.amount_minor::text
  then raise exception 'T154 refund replay mismatch'; end if;
  return 'booked';
 end if;
 select * into strict i from public.finance_payment_intents where id=d.intent_id for update;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 select * into strict it from public.finance_payment_items where id=a.item_id;
 select * into strict o from public.finance_iyzico_operations
  where intent_id=i.id and operation_id=t100_private.t154_refund_key(i.id,d.id) for update;
 select * into strict g from t100_private.g10_refund_progress where decision_id=d.id for update;
 select * into strict rr from t100_private.g12_refund_report where decision_id=d.id for update;
 if d.amount_minor<=0 or d.prior_minor<>0 or d.g7_full is distinct from false
   or d.allocation->>'decision' is distinct from 'deduct_technician'
   or i.provider<>'iyzico' or i.environment<>'sandbox' or i.purpose<>'initial'
   or i.status<>'captured' or i.refunded_amount<>0 or i.currency<>'TRY'
   or a.state<>'verified' or a.approved_at is not null or it.approved_at is not null
   or it.intent_id<>i.id or it.payment_id<>o.payment_id or it.payment_transaction_id<>o.payment_transaction_id
   or o.operation<>'refund' or o.state<>'in_flight' or o.signature_verified or o.claim_token is null
   or o.environment<>'sandbox' or o.provider<>'iyzico' or o.amount*100<>d.amount_minor or o.currency<>'TRY'
   or o.conversation_id is distinct from o.operation_id or o.service_request_id<>i.service_request_id
   or g.stage<>'dispatching' or not g.write_ahead or g.dispatched_at is null
   or g.share_before<>a.technician_minor or g.provider_state<>'share_target'
   or g.share_after<>(d.allocation->>'technicianMinor')::bigint
   or rr.state<>'reported_success' or rr.conflict or rr.operation_id<>o.operation_id
   or rr.refund_tx_id is null or rr.amount_minor<>d.amount_minor or rr.currency<>'TRY' or rr.refund_status<>'1'
   or exists(select 1 from t100_private.g10_repair_hold h where h.intent_id=i.id)
   or exists(select 1 from public.finance_chargeback_cases cb where cb.intent_id=i.id
      and cb.status in ('open','lost','evidence_submitted'))
   or exists(select 1 from public.t154_marketplace_adjustments j where j.decision_id=d.id)
   or exists(select 1 from public.finance_transactions t where t.idempotency_key='iyzico:'||o.operation_id)
   or not exists(select 1 from public.finance_iyzico_operations cap where cap.intent_id=i.id
      and cap.operation='capture' and cap.state='succeeded' and cap.signature_verified
      and cap.payment_id=o.payment_id and cap.payment_transaction_id=o.payment_transaction_id)
 then raise exception 'T154 refund recovery scope mismatch'; end if;
 v_refund:=p_evidence->>'refundTxId';
 if p_evidence->>'evidenceLevel' is distinct from 'provider_report_dual_unsigned'
   or p_evidence->>'paymentId' is distinct from o.payment_id
   or p_evidence->>'paymentTransactionId' is distinct from o.payment_transaction_id
   or p_evidence->>'requestId' is distinct from i.service_request_id::text
   or p_evidence->>'operationId' is distinct from o.operation_id
   or p_evidence->>'currency' is distinct from 'TRY'
   or v_refund is distinct from rr.refund_tx_id or v_refund !~ '^[0-9]{1,24}$'
   or p_evidence->>'amountMinor' !~ '^[0-9]{1,15}$'
   or p_evidence->>'pages' !~ '^[0-9]{1,3}$'
   or p_evidence->>'transactionDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 then raise exception 'T154 refund report identity mismatch'; end if;
 v_minor:=(p_evidence->>'amountMinor')::bigint;
 v_pages:=(p_evidence->>'pages')::integer;
 v_date:=(p_evidence->>'transactionDate')::date;
 if v_minor<>d.amount_minor or v_pages not between 1 and 100
   or v_date<o.created_at::date-1 or v_date>(clock_timestamp() at time zone 'Europe/Istanbul')::date
 then raise exception 'T154 refund report amount or day mismatch'; end if;
 v_tech:=a.technician_minor-g.share_after;
 if v_tech<>d.amount_minor or v_tech<0 or (d.allocation->>'platformMinor')::bigint<>a.platform_minor
 then raise exception 'T154 refund allocation mismatch'; end if;
 insert into t100_private.g13_refund_dual_evidence(decision_id,operation_id,payment_id,payment_transaction_id,
  request_id,refund_tx_id,amount_minor,currency,transaction_date,pages,evidence_level)
 values(d.id,o.operation_id,o.payment_id,o.payment_transaction_id,i.service_request_id,v_refund,v_minor,'TRY',
  v_date,v_pages,'provider_report_dual_unsigned');
 update public.finance_iyzico_operations set state='report_verified',claim_token=null,lease_expires_at=null,
  signature_verified=false,error_code=null,revision=revision+1,updated_at=clock_timestamp() where id=o.id;
 update public.finance_payment_intents set status='partially_refunded',refunded_amount=d.amount_minor/100.0,
  refunded_at=clock_timestamp() where id=i.id;
 insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,
  idempotency_key,provider_reference,metadata)
 values(i.id,i.service_request_id,'refund','succeeded',d.amount_minor/100.0,'TRY','iyzico:'||o.operation_id,
  o.payment_id,jsonb_build_object('evidenceLevel','provider_report_dual_unsigned','refundTxId',v_refund,
  'paymentTransactionId',o.payment_transaction_id,'transactionDate',v_date,'pages',v_pages)) returning id into v_tx;
 insert into public.finance_ledger_entries(transaction_id,intent_id,service_request_id,account,direction,amount,currency)
 values(v_tx,i.id,i.service_request_id,'service_settlement','debit',d.amount_minor/100.0,'TRY'),
       (v_tx,i.id,i.service_request_id,'provider_clearing','credit',d.amount_minor/100.0,'TRY');
 insert into public.t154_marketplace_adjustments(intent_id,assignment_id,technician_id,decision_id,kind,
  evidence,technician_minor,platform_minor,transfer_state,settlement_reference)
 values(i.id,a.id,a.technician_id,d.id,'refund',o.operation_id,v_tech,0,'not_approved',o.operation_id||'-report');
 update t100_private.g10_refund_progress set stage='booked',provider_outcome='report_verified',lock_reason=null,
  next_check_at=null,updated_at=clock_timestamp() where decision_id=d.id;
 update t100_private.g8_scope set deduction_checked=true where intent_id=i.id and enrolled_by='g10_auto';
 perform t100_private.g10_audit(d.id,'worker',null,'booked:dual_report',
  jsonb_build_object('refundTxId',v_refund,'evidenceLevel','provider_report_dual_unsigned'));
 insert into public.operational_events(service_request_id,event_type,entity_type,entity_id,payload)
 values(i.service_request_id,'finance.t154_refund_report_closed','refund_decision',d.id,
  jsonb_build_object('transactionId',v_tx,'refundTxId',v_refund,'signatureVerified',false));
 return 'booked';
end $$;
revoke all on function public.t154_close_reported_refund(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.t154_close_reported_refund(uuid,jsonb) to service_role;
