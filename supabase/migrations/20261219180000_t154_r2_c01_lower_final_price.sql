-- T154 G1 R2 / C01 (locked founder decision): the technician may report that the service was completed for a LOWER
-- final price, inside the normal "İşi Tamamladım" flow. No separate customer price approval is created; the customer
-- is notified and keeps the normal 24-hour completion review / complaint right. Nothing is captured by the report
-- itself: the T100 finalization (customer YES, timeout or admin) captures the final amount from the existing PRE_AUTH
-- (partial POST_AUTH). The unused part of the authorization is released by the bank under the provider rules; it is
-- recorded as NOT provider-verified (iyzico exposes no release confirmation), never as a money movement.
-- The approved total (quote + accepted additional costs) and every funding check that compares it with the PRE_AUTH stay
-- unchanged; only the amount of the distribute finalization is set to the live final price (trigger below).
-- Commission comes from the existing split policy on the captured amount (no rate is hard-coded here).
-- Guards: amount > 0, at most 2 decimals, strictly below the approved total (equal = normal completion, higher =
-- additional-cost flow); reason required; refused when any additional cost exists on the request (no double capture
-- or mixed distribution); after the report the existing H-13 closure refuses new additional costs.

create table public.t154_final_price_reports(
  job_id uuid primary key references public.service_jobs(id),
  service_request_id uuid not null references public.service_requests(id),
  technician_id uuid not null references public.users(id),
  report_version uuid not null,
  approved_amount numeric(12,2) not null check(approved_amount>0),
  final_amount numeric(12,2) not null check(final_amount>0),
  reason text not null check(length(btrim(reason)) between 10 and 1000),
  authorization_remainder numeric(12,2),
  remainder_status text not null default 'not_applicable'
    check(remainder_status in('not_applicable','bank_release_unverified')),
  created_at timestamptz not null default clock_timestamp(),
  check(final_amount<approved_amount),
  unique(service_request_id)
);
alter table public.t154_final_price_reports enable row level security;
revoke all on public.t154_final_price_reports from public,anon,authenticated;
grant select on public.t154_final_price_reports to service_role;

