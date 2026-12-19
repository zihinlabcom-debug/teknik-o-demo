-- T154 (kalan işler §5): iyzico's reporting detail lists, per refund, the proportional commission it gives back
-- (refunds[].iyziCommissionRateAmount, sub-kuruş precision, e.g. 17.4499999977664). The refund rows never carry a
-- fixed-fee field: founder decision — the 0,25 TL fixed transaction fee stays an unrefunded expense; no receivable.
--
-- The value is stored here exactly as reported (raw text + exact numeric), keyed by our refund operation id
-- (= the report's refundConversationId) and by payment + refundTxId. It is unsigned reporting evidence:
-- settlement_state stays 'reported'. Nothing here posts a ledger entry, creates income or a receivable, or changes a
-- payout; a final amount needs the provider settlement/invoice, which this TEST access does not expose.
create table t100_private.g13_refund_commission(
 refund_operation_id text primary key,
 intent_id uuid not null references public.finance_payment_intents(id),
 payment_id text not null check(payment_id ~ '^[0-9]{1,24}$'),
 payment_transaction_id text not null check(payment_transaction_id ~ '^[0-9]{1,24}$'),
 refund_tx_id text not null check(refund_tx_id ~ '^[0-9]{1,24}$'),
 refund_minor bigint not null check(refund_minor>0),
 rate_raw text not null check(rate_raw ~ '^[0-9]{1,12}(\.[0-9]{1,20})?$'),
 rate numeric not null check(rate>=0),
 initial_rate_raw text not null check(initial_rate_raw ~ '^[0-9]{1,12}(\.[0-9]{1,20})?$'),
 initial_fixed_raw text not null check(initial_fixed_raw ~ '^[0-9]{1,12}(\.[0-9]{1,20})?$'),
 fixed_fee_refunded boolean not null default false check(not fixed_fee_refunded),
 evidence_level text not null check(evidence_level='provider_report_unsigned'),
 settlement_state text not null default 'reported' check(settlement_state='reported'),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(payment_id,refund_tx_id),
 check(rate<=initial_rate_raw::numeric)
);
create table t100_private.g13_refund_commission_probe(
 intent_id uuid primary key references public.finance_payment_intents(id),
 checked_at timestamptz not null
);
revoke all on t100_private.g13_refund_commission,t100_private.g13_refund_commission_probe from public,anon,authenticated,service_role;

-- Intents of TEST customers with a settled refund (signed, or dual-report verified) that has no commission row yet.
-- Claimed at most once an hour so a failing read never loops.
create function public.t154_refund_commission_due(p_limit integer default 1) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_limit not between 1 and 5 then raise exception 'Invalid refund commission limit'; end if;
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico'
   and environment='sandbox' and gate_mode='test_only' and iyzico_sandbox_enabled) then return '[]'::jsonb; end if;
 with eligible as (
  select i.id,i.provider_reference,min(o.payment_transaction_id) ptx
  from public.finance_payment_intents i
  join public.users u on u.id=i.customer_id and u.is_test
  join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation='refund'
   and (o.state='succeeded' and o.signature_verified or o.state='report_verified')
  left join t100_private.g13_refund_commission_probe p on p.intent_id=i.id
  where i.provider='iyzico' and i.environment='sandbox' and i.refunded_amount>0 and i.provider_reference ~ '^[0-9]{1,24}$'
   and (p.checked_at is null or p.checked_at<clock_timestamp()-interval '1 hour')
  group by i.id,i.provider_reference
  having count(distinct o.payment_transaction_id)=1 and min(o.payment_transaction_id) ~ '^[0-9]{1,24}$'
   and bool_or(not exists(select from t100_private.g13_refund_commission c where c.refund_operation_id=o.operation_id))
  order by min(o.created_at) limit p_limit
 ), claimed as (
  insert into t100_private.g13_refund_commission_probe(intent_id,checked_at) select id,clock_timestamp() from eligible
  on conflict(intent_id) do update set checked_at=excluded.checked_at returning intent_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('intentId',e.id,'paymentId',e.provider_reference,'paymentTransactionId',e.ptx)),'[]'::jsonb)
 into result from eligible e join claimed c on c.intent_id=e.id;
 return result;
end $$;

-- p_report: {paymentId, paymentTransactionId, initialRate, initialFixed,
--            refunds:[{operationId, refundTxId, amountMinor, rate, fixed, status, currency}]}
create function public.t154_record_refund_commissions(p_intent uuid,p_report jsonb) returns jsonb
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
   and x.operation_id=r->>'operationId';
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
  select * into c from t100_private.g13_refund_commission where refund_operation_id=r->>'operationId'
     or (payment_id=i.provider_reference and refund_tx_id=r->>'refundTxId');
  if c.refund_operation_id is not null then
   if c.refund_operation_id<>r->>'operationId' or c.refund_tx_id<>r->>'refundTxId' or c.rate_raw<>r->>'rate'
      or c.initial_rate_raw<>p_report->>'initialRate' then raise exception 'T154 refund commission changed'; end if;
   kept:=kept+1; continue;
  end if;
  insert into t100_private.g13_refund_commission(refund_operation_id,intent_id,payment_id,payment_transaction_id,refund_tx_id,
   refund_minor,rate_raw,rate,initial_rate_raw,initial_fixed_raw,evidence_level)
  values(r->>'operationId',i.id,i.provider_reference,p_report->>'paymentTransactionId',r->>'refundTxId',
   (r->>'amountMinor')::bigint,r->>'rate',(r->>'rate')::numeric,p_report->>'initialRate',p_report->>'initialFixed','provider_report_unsigned');
  added:=added+1;
 end loop;
 return jsonb_build_object('recorded',added,'existing',kept);
end $$;

-- Read model: what iyzico kept on this intent, as reported. Not a settlement and not a ledger posting.
create function public.t154_refund_commission_summary(p_intent uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('intentId',p_intent,'initialRate',min(initial_rate_raw),'fixedFee',min(initial_fixed_raw),
  'fixedFeeRefunded',false,'reportedReturnedRate',sum(rate)::text,
  'netRateCost',(min(initial_rate_raw)::numeric-sum(rate))::text,
  'netCost',(min(initial_rate_raw)::numeric-sum(rate)+min(initial_fixed_raw)::numeric)::text,
  'refunds',count(*),'evidenceLevel','provider_report_unsigned','settlementState','reported')
 from t100_private.g13_refund_commission where intent_id=p_intent having count(*)>0
$$;
revoke all on function public.t154_refund_commission_due(integer),public.t154_record_refund_commissions(uuid,jsonb),
 public.t154_refund_commission_summary(uuid) from public,anon,authenticated;
grant execute on function public.t154_refund_commission_due(integer),public.t154_record_refund_commissions(uuid,jsonb),
 public.t154_refund_commission_summary(uuid) to service_role;
do $own$ declare owner text:=(select proowner::regrole::text from pg_proc where oid='public.t154_refund_recovery_recheck(uuid,uuid)'::regprocedure);
begin
 execute format('alter table t100_private.g13_refund_commission owner to %I',owner);
 execute format('alter table t100_private.g13_refund_commission_probe owner to %I',owner);
 execute format('alter function public.t154_refund_commission_due(integer) owner to %I',owner);
 execute format('alter function public.t154_record_refund_commissions(uuid,jsonb) owner to %I',owner);
 execute format('alter function public.t154_refund_commission_summary(uuid) owner to %I',owner);
end $own$;
