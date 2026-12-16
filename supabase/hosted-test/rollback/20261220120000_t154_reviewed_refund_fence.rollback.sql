-- Never discard a live reservation or replay a previously processed request.
lock table public.t154_refund_decisions in access exclusive mode;
do $$ begin
 if exists(select from public.t154_refund_decisions where g7_full is not null)
 then raise exception 'G7 decisions exist. Keep fence and use forward repair.';end if;
end $$;
drop view public.t154_refund_status;
drop table public.t154_refund_checks;
drop function public.t154_review_step(text,uuid,uuid,jsonb);
drop function public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean);
drop index public.t154_legacy_complaint;
alter table public.t154_refund_decisions drop constraint t154_decision_balance,drop column g7_full,
 add constraint t154_refund_decisions_complaint_id_key unique(complaint_id);
create or replace view public.t154_adjustment_lines with (security_invoker=true) as
 select a.id,a.intent_id,a.assignment_id,a.original_entry,a.evidence,l.* from public.t154_marketplace_adjustments a
 cross join lateral (values
 ('debit',case a.kind when 'cancel_fee' then 'marketplace_provider_receivable'
  when 'provider_cost' then 'iyzico_fee_expense' else 'technician_payable' end,
  case when a.kind='refund' then a.technician_minor else a.total_minor end),
 ('debit',case when a.transfer_state='transferred' then 'platform_refund_expense' else 'platform_commission_revenue' end,case when a.kind='refund' then a.platform_minor else 0 end),
 ('credit',case a.kind when 'cancel_fee' then 'cancellation_revenue'
  else 'marketplace_provider_receivable' end,a.total_minor)
 ) l(direction,account,amount_minor) where l.amount_minor>0;
