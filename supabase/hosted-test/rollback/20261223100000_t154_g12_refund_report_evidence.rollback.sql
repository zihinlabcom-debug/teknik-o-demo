-- Rollback of T154 G12 refund report evidence. Restores the G10 recovery view (columns are dropped from its end).
drop view public.t154_refund_recovery;
create view public.t154_refund_recovery with (security_invoker=false) as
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
 d.created_at
from public.t154_refund_decisions d join public.finance_payment_intents i on i.id=d.intent_id
join public.finance_payout_assignments a on a.id=d.assignment_id
left join public.t154_refund_claims c on c.decision_id=d.id
left join t100_private.g10_refund_progress g on g.decision_id=d.id
left join t100_private.g10_repair_hold h on h.intent_id=d.intent_id
left join public.t154_marketplace_adjustments j on j.decision_id=d.id
left join public.finance_iyzico_operations o on o.operation_id=t100_private.t154_refund_key(d.intent_id,d.id)
where d.amount_minor>0 and (j.id is null or h.intent_id is not null) and coalesce(g.stage,'')<>'booked'
 and not coalesce(g.stage='declined' and g.share_restored,false);
revoke all on public.t154_refund_recovery from public,anon,authenticated;
grant select on public.t154_refund_recovery to service_role;
drop function public.t154_refund_report_evidence(uuid,jsonb);
drop table t100_private.g12_refund_report;
