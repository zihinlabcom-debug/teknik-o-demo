-- T154 G12 F08 (6.6): read-only provider REPORT evidence for an ambiguous refund.
-- iyzico has no signed refund inquiry: the signed POST /payment/detail answer does not change after a refund, and the
-- reporting API (GET /v2/reporting/payment/details) lists refunds without a response signature. A report row that
-- matches the refund's own conversation ID, payment, item, amount and currency is stored here as
-- "provider_report_unsigned" evidence. It never books, unlocks, releases, finalizes or resends anything: the refund
-- operation stays in_flight, the progress row keeps its stage and lock, and the admin sees the report next to the lock.
create table t100_private.g12_refund_report(
 decision_id uuid primary key references public.t154_refund_decisions,
 operation_id text not null,
 state text not null check(state in ('reported_success','reported_other','reported_mismatch','not_reported','unreadable')),
 refund_tx_id text check(refund_tx_id ~ '^[0-9]{1,24}$'),
 amount_minor bigint check(amount_minor>0),
 currency text check(currency ~ '^[A-Z]{3}$'),
 refund_status text check(length(refund_status)<=8),
 reported_at text check(length(reported_at)<=40),
 evidence_level text not null default 'provider_report_unsigned' check(evidence_level='provider_report_unsigned'),
 conflict boolean not null default false,
 reads integer not null default 1 check(reads>0),
 first_read_at timestamptz not null default clock_timestamp(),
 last_read_at timestamptz not null default clock_timestamp(),
 check((state in ('reported_success','reported_other','reported_mismatch'))=(refund_tx_id is not null and amount_minor is not null))
);
alter table t100_private.g12_refund_report enable row level security;
revoke all on t100_private.g12_refund_report from public,anon,authenticated,service_role;

