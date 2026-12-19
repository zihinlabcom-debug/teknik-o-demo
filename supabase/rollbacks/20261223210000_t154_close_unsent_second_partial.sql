-- Rollback of 20261223210000_t154_close_unsent_second_partial. Refuses while any closure exists: a closed, never-sent
-- refund is a real admin decision with an audit trail and must not silently return to in_flight.
do $$ begin
 if exists(select 1 from t100_private.g13_unsent_closure) or exists(select 1 from public.finance_iyzico_operations where state='not_sent')
 then raise exception 'T154 unsent closures exist; rollback refused'; end if;
end $$;

drop function public.t154_close_unsent_second_partial(uuid,uuid,text);
drop trigger guard_not_sent on public.finance_iyzico_operations;
drop function t100_private.g13_guard_not_sent();

alter table public.finance_iyzico_operations drop constraint finance_iyzico_operations_state_check;
alter table public.finance_iyzico_operations add constraint finance_iyzico_operations_state_check check (
 ((state='in_flight') and (claim_token is not null) and (error_code is null))
 or ((state='unknown') and (claim_token is null))
 or ((state=any(array['succeeded','declined'])) and (claim_token is null) and signature_verified)
 or ((state='report_verified') and (operation=any(array['cancel','refund'])) and (claim_token is null) and (not signature_verified))
 or ((state='report_declined') and (operation='direct_charge') and (claim_token is null) and (not signature_verified)
     and (error_code='10051') and (payment_id is null)));

create or replace function t100_private.g8_effective(a public.finance_payout_assignments)
 returns public.finance_payout_assignments language plpgsql stable set search_path='' as $function$
declare i public.finance_payment_intents; n bigint;
begin
 select x.* into i from public.finance_payment_items t
 join public.finance_payment_intents x on x.id=t.intent_id
 join t100_private.g8_scope g on g.intent_id=x.id and g.deduction_checked
 where t.id=a.item_id and x.environment='sandbox' and x.status='partially_refunded'
 and x.captured_amount*100=a.paid_minor and x.refunded_amount*100 between 1 and a.technician_minor-1;
 if not found then return a; end if;
 select sum(j.total_minor) into n from public.t154_marketplace_adjustments j
 join public.t154_refund_decisions d on d.id=j.decision_id and d.intent_id=i.id
 and d.assignment_id=a.id and d.g7_full=false and d.amount_minor=j.total_minor
 join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation='refund'
 and o.operation_id=j.evidence and o.operation_id=t100_private.t154_refund_key(i.id,d.id)
 and o.signature_verified and o.state='succeeded' and o.amount*100=d.amount_minor
 where j.intent_id=i.id and j.assignment_id=a.id and j.transfer_state='not_approved'
 and j.kind='refund' and j.original_entry is null and j.platform_minor=0;
 if n is distinct from i.refunded_amount*100
 or n is distinct from (select sum(amount_minor) from public.t154_refund_decisions where intent_id=i.id)
 or n is distinct from (select sum(total_minor) from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund')
 or exists(select from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund'
 and (o.state<>'succeeded' or not exists(select from public.t154_marketplace_adjustments j where j.intent_id=i.id and j.evidence=o.operation_id)))
 then return a; end if;
 a.technician_minor:=a.technician_minor-n;
 a.submerchant_price_minor:=a.technician_minor;
 return a;
end $function$;

drop table t100_private.g13_unsent_closure;
