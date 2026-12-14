-- T154 G1 / D07 + D10 (closed-test minimum).
-- D07: a post-payment complaint never creates an automatic refund; the related pending payout is held while the
--      complaint or warranty claim is unresolved (admin review decides). Implemented as one more payout gate refusal.
-- D10: bank chargeback minimum — admin-opened dispute record with evidence, response deadline, reminders (due list),
--      outcome and financial effect; holds the related payout and blocks a second (platform) refund while it is open
--      or lost. No provider call is made here; advanced chargeback automation stays deferred.

create table public.finance_chargeback_cases(
  id uuid primary key default gen_random_uuid(),
  service_request_id uuid not null references public.service_requests(id),
  intent_id uuid not null references public.finance_payment_intents(id),
  provider_reference text not null check (length(btrim(provider_reference)) between 3 and 128),
  amount numeric(12,2) not null check (amount>0),
  currency text not null default 'TRY' check (currency='TRY'),
  status text not null default 'open' check (status in ('open','evidence_submitted','won','lost','cancelled')),
  opened_by uuid not null references public.users(id),
  opened_at timestamptz not null default clock_timestamp(),
  response_deadline timestamptz not null,
  evidence_note text check (evidence_note is null or length(btrim(evidence_note)) between 10 and 4000),
  evidence_recorded_at timestamptz,
  reminder_count integer not null default 0 check (reminder_count>=0),
  last_reminded_at timestamptz,
  outcome_note text check (outcome_note is null or length(btrim(outcome_note)) between 10 and 4000),
  financial_effect jsonb not null default '{}'::jsonb,
  closed_by uuid references public.users(id),
  closed_at timestamptz,
  check ((status in ('won','lost','cancelled'))=(closed_at is not null and closed_by is not null and outcome_note is not null)),
  check (response_deadline>opened_at)
);
create unique index finance_chargeback_cases_active_uq on public.finance_chargeback_cases(intent_id,provider_reference);
alter table public.finance_chargeback_cases enable row level security;
revoke all on table public.finance_chargeback_cases from public,anon,authenticated,service_role;
grant select on table public.finance_chargeback_cases to service_role;

