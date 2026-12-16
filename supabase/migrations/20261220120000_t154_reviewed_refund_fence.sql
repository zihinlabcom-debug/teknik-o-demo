-- G7. The existing decision remains the only reservation. NULL marks all legacy decisions.
alter table public.t154_refund_decisions add column g7_full boolean,
 drop constraint t154_refund_decisions_complaint_id_key,
 add constraint t154_decision_balance unique (complaint_id,prior_minor);
-- An older client must not create a second decision at a different balance.
create unique index t154_legacy_complaint on public.t154_refund_decisions(complaint_id) where g7_full is null;
create function public.t154_decide_reviewed(p_admin_id uuid,p_complaint_id uuid,p_intent_id uuid,p_minor bigint,p_reason text,p_prior bigint,p_full boolean)
returns uuid language plpgsql security definer set search_path='' as $$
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
end $$;

revoke all on function public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean) from public,anon,authenticated;
grant execute on function public.t154_decide_reviewed(uuid,uuid,uuid,bigint,text,bigint,boolean) to service_role;
-- Once-only observation marker. No payment command or retry lease is stored here.
create table public.t154_refund_checks(
 decision_id uuid primary key references public.t154_refund_claims(decision_id),
 checked_at timestamptz not null default clock_timestamp()
);
alter table public.t154_refund_checks enable row level security;
revoke all on public.t154_refund_checks from public,anon,authenticated,service_role;
-- Service-only bridge. No caller SQL, provider keys, amounts or payment IDs from a browser.
create function public.t154_review_step(p_step text,p_decision uuid default null,p_admin uuid default null,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.t154_refund_decisions; i public.finance_payment_intents; a public.finance_payout_assignments;
 v jsonb; op text; o public.finance_iyzico_operations; it public.finance_payment_items;
begin
 if not exists(select from public.finance_runtime_config where id=1 and provider='iyzico' and environment='sandbox' and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled)
 then raise exception 'T154 sandbox disabled'; end if;
 if p_step='runtime' then return 'true'::jsonb;end if;
 if p_step='next' then
  return (select jsonb_build_object('decision',r.id,'admin',r.admin_id,'recover',c.decision_id is not null)
   from public.t154_refund_decisions r join public.finance_payout_assignments pa on pa.id=r.assignment_id
   left join public.t154_refund_claims c on c.decision_id=r.id
   where r.g7_full is not null and r.amount_minor>0 and (pa.state='verified' or (c.decision_id is not null and pa.state='blocked'))
    and (c.decision_id is null or (c.created_at<clock_timestamp()-interval '2 minutes'
      and not exists(select from public.t154_refund_checks h where h.decision_id=r.id)
      and not exists(select from public.t154_marketplace_adjustments j where j.decision_id=r.id)))
    and public.stage10_active_role(r.admin_id,'admin')
    and not exists(select from public.finance_chargeback_cases cb where cb.intent_id=r.intent_id and cb.status in ('open','lost','evidence_submitted'))
   order by r.created_at limit 1);
 end if;
 select * into strict d from public.t154_refund_decisions where id=p_decision and admin_id=p_admin and g7_full is not null and amount_minor>0;
 if not public.stage10_active_role(p_admin,'admin') then raise exception 'T154 forbidden';end if;
 select * into strict i from public.finance_payment_intents where id=d.intent_id and environment='sandbox' and provider='iyzico' for update;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id for update;
 select * into strict it from public.finance_payment_items where id=a.item_id and intent_id=i.id;
 op:=t100_private.t154_refund_key(i.id,d.id);
 if p_step='observe' then
  if a.state not in ('verified','blocked') or it.approved_at is not null or a.approved_at is not null
   or not exists(select from public.t154_refund_claims where decision_id=d.id and created_at<clock_timestamp()-interval '2 minutes')
   or exists(select from public.t154_marketplace_adjustments where decision_id=d.id)
  then raise exception 'T154 observation unavailable';end if;
  insert into public.t154_refund_checks(decision_id) values(d.id);
  return jsonb_build_object('paymentId',it.payment_id,'paymentTransactionId',it.payment_transaction_id,
    'refundKey',d.id,'operationId',op,'targetMinor',d.allocation->'technicianMinor',
    'originalMinor',a.technician_minor,'priorMinor',d.prior_minor,'approved',false,
    'capturedMinor',round(i.captured_amount*100),'authorizedMinor',round(i.authorized_amount*100),
    'targetKey',(select submerchant_key from public.finance_submerchants where id=a.target_submerchant_id and user_id=a.technician_id and status='active'),
    'basketId',(select basket_id from public.finance_iyzico_operations where intent_id=i.id and operation in ('capture','direct_charge') and state='succeeded' and signature_verified limit 1));
 elsif p_step='open' then
  if a.state<>'verified' or it.approved_at is not null or a.approved_at is not null
    or not exists(select from public.users where id=i.customer_id and is_test)
    or not exists(select from public.users where id=a.technician_id and is_test)
    or not exists(select from public.users where id=p_admin and is_test)
    or d.g7_full is distinct from (d.amount_minor+d.prior_minor=round(i.captured_amount*100))
    or (not d.g7_full and d.amount_minor+d.prior_minor>a.technician_minor)
  then raise exception 'T154 transfer or limit review';end if;
  v:=t100_private.t154_refund_instruction(p_admin,d.id);
  if nullif(v->>'targetKey','') is null or nullif(v->>'basketId','') is null then raise exception 'T154 missing item';end if;
  return v||jsonb_build_object('originalMinor',a.technician_minor);
 elsif p_step='claim' then
  if a.state<>'verified' or exists(select from public.finance_iyzico_operations where operation_id=op) then raise exception 'T154 already claimed';end if;
  return t100_private.t154_claim_reviewed(p_admin,d.id);
 elsif p_step='apply' then
  if p_input->'proof'->>'conversationId' is distinct from op then raise exception 'T154 conversation';end if;
  if exists(select from public.finance_iyzico_operations where intent_id=i.id and operation_id=op and state='succeeded' and signature_verified and amount*100=d.amount_minor)
    and round(i.refunded_amount*100)=d.prior_minor+d.amount_minor then return 'true'::jsonb;end if;
  return t100_private.t154_apply_reviewed(d.id,(p_input->>'token')::uuid,op,p_input->'proof');
 elsif p_step='book' then
  if p_input->>'transfer' is distinct from 'not_approved' or p_input->>'operation' is distinct from op
    or p_input->>'item' is distinct from it.payment_transaction_id
  then raise exception 'T154 evidence mismatch';end if;
  return to_jsonb(t100_private.t154_book_refund(d.id,op,'not_approved',(p_input->>'deduction')::bigint,
     p_input->>'reference',(p_input->>'remaining')::bigint));
 end if;
 raise exception 'T154 unknown step';
end $$;
revoke all on function public.t154_review_step(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.t154_review_step(text,uuid,uuid,jsonb) to service_role;

-- Net allocation read model. Original approval and bank history stay immutable.
create view public.t154_refund_status with (security_invoker=true) as
select i.service_request_id,a.job_id,a.technician_id,d.id,d.intent_id,d.amount_minor,d.prior_minor,
 round((i.captured_amount-i.refunded_amount)*100)::bigint customer_net_minor,
 case when d.amount_minor=0 then 'rejected' when j.id is not null then 'booked'
  when i.refunded_amount*100>=d.amount_minor+d.prior_minor then 'allocation_review'
  when c.decision_id is not null then 'provider_review' else 'awaiting_evidence' end as state,
 case when j.id is not null then a.technician_minor-s.tech end as technician_minor,
 case when j.id is not null then a.platform_minor-s.platform end as platform_minor,
 j.transfer_state,j.original_entry,d.created_at
 from public.t154_refund_decisions d join public.finance_payment_intents i on i.id=d.intent_id
 join public.finance_payout_assignments a on a.id=d.assignment_id
 left join public.t154_refund_claims c on c.decision_id=d.id
 left join public.t154_marketplace_adjustments j on j.decision_id=d.id
 cross join lateral (select coalesce(sum(technician_minor),0) tech,
 coalesce(sum(platform_minor) filter(where transfer_state<>'transferred'),0) platform
 from public.t154_marketplace_adjustments where intent_id=d.intent_id and kind='refund') s;
revoke all on public.t154_refund_status from public,anon,authenticated;
grant select on public.t154_refund_status to service_role;
create or replace view public.t154_adjustment_lines with (security_invoker=true) as
 select a.id,a.intent_id,a.assignment_id,a.original_entry,a.evidence,l.* from public.t154_marketplace_adjustments a
 cross join lateral (values
 ('debit',case a.kind when 'cancel_fee' then 'marketplace_provider_receivable'
  when 'provider_cost' then 'iyzico_fee_expense' else 'technician_payable' end,
  case when a.kind='refund' then a.technician_minor else a.total_minor end),
 ('debit',case when a.transfer_state='transferred' then 'platform_refund_expense' else 'platform_commission_revenue' end,case when a.kind='refund' then a.platform_minor else 0 end),
 ('credit',case a.kind when 'cancel_fee' then 'cancellation_revenue'
  else 'marketplace_provider_receivable' end,a.total_minor)
 ) l(direction,account,amount_minor) where l.amount_minor>0 and (a.kind<>'refund' or a.original_entry is not null);
