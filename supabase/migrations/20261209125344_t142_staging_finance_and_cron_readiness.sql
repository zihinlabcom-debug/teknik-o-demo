-- T142 TEST -> STAGING finance readiness.
-- Forward-only: no provider call is made by this migration.
begin;

create table public.t142_turkey_public_holidays(
  holiday_date date primary key,
  name text not null check(length(btrim(name)) between 2 and 160),
  source_url text not null check(source_url like 'https://%'),
  verified_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.t142_turkey_public_holidays enable row level security;
revoke all on public.t142_turkey_public_holidays from public,anon,authenticated,service_role;
grant select on public.t142_turkey_public_holidays to service_role;
-- Arife days are excluded as whole days. This is the customer-favourable interpretation
-- for a three-business-day admin deadline because the statutory holiday starts at 13:00.
insert into public.t142_turkey_public_holidays(holiday_date,name,source_url,verified_at)values
 ('2026-03-19','Ramazan Bayramı Arifesi','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-03-20','Ramazan Bayramı 1. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-03-21','Ramazan Bayramı 2. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-03-22','Ramazan Bayramı 3. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-05-26','Kurban Bayramı Arifesi','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-05-27','Kurban Bayramı 1. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-05-28','Kurban Bayramı 2. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-05-29','Kurban Bayramı 3. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2026-05-30','Kurban Bayramı 4. Gün','https://harmancik.meb.gov.tr/meb_iys_dosyalar/2025_10/27090127_bursailmem20252026calismatakvimi.pdf',clock_timestamp()),
 ('2027-03-08','Ramazan Bayramı Arifesi','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-03-09','Ramazan Bayramı 1. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-03-10','Ramazan Bayramı 2. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-03-11','Ramazan Bayramı 3. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-05-15','Kurban Bayramı Arifesi','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-05-16','Kurban Bayramı 1. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-05-17','Kurban Bayramı 2. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-05-18','Kurban Bayramı 3. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp()),
 ('2027-05-19','Kurban Bayramı 4. Gün','https://ekap.kik.gov.tr/EKAP/Vatandas/KurulKararGoster.aspx?KararId=171f2f60c369e8798480e21d3ca37b41009960dc6ff8d526cd9124e89f58ef50',clock_timestamp());

create function t100_private.t142_is_turkey_business_day(p_day date) returns boolean
language sql stable security definer set search_path='' as $$
 select extract(isodow from p_day) between 1 and 5
 and not (
   (extract(month from p_day),extract(day from p_day)) in ((1,1),(4,23),(5,1),(5,19),(7,15),(8,30),(10,28),(10,29))
   or exists(select 1 from public.t142_turkey_public_holidays h where h.holiday_date=p_day)
 )
$$;

create function t100_private.t142_add_turkey_business_days(p_from timestamptz,p_days integer) returns timestamptz
language plpgsql stable security definer set search_path='' as $$
declare v_day date:=(p_from at time zone 'Europe/Istanbul')::date;v_count integer:=0;
begin
 if p_days is null or p_days<1 or p_days>30 then raise exception 'T142 invalid business-day window';end if;
 while v_count<p_days loop
  v_day:=v_day+1;
  if t100_private.t142_is_turkey_business_day(v_day) then v_count:=v_count+1;end if;
 end loop;
 -- The deadline is the end of the third Turkish business day, represented as the next local midnight.
 return ((v_day+1)::timestamp at time zone 'Europe/Istanbul');
end$$;

create table public.t142_additional_cost_cases(
 id uuid primary key default gen_random_uuid(),
 additional_cost_id uuid not null unique references public.service_additional_cost_requests(id),
 service_request_id uuid not null references public.service_requests(id),
 job_id uuid not null references public.service_jobs(id),
 customer_id uuid not null references public.users(id),
 initial_intent_id uuid not null references public.finance_payment_intents(id),
 additional_intent_id uuid references public.finance_payment_intents(id),
 decision text not null check(decision in('accepted','rejected')),
 state text not null check(state in(
  'pending_initial_capture','awaiting_additional_authorization','ready_to_continue',
  'admin_review','pending_initial_cancel','pending_partial_capture','resolved_customer_favour',
  'resolved_partial_capture','unknown','requires_review'
 )),
 rejected_at timestamptz,
 admin_deadline timestamptz,
 action_amount numeric(12,2),
 action_operation_id text,
 action_reservation uuid,
 action_reserved_at timestamptz,
 additional_operation_id text,
 additional_reserved_at timestamptz,
 reconcile_attempts integer not null default 0 check(reconcile_attempts between 0 and 12),
 last_reconcile_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check((decision='rejected')=(rejected_at is not null and admin_deadline is not null)),
 check(action_amount is null or action_amount>0)
);
create index t142_additional_finance_queue_idx on public.t142_additional_cost_cases(state,created_at);
alter table public.t142_additional_cost_cases enable row level security;
revoke all on public.t142_additional_cost_cases from public,anon,authenticated,service_role;
grant select on public.t142_additional_cost_cases to service_role;

create table public.t142_additional_cost_admin_decisions(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null unique references public.t142_additional_cost_cases(id),
 admin_id uuid references public.users(id),
 decision text not null check(decision in('void','partial_capture','automatic_void')),
 capture_amount numeric(12,2),
 reason text not null check(length(btrim(reason)) between 20 and 2000),
 evidence_ids uuid[] not null,
 idempotency_key text not null check(length(idempotency_key) between 8 and 128),
 fingerprint text not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(admin_id,idempotency_key),
 check((decision='partial_capture')=(capture_amount is not null and capture_amount>0)),
 check(decision='automatic_void' or cardinality(evidence_ids) between 1 and 5)
);
alter table public.t142_additional_cost_admin_decisions enable row level security;
revoke all on public.t142_additional_cost_admin_decisions from public,anon,authenticated,service_role;
grant select on public.t142_additional_cost_admin_decisions to service_role;
create trigger t142_additional_decision_immutable before update or delete on public.t142_additional_cost_admin_decisions
for each row execute function public.stage10_reject_immutable_mutation();

create function t100_private.t142_case_finance_descriptor_matches(p_case_id uuid,p_operation_id text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  join public.finance_payment_intents i on i.id=c.initial_intent_id
  join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=p_operation_id
  left join public.t142_additional_cost_admin_decisions d on d.case_id=c.id
  where c.id=p_case_id and c.action_operation_id=p_operation_id
   and o.currency=i.currency and o.payment_id=i.provider_reference
   and(
    c.decision='accepted'and o.operation='capture'and o.provider_phase='POST_AUTH'and o.amount=i.amount
    or c.decision='rejected'and d.decision='partial_capture'and o.operation='capture'and o.provider_phase='POST_AUTH'and o.amount=d.capture_amount
    or c.decision='rejected'and d.decision in('void','automatic_void')and o.operation='cancel'and o.amount=i.amount
   )
 )
$$;

create function t100_private.t142_case_finance_evidence_verified(p_case_id uuid,p_operation_id text) returns boolean
language sql stable security definer set search_path='' as $$
 select t100_private.t142_case_finance_descriptor_matches(p_case_id,p_operation_id)and exists(
  select 1 from public.t142_additional_cost_cases c
  join public.finance_payment_intents i on i.id=c.initial_intent_id
  join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=p_operation_id
  left join public.t142_additional_cost_admin_decisions d on d.case_id=c.id
  where c.id=p_case_id and o.state='succeeded'and o.signature_verified
   and(
    c.decision='accepted'and i.status='captured'and i.captured_amount=i.amount and exists(
     select 1 from public.finance_transactions t where t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id
      and t.operation='capture'and t.status='succeeded'and t.amount=i.amount and t.currency=i.currency)
    or c.decision='rejected'and d.decision='partial_capture'and i.status='captured'and i.captured_amount=d.capture_amount and exists(
     select 1 from public.finance_transactions t where t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id
      and t.operation='capture'and t.status='succeeded'and t.amount=d.capture_amount and t.currency=i.currency)
    or c.decision='rejected'and d.decision in('void','automatic_void')and i.status='voided'and exists(
     select 1 from public.finance_transactions t where t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id
      and t.operation='void'and t.status='succeeded'and t.amount=i.authorized_amount and t.currency=i.currency)
   )
 )
$$;

create function t100_private.t142_additional_authorization_verified(p_case_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.t142_additional_cost_cases c
  join public.finance_payment_intents i on i.id=c.additional_intent_id
  where c.id=p_case_id and i.purpose='additional'and i.status='authorized'and i.authorized_amount=i.amount and i.refunded_amount=0
   and(
    i.provider='fake'and exists(select 1 from public.finance_transactions t where t.intent_id=i.id and t.operation='authorize'and t.status='succeeded'and t.amount=i.amount and t.currency=i.currency)
    or i.provider='iyzico'and exists(
     select 1 from public.finance_iyzico_operations o join public.finance_transactions t
      on t.intent_id=i.id and t.idempotency_key='iyzico:'||o.operation_id
     where o.intent_id=i.id and o.operation='authorize'and o.operation_id=c.additional_operation_id and o.state='succeeded'and o.signature_verified
      and o.provider_phase='PRE_AUTH'and o.amount=i.amount and o.currency=i.currency and o.payment_id=i.provider_reference
      and t.operation='authorize'and t.status='succeeded'and t.amount=i.amount and t.currency=i.currency)
   )
   and not exists(select 1 from public.finance_iyzico_operations u where u.intent_id=i.id and u.operation in('authorize','capture','cancel','refund')and u.state in('in_flight','unknown'))
 )
$$;

-- T111 normally requires a completed-service finalization for every successful
-- capture. T142 is the only earlier capture exception, and it remains bound to
-- the locked case reservation, verified provider operation and exact amount.
create or replace function t100_private.t111_guard_completion() returns trigger
language plpgsql security definer set search_path='' as $$
declare f public.t100_finalizations%rowtype;s text;
begin
 if tg_table_name='service_jobs'then
  if new.status='completed'and old.status is distinct from'completed'then
   select resolution into s from public.t100_completion_reports where job_id=new.id;
   perform t100_private.t111_assert_completion(new.id,s);
  end if;
 elsif tg_table_name='t100_finalizations'then
  if new.action='distribute'then perform t100_private.t111_assert_completion(new.job_id,new.source);end if;
 elsif tg_table_name='finance_transactions'then
  if new.operation='capture'and new.status='succeeded'then
   if exists(
    select 1 from public.t142_additional_cost_cases c
    join public.finance_payment_intents i on i.id=c.initial_intent_id
    join public.finance_iyzico_operations o on o.intent_id=i.id and o.operation_id=c.action_operation_id
    left join public.t142_additional_cost_admin_decisions d on d.case_id=c.id
    where c.initial_intent_id=new.intent_id and c.action_reservation is not null
     and c.state in('pending_initial_capture','pending_partial_capture')
     and o.operation='capture'and o.state='succeeded'and o.signature_verified and o.provider_phase='POST_AUTH'
     and o.currency=i.currency and o.payment_id=i.provider_reference
     and new.idempotency_key='iyzico:'||o.operation_id and new.currency=i.currency
     and new.amount=case when c.state='pending_partial_capture'then d.capture_amount else i.amount end
     and o.amount=new.amount
   )then return new;end if;
   select * into f from public.t100_finalizations where service_request_id=new.service_request_id;
   if f.action='cancel'then
    if(new.metadata->>'purpose'is distinct from'cancellation_fee'and not coalesce((
      f.multi_payment and new.metadata->>'provider'='fake'and new.metadata->>'finalizationId'=f.id::text
      and exists(select 1 from public.t103_finance_parts p join public.finance_payment_intents i on i.id=p.intent_id
       where p.finalization_id=f.id and p.intent_id=new.intent_id and p.operation='capture'and p.state='pending'and p.amount=new.amount
        and new.metadata->>'partId'=p.id::text and new.idempotency_key='t103-part:'||p.id::text
        and i.service_request_id=f.service_request_id and i.provider='fake'and i.environment='sandbox')
     ),false))or f.amount<=0 or new.amount<=0 or new.currency<>'TRY'
     or f.amount>least(100,public.t100_approved_total(f.service_request_id))
     or coalesce((select sum(t.amount)from public.finance_transactions t where t.service_request_id=f.service_request_id and t.operation='capture'and t.status='succeeded'and t.id<>new.id),0)+new.amount>f.amount
    then raise exception 'T111 verified cancellation fee capture required';end if;
    return new;
   end if;
   if f.id is null or f.action<>'distribute'then raise exception 'T111 service capture requires finalization';end if;
   perform t100_private.t111_assert_completion(f.job_id,f.source);
  end if;
 elsif tg_table_name='t100_distribution_simulations'and new.purpose='service'then
  select * into f from public.t100_finalizations where id=new.finalization_id;
  if f.id is null or f.action<>'distribute'or f.state<>'verified'then raise exception 'T111 distribution requires verified completion';end if;
  perform t100_private.t111_assert_completion(f.job_id,f.source);
 end if;
 return new;
end$$;

alter function t100_private.fee_scope(uuid,numeric)rename to pre_t142_fee_scope;
create function t100_private.fee_scope(p_intent uuid,p_amount numeric)returns boolean
language sql stable security definer set search_path=''as $$
 select t100_private.pre_t142_fee_scope(p_intent,p_amount)or exists(
  select 1 from public.t142_additional_cost_cases c
  join public.t142_additional_cost_admin_decisions d on d.case_id=c.id and d.decision='partial_capture'
  where c.initial_intent_id=p_intent and c.state='pending_partial_capture'and c.action_reservation is not null
   and c.action_amount=p_amount and d.capture_amount=p_amount
 )
$$;

create function t100_private.t142_guard_rejected_cost_work() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_job_id uuid;
begin
 if tg_table_name='service_jobs'then v_job_id:=new.id;else v_job_id:=new.job_id;end if;
 if exists(select 1 from public.t142_additional_cost_cases c where c.job_id=v_job_id
  and c.decision='rejected' and c.state in('admin_review','pending_initial_cancel','pending_partial_capture','unknown','requires_review'))
 then raise exception 'T142 additional cost review pauses service progress';end if;
 return new;
end$$;
create trigger t142_pause_job_progress before update of status on public.service_jobs
for each row when(old.status is distinct from new.status) execute function t100_private.t142_guard_rejected_cost_work();
create trigger t142_pause_completion_report before insert or update on public.t100_completion_reports
for each row execute function t100_private.t142_guard_rejected_cost_work();

create or replace function public.stage10_customer_decide_additional_cost(
 p_id uuid,p_customer_id uuid,p_accept boolean,p_expected_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_cost public.service_additional_cost_requests%rowtype;v_initial public.finance_payment_intents%rowtype;
 v_additional jsonb;v_additional_id uuid;v_result text;v_now timestamptz:=clock_timestamp();
begin
 select * into v_cost from public.service_additional_cost_requests where id=p_id;
 if v_cost.id is null then raise exception 'Additional cost request not found';end if;
 perform 1 from public.service_requests where id=v_cost.service_request_id for update;
 if exists(select 1 from public.t100_finalizations where service_request_id=v_cost.service_request_id)then raise exception 'T103 service resolution reserved';end if;
 v_result:=t100_private.pre_t103_cost_decision(p_id,p_customer_id,p_accept,p_expected_version);
 select * into v_cost from public.service_additional_cost_requests where id=p_id;
 select * into v_initial from public.finance_payment_intents where service_request_id=v_cost.service_request_id and purpose='initial' for update;
 if v_initial.id is null or v_initial.status not in('authorized','capture_failed','requires_review') then raise exception 'T142 verified initial authorization required';end if;
 if p_accept then
  v_additional:=public.t103_ensure_additional_intent(p_id,p_customer_id,v_cost.version,false);
  v_additional_id:=(v_additional->>'intentId')::uuid;
  insert into public.t142_additional_cost_cases(additional_cost_id,service_request_id,job_id,customer_id,initial_intent_id,additional_intent_id,decision,state,action_amount)
  values(v_cost.id,v_cost.service_request_id,v_cost.job_id,p_customer_id,v_initial.id,v_additional_id,'accepted','pending_initial_capture',v_initial.amount);
 else
  insert into public.t142_additional_cost_cases(additional_cost_id,service_request_id,job_id,customer_id,initial_intent_id,decision,state,rejected_at,admin_deadline)
  values(v_cost.id,v_cost.service_request_id,v_cost.job_id,p_customer_id,v_initial.id,'rejected','admin_review',v_now,t100_private.t142_add_turkey_business_days(v_now,3));
  insert into public.operational_events(service_request_id,job_id,actor_user_id,event_type,entity_type,entity_id,payload)
  values(v_cost.service_request_id,v_cost.job_id,p_customer_id,'additional_cost.admin_review_required','additional_cost',v_cost.id,
   jsonb_build_object('rejectedAt',v_now,'deadline',t100_private.t142_add_turkey_business_days(v_now,3)));
 end if;
 return v_result;
end$$;

create function public.t142_admin_decide_rejected_cost(
 p_case_id uuid,p_admin_id uuid,p_decision text,p_capture_amount numeric,p_reason text,p_evidence_ids uuid[],p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.t142_additional_cost_cases%rowtype;i public.finance_payment_intents%rowtype;d public.t142_additional_cost_admin_decisions%rowtype;v_fp text;
begin
 perform t100_private.assert_actor(p_admin_id,'admin');
 if p_decision not in('void','partial_capture') or p_reason is null or length(btrim(p_reason)) not between 20 and 2000
  or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 or p_evidence_ids is null
  or cardinality(p_evidence_ids) not between 1 and 5 or cardinality(p_evidence_ids)<>(select count(distinct x)from unnest(p_evidence_ids)x)
 then raise exception 'T142 reason, evidence and decision required';end if;
 select * into c from public.t142_additional_cost_cases where id=p_case_id for update;
 if c.id is null or c.decision<>'rejected' then raise exception 'T142 rejected case not found';end if;
 select * into i from public.finance_payment_intents where id=c.initial_intent_id for update;
 if p_decision='partial_capture' and(p_capture_amount is null or p_capture_amount<=0 or p_capture_amount>i.amount)then raise exception 'T142 partial capture amount invalid';end if;
 if exists(select 1 from unnest(p_evidence_ids)e where not exists(select 1 from public.service_case_evidence x where x.id=e and x.additional_cost_request_id=c.additional_cost_id))
 then raise exception 'T142 evidence mismatch';end if;
 v_fp:=md5(jsonb_build_object('case',p_case_id,'decision',p_decision,'amount',p_capture_amount,'reason',btrim(p_reason),'evidence',(select jsonb_agg(x order by x)from unnest(p_evidence_ids)x))::text);
 select * into d from public.t142_additional_cost_admin_decisions where admin_id=p_admin_id and idempotency_key=p_idempotency_key;
 if found then if d.fingerprint<>v_fp then raise exception 'T142 idempotency conflict';end if;return jsonb_build_object('decisionId',d.id,'state',c.state);end if;
  if c.admin_deadline<=clock_timestamp()then
   insert into public.t142_additional_cost_admin_decisions(case_id,decision,reason,evidence_ids,idempotency_key,fingerprint)
   values(c.id,'automatic_void','Üç Türkiye iş günü içinde yönetici kararı verilmedi; müşteri lehine provizyon iptali başlatıldı.','{}','automatic-void:'||c.id::text,md5('automatic-void:'||c.id::text))
   on conflict(case_id)do nothing returning * into d;
   if d.id is null then select * into d from public.t142_additional_cost_admin_decisions where case_id=c.id;end if;
   if d.decision<>'automatic_void'then raise exception 'T142 decision conflict';end if;
   update public.t142_additional_cost_cases set state='pending_initial_cancel',updated_at=clock_timestamp()where id=c.id and state='admin_review';
   return jsonb_build_object('decisionId',d.id,'state','pending_initial_cancel','timedOut',true);
  end if;
  if c.state<>'admin_review' or exists(select 1 from public.t142_additional_cost_admin_decisions where case_id=c.id)then raise exception 'T142 decision conflict';end if;
 insert into public.t142_additional_cost_admin_decisions(case_id,admin_id,decision,capture_amount,reason,evidence_ids,idempotency_key,fingerprint)
 values(c.id,p_admin_id,p_decision,p_capture_amount,btrim(p_reason),p_evidence_ids,p_idempotency_key,v_fp)returning * into d;
 update public.t142_additional_cost_cases set state=case when p_decision='void'then'pending_initial_cancel'else'pending_partial_capture'end,
  action_amount=case when p_decision='partial_capture'then p_capture_amount else null end,updated_at=clock_timestamp() where id=c.id;
 return jsonb_build_object('decisionId',d.id,'state',case when p_decision='void'then'pending_initial_cancel'else'pending_partial_capture'end);
end$$;

create function public.t142_additional_review_tick(p_now timestamptz default clock_timestamp(),p_limit integer default 50) returns integer
language plpgsql security definer set search_path='' as $$
declare c public.t142_additional_cost_cases%rowtype;v_count integer:=0;v_key text;
begin
 if p_limit not between 1 and 500 then raise exception 'T142 invalid limit';end if;
 for c in select * from public.t142_additional_cost_cases where state='admin_review'and admin_deadline<=p_now order by admin_deadline,id for update skip locked limit p_limit loop
  v_key:='automatic-void:'||c.id::text;
  insert into public.t142_additional_cost_admin_decisions(case_id,decision,reason,evidence_ids,idempotency_key,fingerprint)
  values(c.id,'automatic_void','Üç Türkiye iş günü içinde yönetici kararı verilmedi; müşteri lehine provizyon iptali başlatıldı.','{}',v_key,md5(v_key))
  on conflict(case_id)do nothing;
  if found then
   update public.t142_additional_cost_cases set state='pending_initial_cancel',updated_at=clock_timestamp()where id=c.id;
   insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
   values(c.service_request_id,c.job_id,'additional_cost.review_timeout','additional_cost',c.additional_cost_id,jsonb_build_object('deadline',c.admin_deadline));
   v_count:=v_count+1;
  end if;
 end loop;return v_count;
end$$;

create function public.t142_pending_additional_finance_queue(p_limit integer default 50) returns table(
 id uuid,service_request_id uuid,job_id uuid,customer_id uuid,intent_id uuid,provider text,action text,amount numeric,original_operation_id text
) language sql stable security definer set search_path='' as $$
 select c.id,c.service_request_id,c.job_id,c.customer_id,c.initial_intent_id,i.provider,
  case c.state when'pending_initial_capture'then'capture_initial'when'pending_initial_cancel'then'cancel_initial'
   when'pending_partial_capture'then'capture_partial'else'reconcile_capture'end,
  case when c.state='pending_partial_capture'then c.action_amount else i.amount end,c.action_operation_id
 from public.t142_additional_cost_cases c join public.finance_payment_intents i on i.id=c.initial_intent_id
 where(c.state in('pending_initial_capture','pending_initial_cancel','pending_partial_capture')or
  c.state='unknown'and c.reconcile_attempts<12 and(c.last_reconcile_at is null or c.last_reconcile_at<clock_timestamp()-interval'5 minutes')and
  exists(select 1 from public.finance_iyzico_operations o where o.intent_id=c.initial_intent_id and o.operation_id=c.action_operation_id and o.operation='capture'))
 and c.action_reservation is null
 order by c.created_at,c.id limit greatest(1,least(coalesce(p_limit,50),500))
$$;

create function public.t142_claim_additional_finance_action(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.t142_additional_cost_cases%rowtype;i public.finance_payment_intents%rowtype;v_res uuid:=gen_random_uuid();v_action text;
begin
 select * into c from public.t142_additional_cost_cases where id=p_id for update;
 if c.id is null then raise exception 'T142 case not found';end if;
 if c.state not in('pending_initial_capture','pending_initial_cancel','pending_partial_capture','unknown')or c.action_reservation is not null
 then return jsonb_build_object('claimed',false,'state',c.state);end if;
 select * into i from public.finance_payment_intents where id=c.initial_intent_id;
 v_action:=case c.state when'pending_initial_capture'then'capture_initial'when'pending_initial_cancel'then'cancel_initial'
  when'pending_partial_capture'then'capture_partial'else'reconcile_capture'end;
 if v_action='reconcile_capture'and(c.reconcile_attempts>=12 or c.last_reconcile_at is not null and c.last_reconcile_at>=clock_timestamp()-interval'5 minutes'
  or not exists(select 1 from public.finance_iyzico_operations o where o.intent_id=c.initial_intent_id and o.operation_id=c.action_operation_id and o.operation='capture'))
 then return jsonb_build_object('claimed',false,'state',c.state);end if;
 update public.t142_additional_cost_cases set action_reservation=v_res,action_reserved_at=clock_timestamp(),updated_at=clock_timestamp(),
  reconcile_attempts=reconcile_attempts+case when v_action='reconcile_capture'then 1 else 0 end,
  last_reconcile_at=case when v_action='reconcile_capture'then clock_timestamp()else last_reconcile_at end where id=c.id;
 return jsonb_build_object('claimed',true,'reservation',v_res,'id',c.id,'intentId',i.id,'customerId',c.customer_id,'jobId',c.job_id,'provider',i.provider,'action',v_action,'amount',case when v_action='capture_partial'then c.action_amount else i.amount end,'originalOperationId',c.action_operation_id);
end$$;

create function public.t142_expire_additional_finance_reservations() returns integer
language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 -- No bound operation means the provider call could not have started and the action is safely claimable.
 update public.t142_additional_cost_cases set action_reservation=null,action_reserved_at=null,updated_at=clock_timestamp()
 where action_reservation is not null and action_reserved_at<clock_timestamp()-interval'10 minutes'and action_operation_id is null;
 -- Once an operation id was bound, a lost response is uncertain and must be reconciled, never replayed.
 update public.t142_additional_cost_cases set state='unknown',action_reservation=null,action_reserved_at=null,updated_at=clock_timestamp()
 where action_reservation is not null and action_reserved_at<clock_timestamp()-interval'10 minutes'and action_operation_id is not null;
 get diagnostics v_count=row_count;return v_count;
end$$;

create function public.t142_bind_additional_finance_operation(p_id uuid,p_reservation uuid,p_operation_id text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_operation_id is null or length(p_operation_id)not between 8 and 128 then raise exception 'T142 invalid operation id';end if;
 update public.t142_additional_cost_cases set action_operation_id=p_operation_id,updated_at=clock_timestamp()
 where id=p_id and action_reservation=p_reservation and action_operation_id is null;
 if not found then raise exception 'T142 action reservation lost';end if;
end$$;

create function public.t142_record_additional_finance_result(p_id uuid,p_reservation uuid,p_operation_id text,p_outcome text) returns text
language plpgsql security definer set search_path='' as $$
declare c public.t142_additional_cost_cases%rowtype;o public.finance_iyzico_operations%rowtype;v_next text;
begin
 select * into c from public.t142_additional_cost_cases where id=p_id and action_reservation=p_reservation for update;
 if c.id is null or c.action_operation_id is distinct from p_operation_id then raise exception 'T142 action identity mismatch';end if;
 select * into o from public.finance_iyzico_operations where intent_id=c.initial_intent_id and operation_id=p_operation_id;
 if p_outcome='unknown'then
  -- Payment detail can safely reconcile capture. Cancel/refund ambiguity is escalated because
  -- the provider contract does not prove a terminal VOID from a generic payment-detail read.
  v_next:=case when o.operation='capture'and c.reconcile_attempts<12 then'unknown'else'requires_review'end;
  elsif p_outcome='declined'then
   v_next:=case when o.state='declined'and o.signature_verified and t100_private.t142_case_finance_descriptor_matches(c.id,p_operation_id)then'requires_review'else'unknown'end;
  elsif p_outcome<>'succeeded'then v_next:='requires_review';
 else
   if not t100_private.t142_case_finance_evidence_verified(c.id,p_operation_id)then raise exception 'T142 verified provider result required';end if;
   v_next:=case when c.decision='accepted'and t100_private.t142_additional_authorization_verified(c.id)then'ready_to_continue'
    when c.decision='accepted'then'awaiting_additional_authorization'
   when exists(select 1 from public.t142_additional_cost_admin_decisions d where d.case_id=c.id and d.decision in('void','automatic_void'))then'resolved_customer_favour'
   else'resolved_partial_capture'end;
 end if;
 update public.t142_additional_cost_cases set state=v_next,action_reservation=null,action_reserved_at=null,updated_at=clock_timestamp()where id=c.id;
 return v_next;
end$$;

create function public.t142_reconcile_additional_finance_actions() returns integer
language plpgsql security definer set search_path='' as $$
declare c public.t142_additional_cost_cases%rowtype;o public.finance_iyzico_operations%rowtype;v_count integer:=0;v_next text;
begin
 for c in select * from public.t142_additional_cost_cases where state='unknown'and action_operation_id is not null for update skip locked loop
  select * into o from public.finance_iyzico_operations where intent_id=c.initial_intent_id and operation_id=c.action_operation_id;
   if o.state='succeeded'and t100_private.t142_case_finance_evidence_verified(c.id,c.action_operation_id)then
    v_next:=case when c.decision='accepted'and t100_private.t142_additional_authorization_verified(c.id)then'ready_to_continue'
     when c.decision='accepted'then'awaiting_additional_authorization'
     when exists(select 1 from public.t142_additional_cost_admin_decisions d where d.case_id=c.id and d.decision in('void','automatic_void'))then'resolved_customer_favour'
     else'resolved_partial_capture'end;
   update public.t142_additional_cost_cases set state=v_next,updated_at=clock_timestamp()where id=c.id;v_count:=v_count+1;
   elsif o.state in('succeeded','declined')then
    update public.t142_additional_cost_cases set state='requires_review',updated_at=clock_timestamp()where id=c.id;v_count:=v_count+1;
  end if;
 end loop;return v_count;
end$$;

create function t100_private.t142_additional_authorized() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.purpose='additional'and new.status='authorized'then
  update public.t142_additional_cost_cases set state='ready_to_continue',updated_at=clock_timestamp()
   where additional_intent_id=new.id and state='awaiting_additional_authorization'
    and t100_private.t142_case_finance_evidence_verified(id,action_operation_id)
    and t100_private.t142_additional_authorization_verified(id);
 end if;return null;
end$$;
create constraint trigger t142_additional_authorized after update on public.finance_payment_intents
deferrable initially deferred for each row execute function t100_private.t142_additional_authorized();

-- A verified T142 rejected-cost capture happens while the job is paused, before the
-- legacy completed-job settlement point. Keep that exception at the apply boundary and
-- require the immutable T142 reservation plus the exact signed provider evidence.
alter function public.finance_apply_iyzico_operation(uuid,text)set schema t100_private;
alter function t100_private.finance_apply_iyzico_operation(uuid,text)rename to pre_t142_apply;
create function public.finance_apply_iyzico_operation(p_intent_id uuid,p_operation_id text)returns jsonb
language plpgsql security definer set search_path=''as $$
declare c public.t142_additional_cost_cases%rowtype;i public.finance_payment_intents%rowtype;
 o public.finance_iyzico_operations%rowtype;t public.finance_transactions%rowtype;
begin
 select*into i from public.finance_payment_intents where id=p_intent_id for update;
 select*into c from public.t142_additional_cost_cases where initial_intent_id=p_intent_id and action_operation_id=p_operation_id for update;
 if c.id is null then return t100_private.pre_t142_apply(p_intent_id,p_operation_id);end if;
 select*into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id for update;
 select*into t from public.finance_transactions where intent_id=p_intent_id and idempotency_key='iyzico:'||p_operation_id;
 if t.id is not null then return jsonb_build_object('intentId',i.id,'intentStatus',i.status,'transactionId',t.id,'idempotentReplay',true);end if;
 if o.operation<>'capture'or o.state<>'succeeded'or not o.signature_verified or o.provider_phase<>'POST_AUTH'
  or not t100_private.t142_case_finance_descriptor_matches(c.id,p_operation_id)
  or i.status not in('authorized','capture_failed','requires_review')or i.captured_amount<>0
 then return t100_private.pre_t142_apply(p_intent_id,p_operation_id);end if;
 update public.finance_payment_intents set status='captured',captured_amount=o.amount,captured_at=clock_timestamp()
 where id=i.id returning*into i;
 insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,provider_reference,metadata)
 values(i.id,i.service_request_id,'capture','succeeded',o.amount,i.currency,'iyzico:'||o.operation_id,o.payment_id,
  jsonb_build_object('purpose','t142_rejected_additional_cost','caseId',c.id,'providerOperationId',o.operation_id,'jobId',c.job_id))returning*into t;
 insert into public.finance_ledger_entries(transaction_id,intent_id,service_request_id,account,direction,amount,currency)values
  (t.id,i.id,i.service_request_id,'provider_clearing','debit',t.amount,t.currency),
  (t.id,i.id,i.service_request_id,'service_settlement','credit',t.amount,t.currency);
 insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
 values(i.service_request_id,c.job_id,'finance.iyzico_capture_succeeded','finance_transaction',t.id,
  jsonb_build_object('intent_id',i.id,'operation_id',o.operation_id,'t142_case_id',c.id));
 return jsonb_build_object('intentId',i.id,'intentStatus',i.status,'transactionId',t.id,'idempotentReplay',false);
end$$;
revoke all on function public.finance_apply_iyzico_operation(uuid,text) from public,anon,authenticated;
grant execute on function public.finance_apply_iyzico_operation(uuid,text) to service_role;

-- The provider admission boundary enforces T142 ordering even when an API, worker or
-- future caller bypasses the current UI. T142-reserved initial mutations bypass only
-- the older T103 finalization reservation, never the core provider identity checks.
alter function public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)set schema t100_private;
alter function t100_private.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text)rename to pre_t142_claim;
create function public.finance_iyzico_claim_operation(
 p_intent_id uuid,p_service_request_id uuid,p_customer_id uuid,p_job_id uuid,p_operation text,p_operation_id text,
 p_business_operation_key text,p_conversation_id text,p_fingerprint text,p_amount numeric,p_currency text,p_basket_id text,
 p_payment_id text,p_payment_transaction_id text,p_payment_conversation_id text
)returns jsonb language plpgsql security definer set search_path=''as $$
declare c public.t142_additional_cost_cases%rowtype;i public.finance_payment_intents%rowtype;v_expected text;v_amount numeric;
begin
 perform 1 from public.service_requests where id=p_service_request_id for update;
 select * into i from public.finance_payment_intents where id=p_intent_id for update;
 if i.id is null then raise exception 'T142 finance intent not found';end if;
 select * into c from public.t142_additional_cost_cases
 where initial_intent_id=p_intent_id and action_operation_id=p_operation_id for update;
 if c.id is not null then
  v_expected:=case when c.state='pending_initial_cancel'then'cancel'when c.state in('pending_initial_capture','pending_partial_capture')then'capture'else null end;
  v_amount:=case when c.state='pending_partial_capture'then c.action_amount else i.amount end;
  if c.action_reservation is null or v_expected is null or p_operation<>v_expected or p_amount is distinct from v_amount
   or p_service_request_id is distinct from c.service_request_id or p_customer_id is distinct from c.customer_id or p_job_id is distinct from c.job_id
  then raise exception 'T142 finance action reservation mismatch';end if;
  return t100_private.t103_claim_core(p_intent_id,p_service_request_id,p_customer_id,p_job_id,p_operation,p_operation_id,p_business_operation_key,p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,p_payment_id,p_payment_transaction_id,p_payment_conversation_id);
 end if;
 if i.purpose='additional'and p_operation='authorize'then
  select * into c from public.t142_additional_cost_cases where additional_intent_id=i.id for update;
  if c.id is not null and(c.state<>'awaiting_additional_authorization'or not t100_private.t142_case_finance_evidence_verified(c.id,c.action_operation_id))
  then raise exception 'T142 verified initial POST_AUTH required before additional authorization';end if;
  if c.id is not null and c.additional_operation_id is not null and c.additional_operation_id<>p_operation_id
  then raise exception 'T142 additional authorization already reserved';end if;
  if c.id is not null and c.additional_operation_id is null then
   update public.t142_additional_cost_cases set additional_operation_id=p_operation_id,additional_reserved_at=clock_timestamp(),updated_at=clock_timestamp()
   where id=c.id and additional_operation_id is null;
   if not found then raise exception 'T142 additional authorization reservation lost';end if;
  end if;
 end if;
 return t100_private.pre_t142_claim(p_intent_id,p_service_request_id,p_customer_id,p_job_id,p_operation,p_operation_id,p_business_operation_key,p_conversation_id,p_fingerprint,p_amount,p_currency,p_basket_id,p_payment_id,p_payment_transaction_id,p_payment_conversation_id);
end$$;
revoke all on function public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finance_iyzico_claim_operation(uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,text,text,text,text,text) to service_role;

-- The pre-T142 admin resolver cannot express an evidence-backed provider decision and must
-- not remain as a bypass around the immutable T142 decision record.
create or replace function public.stage10_admin_resolve_rejected_cost(
 p_id uuid,p_admin_id uuid,p_continue boolean,p_reason text,p_expected_version integer
) returns text language plpgsql security definer set search_path='' as $$
begin
 raise exception 'T142 evidence-backed finance decision required';
end$$;
revoke all on function public.stage10_admin_resolve_rejected_cost(uuid,uuid,boolean,text,integer) from public,anon,authenticated;
grant execute on function public.stage10_admin_resolve_rejected_cost(uuid,uuid,boolean,text,integer) to service_role;

-- Keep the existing actor/ownership checks in the established request-state function and
-- add only customer-safe additional-cost progress fields to the returned model.
alter function public.t100_request_state(uuid,uuid) set schema t100_private;
alter function t100_private.t100_request_state(uuid,uuid) rename to pre_t142_request_state;
revoke all on function t100_private.pre_t142_request_state(uuid,uuid) from public,anon,authenticated,service_role;
create function public.t100_request_state(p_request_id uuid,p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;cost_case public.t142_additional_cost_cases%rowtype;
begin
 result:=t100_private.pre_t142_request_state(p_request_id,p_actor_id);
 select c.* into cost_case from public.t142_additional_cost_cases c
 where c.service_request_id=p_request_id order by c.created_at desc limit 1;
 return result||jsonb_build_object('additionalCostDecision',case when cost_case.id is null then null else jsonb_build_object(
  'id',cost_case.id,'state',cost_case.state,'decision',cost_case.decision,
  'reviewDeadline',cost_case.admin_deadline,'workPaused',cost_case.state in('admin_review','pending_initial_cancel','pending_partial_capture','unknown','requires_review'),
  'additionalAuthorizationRequired',cost_case.state='awaiting_additional_authorization'
 )end);
end$$;
revoke all on function public.t100_request_state(uuid,uuid) from public,anon,authenticated;
grant execute on function public.t100_request_state(uuid,uuid) to service_role;

do $acl$ declare f record;begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public'and p.proname like't142_%'loop
  execute'revoke all on function '||f.signature||' from public,anon,authenticated';
  execute'grant execute on function '||f.signature||' to service_role';
 end loop;
end$acl$;
revoke all on all functions in schema t100_private from public,anon,authenticated,service_role;
commit;