create function public.t154_chargeback_open(p_admin_id uuid,p_intent_id uuid,p_provider_reference text,p_amount numeric,
  p_response_deadline timestamptz,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; v uuid;
begin
  if not public.stage10_active_role(p_admin_id,'admin') then raise exception 'T154 chargeback forbidden'; end if;
  select * into i from public.finance_payment_intents where id=p_intent_id for update;
  if i.id is null or i.captured_amount<=0 then raise exception 'T154 chargeback requires a captured payment'; end if;
  if p_amount is null or p_amount<=0 or p_amount>i.captured_amount then raise exception 'T154 chargeback amount invalid'; end if;
  if p_response_deadline is null or p_response_deadline<=clock_timestamp() then raise exception 'T154 chargeback deadline invalid'; end if;
  select id into v from public.finance_chargeback_cases where intent_id=p_intent_id and provider_reference=btrim(p_provider_reference);
  if v is not null then return v; end if;
  insert into public.finance_chargeback_cases(service_request_id,intent_id,provider_reference,amount,opened_by,response_deadline,evidence_note,financial_effect)
  values(i.service_request_id,i.id,btrim(p_provider_reference),p_amount,p_admin_id,p_response_deadline,nullif(btrim(coalesce(p_note,'')),''),
    jsonb_build_object('capturedAmount',i.captured_amount,'priorRefundedAmount',i.refunded_amount)) returning id into v;
  insert into public.operational_events(service_request_id,actor_user_id,event_type,entity_type,entity_id,payload)
  values(i.service_request_id,p_admin_id,'finance.chargeback_opened','finance_chargeback',v,
    jsonb_build_object('amount',p_amount,'deadline',p_response_deadline,'payoutHeld',true));
  return v;
end $$;

create function public.t154_chargeback_record_evidence(p_admin_id uuid,p_case_id uuid,p_note text)
returns text language plpgsql security definer set search_path='' as $$
declare b public.finance_chargeback_cases%rowtype;
begin
  if not public.stage10_active_role(p_admin_id,'admin') then raise exception 'T154 chargeback forbidden'; end if;
  select * into b from public.finance_chargeback_cases where id=p_case_id for update;
  if b.id is null then raise exception 'T154 chargeback not found'; end if;
  if b.status not in ('open','evidence_submitted') then raise exception 'T154 chargeback closed'; end if;
  if p_note is null or length(btrim(p_note)) not between 10 and 4000 then raise exception 'T154 chargeback evidence required'; end if;
  update public.finance_chargeback_cases set status='evidence_submitted',evidence_note=btrim(p_note),evidence_recorded_at=clock_timestamp() where id=b.id;
  insert into public.operational_events(service_request_id,actor_user_id,event_type,entity_type,entity_id,payload)
  values(b.service_request_id,p_admin_id,'finance.chargeback_evidence','finance_chargeback',b.id,jsonb_build_object('lateSubmission',clock_timestamp()>b.response_deadline));
  return 'evidence_submitted';
end $$;

create function public.t154_chargeback_close(p_admin_id uuid,p_case_id uuid,p_outcome text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.finance_chargeback_cases%rowtype; i public.finance_payment_intents%rowtype; effect jsonb;
begin
  if not public.stage10_active_role(p_admin_id,'admin') then raise exception 'T154 chargeback forbidden'; end if;
  if p_outcome not in ('won','lost','cancelled') then raise exception 'T154 chargeback outcome invalid'; end if;
  if p_note is null or length(btrim(p_note)) not between 10 and 4000 then raise exception 'T154 chargeback reason required'; end if;
  select * into b from public.finance_chargeback_cases where id=p_case_id for update;
  if b.id is null then raise exception 'T154 chargeback not found'; end if;
  if b.status in ('won','lost','cancelled') then
    if b.status=p_outcome then return jsonb_build_object('status',b.status,'replay',true); end if;
    raise exception 'T154 chargeback closed';
  end if;
  select * into i from public.finance_payment_intents where id=b.intent_id;
  -- Financial effect is recorded, never executed here: a lost chargeback is money the bank already returned to the
  -- customer, so the platform must not refund it again and the payout stays held for an admin decision.
  effect:=b.financial_effect||jsonb_build_object('outcome',p_outcome,
    'customerReturnedByBank',case when p_outcome='lost' then b.amount else 0 end,'providerMutation',false);
  update public.finance_chargeback_cases set status=p_outcome,outcome_note=btrim(p_note),financial_effect=effect,
    closed_by=p_admin_id,closed_at=clock_timestamp() where id=b.id;
  insert into public.operational_events(service_request_id,actor_user_id,event_type,entity_type,entity_id,payload)
  values(b.service_request_id,p_admin_id,'finance.chargeback_closed','finance_chargeback',b.id,effect);
  return jsonb_build_object('status',p_outcome,'financialEffect',effect);
end $$;

-- Reminder feed: open cases whose response deadline is within p_within; each call records one reminder (audited).
create function public.t154_chargeback_due(p_within interval default interval '48 hours')
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
  with due as (
    update public.finance_chargeback_cases set reminder_count=reminder_count+1,last_reminded_at=clock_timestamp()
    where status in ('open','evidence_submitted') and response_deadline<=clock_timestamp()+p_within
      and (last_reminded_at is null or last_reminded_at<clock_timestamp()-interval '12 hours')
    returning id,service_request_id,response_deadline,status,reminder_count)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'requestId',service_request_id,'deadline',response_deadline,
    'overdue',response_deadline<clock_timestamp(),'status',status,'reminder',reminder_count) order by response_deadline),'[]'::jsonb) into r from due;
  return r;
end $$;

