-- T154 G10 F02/F03/F05: write-ahead progress for reviewed refunds, safe resume, stuck-refund recovery,
-- declined-refund share restore and full-refund close. Each step is a committed row before the next external
-- call. The provider refund call is preceded by an atomic 'dispatching' mark; a decision whose refund may have
-- been sent is never re-sent automatically. G9 repair holds keep S1/S2/S3 out of every automatic money step.
create table t100_private.g10_refund_progress(
 decision_id uuid primary key references public.t154_refund_decisions,
 stage text not null check(stage in ('opened','claimed','share_updating','share_confirmed','dispatching',
  'provider_answered','applied','declined','booked','review')),
 dispatched_at timestamptz,
 -- Set only when a G10 worker (which commits 'dispatching' before every provider refund) opened the decision.
 -- A decision opened by an older worker is never resumed automatically: its refund may have been sent unmarked.
 write_ahead boolean not null default false,
 share_before bigint check(share_before>=0),
 share_after bigint check(share_after>=0),
 share_restored boolean not null default false,
 provider_state text check(provider_state in ('share_original','share_target','share_other','historical_share_open','unreadable')),
 provider_outcome text,
 lock_reason text,
 checks integer not null default 0 check(checks>=0),
 last_checked_at timestamptz,
 next_check_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp()
);
create table t100_private.g10_refund_audit(
 id bigint generated always as identity primary key,
 decision_id uuid not null references public.t154_refund_decisions,
 actor text not null check(actor in ('worker','admin','migration')),
 admin_id uuid,
 event text not null check(length(event) between 3 and 64),
 detail jsonb not null default '{}'::jsonb,
 at timestamptz not null default clock_timestamp()
);
create table t100_private.g10_repair_hold(
 intent_id uuid primary key references public.finance_payment_intents,
 reason text not null check(length(reason) between 8 and 200),
 created_at timestamptz not null default clock_timestamp()
);
-- F05: the provider kept reporting the historical sub-merchant share after a verified full refund. This is tracked
-- apart from the local close and is never read as proof of a transfer.
create table t100_private.g10_provider_allocation(
 decision_id uuid primary key references public.t154_refund_decisions,
 intent_id uuid not null references public.finance_payment_intents,
 provider_share_minor bigint not null check(provider_share_minor>=0),
 local_share_minor bigint not null check(local_share_minor=0),
 transaction_status smallint not null,
 state text not null default 'open' check(state in ('open','closed')),
 created_at timestamptz not null default clock_timestamp()
);
alter table t100_private.g10_refund_progress enable row level security;
alter table t100_private.g10_refund_audit enable row level security;
alter table t100_private.g10_repair_hold enable row level security;
alter table t100_private.g10_provider_allocation enable row level security;
revoke all on t100_private.g10_refund_progress,t100_private.g10_refund_audit,t100_private.g10_repair_hold,
 t100_private.g10_provider_allocation from public,anon,authenticated,service_role;

-- G9 records stay read-only until a separate repair plan is approved.
insert into t100_private.g10_repair_hold(intent_id,reason)
select id,'T154 G9 '||x.tag||': ayrı onarım planı onayı bekliyor' from public.finance_payment_intents
join (values ('be30b5b6','S1'),('6122064d','S2'),('579fb015','S3')) x(p,tag) on left(id::text,8)=x.p
where environment='sandbox' and created_at between '2026-12-17' and '2026-12-18';

create function t100_private.g10_audit(p_decision uuid,p_actor text,p_admin uuid,p_event text,p_detail jsonb)
returns void language sql security definer set search_path='' as $$
 insert into t100_private.g10_refund_audit(decision_id,actor,admin_id,event,detail) values(p_decision,p_actor,p_admin,p_event,coalesce(p_detail,'{}'));
$$;
revoke all on function t100_private.g10_audit from public,anon,authenticated,service_role;

