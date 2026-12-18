-- Rollback of 20261221150000: restore the exact TEST definitions captured before the single-partial rule
-- (t154_decide_reviewed md5 9ab6161d..., t154_review_step md5 61a7779a...).
drop function public.t154_refund_balance(uuid,uuid);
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
   or exists(select from public.t154_refund_decisions r where r.intent_id=i.id and r.amount_minor>0 and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id)
     and not exists(select from t100_private.g10_refund_progress g where g.decision_id=r.id and g.stage='declined' and g.share_restored))
   or exists(select from t100_private.g10_repair_hold h where h.intent_id=i.id)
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
CREATE OR REPLACE FUNCTION public.t154_review_step(p_step text, p_decision uuid DEFAULT NULL::uuid, p_admin uuid DEFAULT NULL::uuid, p_input jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.t154_refund_decisions; g t100_private.g10_refund_progress; o public.finance_iyzico_operations;
 a public.finance_payout_assignments; it public.finance_payment_items; r jsonb; op text; s text; n bigint;
begin
 if p_step='runtime' then return t100_private.g8_review_step(p_step,p_decision,p_admin,p_input); end if;
 if p_step='next' then
  perform t100_private.g8_review_step('runtime');
  return (select jsonb_build_object('decision',rd.id,'admin',rd.admin_id,'recover',c.decision_id is not null,'mode',
    case when c.decision_id is null then 'fresh' when x.decision_id is null then 'legacy'
     when fo.state='succeeded' then 'book' when x.write_ahead and x.dispatched_at is null and (fo.state is null or fo.state='in_flight') then 'resume'
     else 'ambiguous' end)
   from public.t154_refund_decisions rd join public.finance_payout_assignments pa on pa.id=rd.assignment_id
   left join public.t154_refund_claims c on c.decision_id=rd.id
   left join t100_private.g10_refund_progress x on x.decision_id=rd.id
   left join public.finance_iyzico_operations fo on fo.operation_id=t100_private.t154_refund_key(rd.intent_id,rd.id)
   where rd.g7_full is not null and rd.amount_minor>0 and public.stage10_active_role(rd.admin_id,'admin')
    and not exists(select from t100_private.g10_repair_hold h where h.intent_id=rd.intent_id)
    and not exists(select from public.finance_chargeback_cases cb where cb.intent_id=rd.intent_id and cb.status in ('open','lost','evidence_submitted'))
    and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=rd.id)
    and ((c.decision_id is null and pa.state='verified')
     or (c.decision_id is not null and x.decision_id is null and pa.state in ('verified','blocked')
      and c.created_at<clock_timestamp()-interval '2 minutes' and not exists(select from public.t154_refund_checks h where h.decision_id=rd.id))
     or (x.decision_id is not null and x.stage not in ('declined','booked') and pa.state in ('verified','blocked')
      and x.updated_at<clock_timestamp()-interval '2 minutes' and coalesce(x.next_check_at,'-infinity')<=clock_timestamp() and x.checks<12
      and (fo.state is null or fo.state in ('in_flight','succeeded'))))
   order by rd.created_at limit 1);
 end if;
 select * into strict d from public.t154_refund_decisions where id=p_decision and admin_id=p_admin and g7_full is not null and amount_minor>0;
 if not public.stage10_active_role(p_admin,'admin') then raise exception 'T154 forbidden'; end if;
 if exists(select from t100_private.g10_repair_hold where intent_id=d.intent_id) then raise exception 'G10 repair hold'; end if;
 op:=t100_private.t154_refund_key(d.intent_id,d.id);
 select * into g from t100_private.g10_refund_progress where decision_id=d.id for update;
 if p_step='open' then
  r:=t100_private.g8_review_step(p_step,p_decision,p_admin,p_input);
  insert into t100_private.g10_refund_progress(decision_id,stage,write_ahead) values(d.id,'opened',coalesce((p_input->>'writeAhead')::boolean,false));
  perform t100_private.g10_audit(d.id,'worker',null,'opened',jsonb_build_object('writeAhead',coalesce((p_input->>'writeAhead')::boolean,false)));
  return r;
 elsif p_step='claim' then
  if g.decision_id is null or g.stage<>'opened' then raise exception 'G10 progress'; end if;
  r:=t100_private.g8_review_step(p_step,p_decision,p_admin,p_input);
  update t100_private.g10_refund_progress set stage='claimed',updated_at=clock_timestamp() where decision_id=d.id;
  perform t100_private.g10_audit(d.id,'worker',null,'claimed','{}');
  return r;
 elsif p_step in ('observe','apply') then
  if p_step='observe' and g.decision_id is not null then raise exception 'G10 legacy observe only'; end if;
  r:=t100_private.g8_review_step(p_step,p_decision,p_admin,p_input);
  if p_step='apply' and g.decision_id is not null then
   update t100_private.g10_refund_progress set stage='applied',provider_outcome='succeeded',lock_reason=null,updated_at=clock_timestamp() where decision_id=d.id;
   perform t100_private.g10_audit(d.id,'worker',null,'applied',jsonb_build_object('operation',op));
  end if;
  return r;
 elsif p_step='book' then
  r:=t100_private.g8_review_step(p_step,p_decision,p_admin,p_input);
  select * into strict a from public.finance_payout_assignments where id=d.assignment_id;
  if g.decision_id is not null then
   update t100_private.g10_refund_progress set stage='booked',lock_reason=null,next_check_at=null,updated_at=clock_timestamp() where decision_id=d.id;
   perform t100_private.g10_audit(d.id,'worker',null,'booked',jsonb_build_object('adjustment',r));
  end if;
  if d.g7_full then
   -- F05: the order never reopens for payout; the provider's historical share is tracked on its own.
   perform public.t154_payout_block(a.id,'full_refund_closed');
   if g.decision_id is not null and g.provider_state='historical_share_open' then
    insert into t100_private.g10_provider_allocation(decision_id,intent_id,provider_share_minor,local_share_minor,transaction_status)
    values(d.id,d.intent_id,g.share_after,0,1) on conflict do nothing;
   end if;
  elsif g.decision_id is not null then
   -- F04: a signed, booked deduction lets an automatically scoped TEST order use its net entitlement.
   update t100_private.g8_scope set deduction_checked=true where intent_id=d.intent_id and enrolled_by='g10_auto';
  end if;
  return r;
 end if;
 if g.decision_id is null then raise exception 'G10 progress missing'; end if;
 select * into o from public.finance_iyzico_operations where operation_id=op;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 select * into strict it from public.finance_payment_items where id=a.item_id;
 if p_step='resume' then
  -- Only a refund that was provably never dispatched by this system continues automatically.
  if not g.write_ahead or g.dispatched_at is not null or g.stage in ('declined','booked','applied') or g.updated_at>=clock_timestamp()-interval '2 minutes'
   or a.state<>'verified' or a.approved_at is not null or it.approved_at is not null
   or exists(select from public.t154_marketplace_adjustments where decision_id=d.id)
  then raise exception 'G10 resume unavailable'; end if;
  if o.id is null then
   r:=t100_private.t154_claim_reviewed(p_admin,d.id);
  elsif o.state='in_flight' and o.operation='refund' and o.claim_token is not null then
   r:=jsonb_build_object('kind','claimed','claimToken',o.claim_token);
  else raise exception 'G10 resume state'; end if;
  update t100_private.g10_refund_progress set stage=case when stage='opened' then 'claimed' else stage end,checks=checks+1,
   last_checked_at=clock_timestamp(),updated_at=clock_timestamp() where decision_id=d.id;
  perform t100_private.g10_audit(d.id,'worker',null,'resume',jsonb_build_object('checks',g.checks+1));
  return jsonb_build_object('instruction',t100_private.g10_instruction(d),'claim',r);
 elsif p_step='observe2' then
  update t100_private.g10_refund_progress set checks=checks+1,last_checked_at=clock_timestamp(),updated_at=clock_timestamp(),
   next_check_at=clock_timestamp()+make_interval(mins=>least(60,(2^least(g.checks,6))::int)) where decision_id=d.id;
  perform t100_private.g10_audit(d.id,'worker',null,'observe',jsonb_build_object('checks',g.checks+1,'operationState',o.state));
  return t100_private.g10_instruction(d);
 elsif p_step='mark' then
  s:=p_input->>'stage';
  n:=nullif(p_input->>'share','')::bigint;
  if s in ('share_updating','share_confirmed') then
   if g.dispatched_at is not null or g.stage not in ('claimed','share_updating','share_confirmed') then raise exception 'G10 share stage'; end if;
   update t100_private.g10_refund_progress set stage=s,share_before=coalesce(share_before,nullif(p_input->>'before','')::bigint),
    share_after=case when s='share_confirmed' then n else share_after end,updated_at=clock_timestamp() where decision_id=d.id;
  elsif s='dispatching' then
   -- The one and only gate in front of the provider refund call.
   if g.dispatched_at is not null or g.stage not in ('claimed','share_confirmed') or o.state is distinct from 'in_flight'
    or o.operation<>'refund' or a.state<>'verified' or a.approved_at is not null or it.approved_at is not null
   then raise exception 'G10 dispatch refused'; end if;
   update t100_private.g10_refund_progress set stage='dispatching',dispatched_at=clock_timestamp(),updated_at=clock_timestamp() where decision_id=d.id;
  elsif s='provider_answered' then
   if g.stage<>'dispatching' then raise exception 'G10 answer stage'; end if;
   update t100_private.g10_refund_progress set stage='provider_answered',provider_outcome=left(p_input->>'outcome',64),
    lock_reason=left(coalesce(p_input->>'reason','provider_result_unverified'),64),updated_at=clock_timestamp() where decision_id=d.id;
  elsif s='observed' then
   if p_input->>'providerState' not in ('share_original','share_target','share_other','historical_share_open','unreadable') then raise exception 'G10 observation'; end if;
   update t100_private.g10_refund_progress set provider_state=p_input->>'providerState',
    share_after=case when p_input->>'providerState'='historical_share_open' then n else share_after end,
    last_checked_at=clock_timestamp() where decision_id=d.id;
  elsif s='review' then
   update t100_private.g10_refund_progress set lock_reason=left(coalesce(p_input->>'reason','review'),64),updated_at=clock_timestamp() where decision_id=d.id;
  elsif s='restored' then
   if g.stage<>'declined' then raise exception 'G10 restore stage'; end if;
   update t100_private.g10_refund_progress set share_restored=true,lock_reason=null,updated_at=clock_timestamp() where decision_id=d.id;
  else raise exception 'G10 unknown mark'; end if;
  perform t100_private.g10_audit(d.id,'worker',null,'mark:'||s,p_input-'token');
  return 'true'::jsonb;
 elsif p_step='decline' then
  -- Only a signed, definitive provider decline closes the reservation.
  if g.stage not in ('dispatching','provider_answered') or o.state<>'in_flight' or o.claim_token is distinct from (p_input->>'token')::uuid
   or (p_input->'proof' @> jsonb_build_object('provider','iyzico','operation','refund','operationId',op,'signatureVerified',true,'outcome','declined')) is not true
  then raise exception 'G10 decline proof'; end if;
  perform public.finance_iyzico_finalize_operation(op,o.claim_token,'declined',o.payment_id,o.payment_transaction_id,null,null,true,false,
   left(coalesce(p_input->'proof'->>'errorCode','provider_declined'),64));
  update t100_private.g10_refund_progress set stage='declined',provider_outcome='declined',
   share_restored=(share_after is null or share_after=share_before),
   lock_reason=case when share_after is null or share_after=share_before then null else 'declined_share_reduced' end,
   updated_at=clock_timestamp() where decision_id=d.id;
  perform t100_private.g10_audit(d.id,'worker',null,'declined',jsonb_build_object('errorCode',p_input->'proof'->>'errorCode'));
  return 'true'::jsonb;
 end if;
 raise exception 'T154 unknown step';
end $function$;
drop function t100_private.g10_partial_used(uuid,timestamptz,uuid);