-- Duplicate-refund prevention: no admin refund finalization while a chargeback is open, or after the bank returned it.
create function t100_private.t154_g1_refund_vs_chargeback()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.action='refund' and exists(select 1 from public.finance_chargeback_cases b
       where b.service_request_id=new.service_request_id and b.status in ('open','evidence_submitted','lost'))
  then raise exception 'T154 chargeback open; refund blocked'; end if;
  return new;
end $$;
create trigger t154_g1_refund_vs_chargeback before insert on public.t100_finalizations
  for each row execute function t100_private.t154_g1_refund_vs_chargeback();

revoke all on function public.t154_chargeback_open(uuid,uuid,text,numeric,timestamptz,text) from public,anon,authenticated;
revoke all on function public.t154_chargeback_record_evidence(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.t154_chargeback_close(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.t154_chargeback_due(interval) from public,anon,authenticated;
grant execute on function public.t154_chargeback_open(uuid,uuid,text,numeric,timestamptz,text) to service_role;
grant execute on function public.t154_chargeback_record_evidence(uuid,uuid,text) to service_role;
grant execute on function public.t154_chargeback_close(uuid,uuid,text,text) to service_role;
grant execute on function public.t154_chargeback_due(interval) to service_role;
revoke all on function t100_private.t154_g1_refund_vs_chargeback() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.t154_payout_approve_gate(p_assignment_id uuid, p_target_key_sha256 text, p_submerchant_price_minor bigint, p_payout_minor bigint, p_assignment_revision integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.finance_payout_assignments%rowtype; it public.finance_payment_items%rowtype;
  i public.finance_payment_intents%rowtype; f public.t100_finalizations%rowtype; j public.service_jobs%rowtype;
  s public.finance_submerchants%rowtype; ev public.finance_marketplace_operations%rowtype; last_update timestamptz;
  now_ts timestamptz:=clock_timestamp();
begin
  select * into a from public.finance_payout_assignments where id=p_assignment_id;
  select * into it from public.finance_payment_items where id=a.item_id;
  select * into i from public.finance_payment_intents where id=it.intent_id;
  select * into f from public.t100_finalizations where id=a.finalization_id;
  select * into j from public.service_jobs where id=a.job_id;
  select * into s from public.finance_submerchants where id=a.target_submerchant_id;
  if not public.t154_payout_runtime_ready() then return 'marketplace_disabled'; end if;
  if a.id is null or a.state not in ('verified','approving') or a.assignment_revision<>p_assignment_revision
  then return 'assignment_not_verified'; end if;
  -- the target comes from the finalized job: finalization -> job -> technician -> active sub-merchant
  if f.id is null or f.action<>'distribute' or f.state<>'verified' or f.job_id is distinct from a.job_id
     or f.service_request_id<>it.service_request_id then return 'finalization_not_verified'; end if;
  if j.id is null or j.status<>'completed' or j.completed_at is null or j.technician_id is distinct from a.technician_id
     or exists(select 1 from public.service_jobs n where n.service_request_id=j.service_request_id and n.id<>j.id
               and n.status<>'cancelled' and n.created_at>j.created_at)
  then return 'wrong_technician'; end if;
  if s.id is null or s.role<>'technician' or s.status<>'active' or s.submerchant_key is null or s.last_verified_at is null
     or s.user_id is distinct from a.technician_id or s.environment<>it.environment
     or not public.stage10_active_role(s.user_id,'technician') then return 'target_not_eligible'; end if;
  if public.t154_key_sha256(s.submerchant_key) is distinct from p_target_key_sha256 then return 'wrong_technician'; end if;
  if exists(select 1 from public.finance_submerchants p where p.role='platform'
            and public.t154_key_sha256(p.submerchant_key)=p_target_key_sha256) then return 'platform_target_refused'; end if;
  if p_payout_minor is distinct from a.technician_minor or p_submerchant_price_minor is distinct from a.submerchant_price_minor
  then return 'wrong_amount'; end if;
  -- 24 h hold, database clock
  if now_ts<a.approve_not_before then return 'payout_hold_24h'; end if;
  -- payment financially settled under the marketplace model
  if i.id is null or i.provider<>'iyzico' or i.environment<>'sandbox'
     or public.t154_merchant_model_at(i.created_at)<>'marketplace' then return 'payment_not_marketplace'; end if;
  if i.status in ('partially_refunded','refunded')
     or exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.operation='refund')
  then return 'marketplace_refund_review'; end if;
  if i.status<>'captured' or i.captured_amount<=0 or not exists(select 1 from public.finance_iyzico_operations o
       where o.intent_id=i.id and o.state='succeeded' and o.signature_verified
         and o.operation=(case when it.purpose='service' then 'capture' else 'direct_charge' end))
  then return 'payment_not_captured'; end if;
  if exists(select 1 from public.finance_iyzico_operations o where o.intent_id=i.id and o.state in ('in_flight','unknown'))
  then return 'provider_operation_unresolved'; end if;
  if exists(select 1 from public.finance_reconciliation_issues r where r.intent_id=i.id and r.status='open')
  then return 'financial_dispute_open'; end if;
  if exists(select 1 from public.service_additional_cost_requests c where c.service_request_id=it.service_request_id
            and (c.status in ('pending_admin','pending_customer')
                 or (c.status='customer_accepted' and not exists(select 1 from public.finance_payment_intents x
                      where x.additional_cost_id=c.id and x.status='captured'))))
     or exists(select 1 from public.finance_payment_intents x where x.service_request_id=it.service_request_id
            and x.purpose='additional' and x.status in ('pending_authorization','authorized','capture_failed','requires_review'))
  then return 'additional_cost_undecided'; end if;
  if exists(select 1 from public.finance_marketplace_operations o where o.assignment_id=a.id
            and (o.state='in_flight' or (o.operation<>'item_retrieve' and o.state in ('unknown','accepted'))))
  then return 'marketplace_operation_unresolved'; end if;
  -- T154 G1 / D07: an open complaint or an unresolved warranty claim on this service holds the payout (no automatic
  -- refund, deduction or company expense; the admin decides). D10: an open or lost bank chargeback holds it as well.
  if exists(select 1 from public.service_complaints c where c.service_request_id=it.service_request_id and c.status='under_review')
     or exists(select 1 from public.service_warranty_claims w where w.service_request_id=it.service_request_id
               and w.status in ('under_review','accepted','correction_pending','correction_assigned'))
  then return 'complaint_review_hold'; end if;
  if exists(select 1 from public.finance_chargeback_cases b where b.service_request_id=it.service_request_id
            and b.status in ('open','evidence_submitted','lost'))
  then return 'chargeback_hold'; end if;
  -- fresh signed evidence of this assignment, newer than its last item_update, matching target and amounts
  select max(created_at) into last_update from public.finance_marketplace_operations
    where assignment_id=a.id and operation='item_update';
  select * into ev from public.finance_marketplace_operations where assignment_id=a.id and operation='item_retrieve'
    and state='succeeded' order by created_at desc, id desc limit 1;
  if ev.id is null or not ev.signature_verified or ev.operation_id is distinct from a.verified_evidence_operation_id
  then return 'evidence_missing'; end if;
  if last_update is not null and ev.created_at<=last_update then return 'evidence_missing'; end if;
  if now_ts-ev.updated_at>interval '10 minutes' then return 'evidence_stale'; end if;
  if ev.observed_payment_transaction_id is distinct from it.payment_transaction_id
     or ev.observed_key_sha256 is distinct from p_target_key_sha256
     or ev.observed_submerchant_price_minor is distinct from a.submerchant_price_minor
     or ev.observed_payout_minor is distinct from a.technician_minor
     or ev.observed_transaction_status is distinct from 1
     or ev.observed_phase not in ('AUTH','POST_AUTH') then return 'evidence_mismatch'; end if;
  return null;
end $function$;