create function public.t154_complete_service_job_with_final_price(
  p_job_id uuid,p_technician_id uuid,p_final_amount numeric,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.service_jobs%rowtype; existing public.t154_final_price_reports%rowtype;
  rep public.t100_completion_reports%rowtype; approved numeric; v_reason text:=btrim(coalesce(p_reason,''));
begin
  perform t100_private.assert_actor(p_technician_id,'technician');
  select * into j from public.service_jobs where id=p_job_id;
  if not found or j.technician_id<>p_technician_id then raise exception 'T100 forbidden'; end if;
  perform 1 from public.service_requests where id=j.service_request_id for update;   -- T100 lock order: request, job
  select * into j from public.service_jobs where id=p_job_id for update;
  select * into existing from public.t154_final_price_reports where service_request_id=j.service_request_id;
  if found then
    if existing.job_id=p_job_id and existing.final_amount=p_final_amount and existing.reason=v_reason then
      return jsonb_build_object('jobId',p_job_id,'finalAmount',existing.final_amount,'approvedAmount',existing.approved_amount,'replay',true);
    end if;
    raise exception 'T154 final price already reported';
  end if;
  if exists(select 1 from public.t100_completion_reports where job_id=p_job_id and voided_at is null)
  then raise exception 'T154 completion already reported; final price closed'; end if;
  if public.t103_is_multi(j.service_request_id)
     or exists(select 1 from public.service_additional_cost_requests a where a.service_request_id=j.service_request_id
               and a.status not in('admin_rejected','customer_rejected','admin_cancelled'))
     or exists(select 1 from public.t142_additional_cost_cases c where c.service_request_id=j.service_request_id)
  then raise exception 'T154 final price not available with additional cost'; end if;
  if p_final_amount is null or p_final_amount<=0 or p_final_amount<>round(p_final_amount,2)
  then raise exception 'T154 final price invalid'; end if;
  approved:=public.t100_approved_total(j.service_request_id);
  if approved is null or approved<=0 then raise exception 'T100 approved price required'; end if;
  if p_final_amount>=approved then raise exception 'T154 final price must be lower than approved price'; end if;
  if length(v_reason) not between 10 and 1000 then raise exception 'T154 final price reason required'; end if;
  perform public.complete_service_job(p_job_id,p_technician_id);   -- appointment / date / ownership rules unchanged
  select * into rep from public.t100_completion_reports where job_id=p_job_id and voided_at is null;
  if rep.job_id is null then raise exception 'T100 completion report missing'; end if;
  insert into public.t154_final_price_reports(job_id,service_request_id,technician_id,report_version,approved_amount,final_amount,reason)
  values(p_job_id,j.service_request_id,p_technician_id,rep.report_version,approved,p_final_amount,v_reason);
  insert into public.operational_events(service_request_id,job_id,actor_user_id,event_type,entity_type,entity_id,payload)
  values(j.service_request_id,p_job_id,p_technician_id,'service.final_price_reduced','service_job',p_job_id,
    jsonb_build_object('approvedAmount',approved,'finalAmount',p_final_amount,'reason',v_reason,
      'customerReviewDeadline',rep.deadline,'separateApprovalRequired',false));
  return jsonb_build_object('jobId',p_job_id,'finalAmount',p_final_amount,'approvedAmount',approved,'replay',false);
end $$;
revoke all on function public.t154_complete_service_job_with_final_price(uuid,uuid,numeric,text) from public,anon,authenticated;
grant execute on function public.t154_complete_service_job_with_final_price(uuid,uuid,numeric,text) to service_role;

-- The distribute finalization captures the live final price (report not voided). Single-payment requests only.
create function t100_private.t154_r2_final_price_amount() returns trigger
language plpgsql security definer set search_path='' as $$
declare fp numeric;
begin
  if new.action='distribute' and not coalesce(new.multi_payment,false) then
    select p.final_amount into fp from public.t154_final_price_reports p
      join public.t100_completion_reports r on r.job_id=p.job_id and r.report_version=p.report_version and r.voided_at is null
     where p.service_request_id=new.service_request_id and p.job_id=new.job_id;
    if fp is not null then
      if fp<=0 or fp>=new.amount then raise exception 'T154 final price inconsistent with finalization'; end if;
      new.amount:=fp;
    end if;
  end if;
  return new;
end $$;
revoke all on function t100_private.t154_r2_final_price_amount() from public,anon,authenticated,service_role;
create trigger t154_r2_final_price_amount before insert on public.t100_finalizations
  for each row execute function t100_private.t154_r2_final_price_amount();

-- After a verified partial distribution capture, record the unused authorization as bank-release-unverified.
create function t100_private.t154_r2_record_remainder() returns trigger
language plpgsql security definer set search_path='' as $$
declare auth numeric;
begin
  if new.state='verified' and old.state is distinct from 'verified' and new.action='distribute' then
    select authorized_amount into auth from public.finance_payment_intents where id=new.intent_id;
    if auth is not null and auth>new.amount then
      update public.t154_final_price_reports set authorization_remainder=auth-new.amount,remainder_status='bank_release_unverified'
       where service_request_id=new.service_request_id and remainder_status='not_applicable';
      if found then
        insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
        values(new.service_request_id,new.job_id,'finance.authorization_remainder_unverified','t100_finalization',new.id,
          jsonb_build_object('authorizedAmount',auth,'capturedAmount',new.amount,'remainder',auth-new.amount,
            'providerVerified',false,'moneyMovedByHizmetPey',false));
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function t100_private.t154_r2_record_remainder() from public,anon,authenticated,service_role;
create trigger t154_r2_record_remainder after update of state on public.t100_finalizations
  for each row execute function t100_private.t154_r2_record_remainder();

-- The provider-operation journal accepts a capture below the authorization only inside a known scope (fee_scope).
-- Add exactly one more: the running distribute finalization of a live final-price report, for that exact amount.
alter function t100_private.fee_scope(uuid,numeric) rename to pre_t154_r2_fee_scope;
create function t100_private.fee_scope(p_intent uuid,p_amount numeric) returns boolean
language sql stable security definer set search_path='' as $$
  select t100_private.pre_t154_r2_fee_scope(p_intent,p_amount) or exists(
    select 1 from public.t100_finalizations f
    join public.t154_final_price_reports p on p.service_request_id=f.service_request_id and p.job_id=f.job_id
    join public.t100_completion_reports r on r.job_id=p.job_id and r.report_version=p.report_version and r.voided_at is null
    where f.intent_id=p_intent and f.action='distribute' and not f.multi_payment and f.state='running'
      and f.amount=p_amount and p.final_amount=p_amount)
$$;
revoke all on function t100_private.fee_scope(uuid,numeric) from public,anon,authenticated,service_role;
revoke all on function t100_private.pre_t154_r2_fee_scope(uuid,numeric) from public,anon,authenticated,service_role;

-- Applying the partial POST_AUTH: the legacy capture branch books the whole intent amount, which would overstate the
-- capture. A dedicated branch (same shape as the cancellation-fee branch) books exactly the provider amount.
alter function t100_private.pre_t102_apply(uuid,text) rename to pre_t154_r2_apply;
create function t100_private.pre_t102_apply(p_intent_id uuid,p_operation_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f public.t100_finalizations%rowtype; o public.finance_iyzico_operations%rowtype; i public.finance_payment_intents%rowtype; tx uuid;
begin
  select * into f from public.t100_finalizations where intent_id=p_intent_id;
  select * into o from public.finance_iyzico_operations where intent_id=p_intent_id and operation_id=p_operation_id;
  if f.action='distribute' and not f.multi_payment and o.operation='capture' and exists(
       select 1 from public.t154_final_price_reports p
       join public.t100_completion_reports r on r.job_id=p.job_id and r.report_version=p.report_version and r.voided_at is null
       where p.service_request_id=f.service_request_id and p.job_id=f.job_id and p.final_amount=f.amount) then
    perform 1 from public.service_requests where id=f.service_request_id for update;
    select * into i from public.finance_payment_intents where id=p_intent_id for update;
    select id into tx from public.finance_transactions where intent_id=p_intent_id and idempotency_key='iyzico:'||p_operation_id and operation='capture';
    if found then return jsonb_build_object('transactionId',tx,'idempotentReplay',true); end if;
    if f.state<>'running' or f.reservation is null or o.job_id is distinct from f.job_id or o.state<>'succeeded'
       or not o.signature_verified or o.provider_phase<>'POST_AUTH' or o.amount<>f.amount or o.currency<>'TRY'
       or i.provider<>'iyzico' or i.environment<>'sandbox' or i.status<>'authorized' or o.amount>=i.authorized_amount
       or not t100_private.fee_scope(i.id,o.amount)
    then raise exception 'T154 verified final-price capture required'; end if;
    insert into public.finance_transactions(intent_id,service_request_id,operation,status,amount,currency,idempotency_key,provider_reference,metadata)
    values(i.id,i.service_request_id,'capture','succeeded',o.amount,'TRY','iyzico:'||o.operation_id,o.payment_id,
      jsonb_build_object('purpose','final_price_capture','jobId',f.job_id,'authorizedAmount',i.authorized_amount)) returning id into tx;
    insert into public.finance_ledger_entries(transaction_id,intent_id,service_request_id,account,direction,amount,currency)
    values(tx,i.id,i.service_request_id,'provider_clearing','debit',o.amount,'TRY'),(tx,i.id,i.service_request_id,'service_settlement','credit',o.amount,'TRY');
    update public.finance_payment_intents set status='captured',captured_amount=o.amount,captured_at=clock_timestamp() where id=i.id;
    insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
    values(i.service_request_id,f.job_id,'finance.iyzico_capture_succeeded','finance_transaction',tx,
      jsonb_build_object('providerOperationId',o.operation_id,'amount',o.amount,'finalPrice',true));
    return jsonb_build_object('transactionId',tx,'intentStatus','captured','remainingAuthorizationVerified',false);
  end if;
  return t100_private.pre_t154_r2_apply(p_intent_id,p_operation_id);
end $$;
revoke all on function t100_private.pre_t102_apply(uuid,text) from public,anon,authenticated,service_role;
revoke all on function t100_private.pre_t154_r2_apply(uuid,text) from public,anon,authenticated,service_role;
