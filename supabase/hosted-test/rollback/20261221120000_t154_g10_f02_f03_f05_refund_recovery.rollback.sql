drop function public.t154_refund_recovery_recheck(uuid,uuid);
drop view public.t154_refund_recovery;
drop function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer);
alter function t100_private.g8_payout_approve_gate(uuid,text,bigint,bigint,integer) set schema public;
alter function public.g8_payout_approve_gate(uuid,text,bigint,bigint,integer) rename to t154_payout_approve_gate;
grant execute on function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) to service_role;
drop function public.t154_review_step(text,uuid,uuid,jsonb);
alter function t100_private.g8_review_step(text,uuid,uuid,jsonb) set schema public;
alter function public.g8_review_step(text,uuid,uuid,jsonb) rename to t154_review_step;
grant execute on function public.t154_review_step(text,uuid,uuid,jsonb) to service_role;
drop function t100_private.g10_instruction(public.t154_refund_decisions);
drop function t100_private.g10_audit(uuid,text,uuid,text,jsonb);
drop table t100_private.g10_provider_allocation;
drop table t100_private.g10_repair_hold;
drop table t100_private.g10_refund_audit;
drop table t100_private.g10_refund_progress;
-- decide_reviewed restore
CREATE OR REPLACE FUNCTION public.t154_decide_reviewed(p_admin_id uuid, p_complaint_id uuid, p_intent_id uuid, p_minor bigint, p_reason text, p_prior bigint, p_full boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.finance_payment_intents; a public.finance_payout_assignments; d public.t154_refund_decisions;
 alloc jsonb:='{}'; prior bigint; cap bigint;
begin
 if not public.stage10_active_role(p_admin_id,'admin') then raise exception 'T154 forbidden'; end if;
 select * into strict i from public.finance_payment_intents where id=p_intent_id for update;
 perform 1 from public.service_complaints where id=p_complaint_id and service_request_id=i.service_request_id
   and applicant_user_id=i.customer_id and applicant_role='customer' for update;
 if not found then raise exception 'T154 unrelated complaint'; end if;
 select * into d from public.t154_refund_decisions where complaint_id=p_complaint_id and prior_minor=p_prior;
 if found then
  if d.intent_id=i.id and d.admin_id=p_admin_id and d.amount_minor=p_minor and d.reason=btrim(p_reason) and d.g7_full=p_full then return d.id; end if;
  raise exception 'T154 decision exists';
 end if;
 select pa.* into strict a from public.finance_payout_assignments pa join public.finance_payment_items pi on pi.id=pa.item_id
 where pi.intent_id=i.id and pa.state<>'superseded' for update of pa;
 cap:=round(i.captured_amount*100);
 select coalesce(sum(total_minor),0) into prior from public.t154_marketplace_adjustments where intent_id=i.id and kind='refund';
 if p_minor is null or p_minor<=0 or p_prior is distinct from prior or p_full is distinct from (p_minor=cap-prior)
  or i.provider<>'iyzico' or i.environment<>'sandbox' or i.currency<>'TRY'
  or not exists(select from public.users where id=i.customer_id and is_test)
  or not exists(select from public.users where id=p_admin_id and is_test)
  or not exists(select from public.finance_runtime_config where id=1 and provider='iyzico' and environment='sandbox' and gate_mode='test_only' and merchant_model='marketplace' and iyzico_sandbox_enabled)
  or exists(select from public.t154_refund_decisions where complaint_id=p_complaint_id and (intent_id<>i.id or amount_minor=0))
 then raise exception 'T154 invalid decision or stale balance';end if;
 if p_minor>0 then
  if a.state in ('approving','updating') or cap<=0 or a.paid_minor<>cap or prior<>round(i.refunded_amount*100)
   or exists(select from public.finance_chargeback_cases where service_request_id=i.service_request_id and status in ('open','lost','evidence_submitted'))
   or exists(select from public.finance_marketplace_operations where intent_id=i.id and state in ('unknown','in_flight','accepted') and operation<>'item_retrieve' and a.state<>'approved')
   or exists(select from public.finance_iyzico_operations where intent_id=i.id and state in ('unknown','in_flight'))
   or exists(select from public.t154_refund_decisions r where r.intent_id=i.id and r.amount_minor>0 and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id))
  then raise exception 'T154 financial hold'; end if;
  if i.purpose='additional' then
   -- A standalone additional item is 100% technician. The service splitter
   -- deliberately rejects a zero service amount.
   if prior+p_minor>cap then raise exception 'T154 refund exceeds captured amount'; end if;
   alloc:=jsonb_build_object('decision',case when prior+p_minor=cap then 'full_refund' else 'deduct_technician' end,
    'technicianMinor',cap-prior-p_minor,'platformMinor',0,'refundedTotalMinor',prior+p_minor,
    'customerRefundMinor',p_minor,'technicianBeforeMinor',cap,'platformBeforeMinor',0);
  else
   alloc:=public.t154_refund_share_allocation(cap,0,prior,p_minor);
  end if;
  if alloc->>'decision'='admin_decision_required' then raise exception 'T154 partial limit';end if;
  if (alloc->>'technicianBeforeMinor')::bigint<>a.technician_minor then raise exception 'T154 allocation requires review'; end if;
 end if;
 insert into public.t154_refund_decisions(complaint_id,intent_id,assignment_id,admin_id,amount_minor,prior_minor,allocation,reason,g7_full)
 values(p_complaint_id,i.id,a.id,p_admin_id,p_minor,prior,alloc,btrim(p_reason),p_full) returning * into d;
 return d.id;
end $function$;