-- The G8 step function keeps every check; G10 wraps it.
alter function public.t154_review_step(text,uuid,uuid,jsonb) rename to g8_review_step;
alter function public.g8_review_step(text,uuid,uuid,jsonb) set schema t100_private;
revoke all on function t100_private.g8_review_step(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function t100_private.g10_instruction(d public.t154_refund_decisions) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare i public.finance_payment_intents; a public.finance_payout_assignments; it public.finance_payment_items;
begin
 select * into strict i from public.finance_payment_intents where id=d.intent_id;
 select * into strict a from public.finance_payout_assignments where id=d.assignment_id;
 select * into strict it from public.finance_payment_items where id=a.item_id and intent_id=i.id;
 return jsonb_build_object('paymentId',it.payment_id,'paymentTransactionId',it.payment_transaction_id,
  'refundKey',d.id,'operationId',t100_private.t154_refund_key(i.id,d.id),'targetMinor',d.allocation->'technicianMinor',
  'originalMinor',a.technician_minor,'priorMinor',d.prior_minor,'approved',false,'amountMinor',d.amount_minor,
  'full',d.allocation->>'decision'='full_refund','intentId',i.id,'customerId',i.customer_id,
  'capturedMinor',round(i.captured_amount*100),'authorizedMinor',round(i.authorized_amount*100),
  'targetKey',(select submerchant_key from public.finance_submerchants where id=a.target_submerchant_id and user_id=a.technician_id and status='active'),
  'basketId',(select basket_id from public.finance_iyzico_operations where intent_id=i.id and operation in ('capture','direct_charge') and state='succeeded' and signature_verified limit 1));
end $$;
revoke all on function t100_private.g10_instruction from public,anon,authenticated,service_role;

create function public.t154_review_step(p_step text,p_decision uuid default null,p_admin uuid default null,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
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
end $$;
revoke all on function public.t154_review_step(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.t154_review_step(text,uuid,uuid,jsonb) to service_role;

-- A definitively declined decision with the provider share restored no longer blocks a new decision.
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

-- G9 repair hold also stops the payout approval (an external transfer) of S1/S2/S3; reads stay allowed.
alter function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) rename to g8_payout_approve_gate;
alter function public.g8_payout_approve_gate(uuid,text,bigint,bigint,integer) set schema t100_private;
revoke all on function t100_private.g8_payout_approve_gate(uuid,text,bigint,bigint,integer) from public,anon,authenticated,service_role;
create function public.t154_payout_approve_gate(p_assignment_id uuid,p_target_key_sha256 text,p_submerchant_price_minor bigint,
 p_payout_minor bigint,p_assignment_revision integer) returns text language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select from public.finance_payout_assignments a join public.finance_payment_items t on t.id=a.item_id
   join t100_private.g10_repair_hold h on h.intent_id=t.intent_id where a.id=p_assignment_id) then return 'g10_repair_hold'; end if;
 return t100_private.g8_payout_approve_gate(p_assignment_id,p_target_key_sha256,p_submerchant_price_minor,p_payout_minor,p_assignment_revision);
end $$;
revoke all on function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer) to service_role;

-- F03 admin view: one row per reviewed refund that is not closed, plus every G9 hold.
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
  when g.decision_id is not null and g.write_ahead and g.dispatched_at is null and (o.state is null or o.state='in_flight') then 'automatic_resume'
  when g.decision_id is not null and o.state='in_flight' then 'recheck_only'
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

-- F03 admin action: re-query only. No unlock, no money movement, no provider write.
create function public.t154_refund_recovery_recheck(p_admin uuid,p_decision uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g t100_private.g10_refund_progress;
begin
 if not public.stage10_active_role(p_admin,'admin') or not exists(select from public.users where id=p_admin and is_test and is_active)
 then raise exception 'T154 forbidden'; end if;
 select * into strict g from t100_private.g10_refund_progress where decision_id=p_decision for update;
 if g.stage in ('booked') or (g.stage='declined' and g.share_restored) then raise exception 'G10 closed'; end if;
 update t100_private.g10_refund_progress set next_check_at=clock_timestamp(),checks=least(checks,11) where decision_id=p_decision;
 perform t100_private.g10_audit(p_decision,'admin',p_admin,'admin_recheck','{}');
 return jsonb_build_object('scheduled',true);
end $$;
revoke all on function public.t154_refund_recovery_recheck(uuid,uuid) from public,anon,authenticated;
grant execute on function public.t154_refund_recovery_recheck(uuid,uuid) to service_role;