create function public.t154_refund_report_evidence(p_decision uuid,p_input jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare d public.t154_refund_decisions; g t100_private.g10_refund_progress; o public.finance_iyzico_operations;
 prev t100_private.g12_refund_report; s text:=p_input->>'state'; op text; tx text; amt bigint; changed boolean;
begin
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico' and environment='sandbox' and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 sandbox disabled'; end if;
 select * into strict d from public.t154_refund_decisions where id=p_decision and amount_minor>0;
 select * into g from t100_private.g10_refund_progress where decision_id=d.id;
 op:=t100_private.t154_refund_key(d.intent_id,d.id);
 select * into o from public.finance_iyzico_operations where operation_id=op;
 -- Only a dispatched refund whose provider result is still unknown can collect report evidence.
 if g.decision_id is null or g.dispatched_at is null or o.id is null or o.operation<>'refund' or o.state<>'in_flight'
  or o.environment<>'sandbox' or p_input->>'operationId' is distinct from op
 then raise exception 'G12 report scope'; end if;
 if s is null or s not in ('reported_success','reported_other','reported_mismatch','not_reported','unreadable') then raise exception 'G12 report state'; end if;
 if s in ('reported_success','reported_other','reported_mismatch') then
  tx:=p_input->>'refundTxId';
  amt:=case when p_input->>'amountMinor' ~ '^[0-9]{1,15}$' then (p_input->>'amountMinor')::bigint end;
  if tx is null or tx !~ '^[0-9]{1,24}$' or amt is null or amt<=0 then raise exception 'G12 report row'; end if;
  -- The worker classifies; the database re-checks what it can see for a reported success.
  if s='reported_success' and (amt<>d.amount_minor or p_input->>'currency' is distinct from 'TRY' or p_input->>'refundStatus' is distinct from '1')
  then raise exception 'G12 report mismatch'; end if;
 end if;
 select * into prev from t100_private.g12_refund_report where decision_id=d.id for update;
 -- 'unreadable' never overwrites a row that was read: a failed read is not evidence either way.
 if prev.decision_id is not null and s='unreadable' then
  update t100_private.g12_refund_report set reads=reads+1,last_read_at=clock_timestamp() where decision_id=d.id;
  return prev.state;
 end if;
 changed:=prev.decision_id is not null and prev.state<>'unreadable' and (prev.state is distinct from s or prev.refund_tx_id is distinct from tx);
 insert into t100_private.g12_refund_report(decision_id,operation_id,state,refund_tx_id,amount_minor,currency,refund_status,reported_at)
 values(d.id,op,s,tx,amt,case when p_input->>'currency' ~ '^[A-Z]{3}$' then p_input->>'currency' end,
  left(p_input->>'refundStatus',8),left(p_input->>'reportedAt',40))
 on conflict(decision_id) do update set state=excluded.state,refund_tx_id=excluded.refund_tx_id,amount_minor=excluded.amount_minor,
  currency=excluded.currency,refund_status=excluded.refund_status,reported_at=excluded.reported_at,
  conflict=g12_refund_report.conflict or changed,reads=g12_refund_report.reads+1,last_read_at=clock_timestamp();
 -- One audit row per change of evidence; repeated identical reads only bump the counter.
 if prev.decision_id is null or prev.state is distinct from s or prev.refund_tx_id is distinct from tx then
  perform t100_private.g10_audit(d.id,'worker',null,'report:'||s,jsonb_build_object('level','provider_report_unsigned',
   'refundTxId',tx,'amountMinor',amt,'conflict',changed));
 end if;
 return s;
end $$;
revoke all on function public.t154_refund_report_evidence(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.t154_refund_report_evidence(uuid,jsonb) to service_role;

-- Recovery list: the same columns, plus the report evidence at the end. customer_refunded stays 'unknown' for an
-- unsigned report; safe_action is unchanged (recheck_only).
create or replace view public.t154_refund_recovery with (security_invoker=false) as
select i.service_request_id,d.intent_id,d.id decision_id,d.amount_minor,d.prior_minor,d.g7_full,
 a.technician_minor-coalesce((select sum(j.technician_minor) from public.t154_marketplace_adjustments j where j.intent_id=d.intent_id and j.kind='refund' and j.decision_id<>d.id),0) previous_share_minor,
 (d.allocation->>'technicianMinor')::bigint target_share_minor,
 g.share_after provider_share_minor,g.provider_state,
 coalesce(o.state,'not_created') provider_operation_state,
 case when o.state='succeeded' then 'yes' when o.state='declined' then 'no'
  when g.write_ahead and g.dispatched_at is null and (o.state is null or o.state='in_flight') then 'no'
  else 'unknown' end customer_refunded,
 g.stage,g.dispatched_at,g.last_checked_at,g.next_check_at,g.checks,
 coalesce(case when h.intent_id is not null then 'g9_repair_hold' end,g.lock_reason,
  case when g.decision_id is null and c.decision_id is not null and o.state='in_flight' then 'legacy_in_flight' end,
  case when g.decision_id is null and c.decision_id is not null and j.id is null and o.state='succeeded' then 'legacy_allocation_review' end) lock_reason,
 case when h.intent_id is not null then 'repair_plan_required'
  when g.stage='declined' and not g.share_restored then 'restore_share_review'
  when g.decision_id is not null and g.dispatched_at is not null and o.state='in_flight' then 'recheck_only'
  when g.decision_id is not null and not d.g7_full and t100_private.g10_partial_used(i.service_request_id,d.created_at,d.id) then 'second_partial_blocked'
  when g.decision_id is not null and g.dispatched_at is null and g.checks>=12 then 'retry_limit_review'
  when g.decision_id is not null and g.write_ahead and g.dispatched_at is null and (o.state is null or o.state='in_flight') then 'automatic_resume'
  when g.decision_id is not null and o.state='in_flight' then 'recheck_only'
  when g.decision_id is null and c.decision_id is not null then 'legacy_review'
  when o.state='succeeded' and j.id is null then 'automatic_booking'
  else 'none' end safe_action,
 d.created_at,
 rr.state report_state,rr.refund_tx_id report_refund_tx_id,rr.amount_minor report_amount_minor,rr.last_read_at report_read_at,rr.conflict report_conflict
from public.t154_refund_decisions d join public.finance_payment_intents i on i.id=d.intent_id
join public.finance_payout_assignments a on a.id=d.assignment_id
left join public.t154_refund_claims c on c.decision_id=d.id
left join t100_private.g10_refund_progress g on g.decision_id=d.id
left join t100_private.g10_repair_hold h on h.intent_id=d.intent_id
left join t100_private.g12_refund_report rr on rr.decision_id=d.id
left join public.t154_marketplace_adjustments j on j.decision_id=d.id
left join public.finance_iyzico_operations o on o.operation_id=t100_private.t154_refund_key(d.intent_id,d.id)
where d.amount_minor>0 and (j.id is null or h.intent_id is not null) and coalesce(g.stage,'')<>'booked'
 and not coalesce(g.stage='declined' and g.share_restored,false);
