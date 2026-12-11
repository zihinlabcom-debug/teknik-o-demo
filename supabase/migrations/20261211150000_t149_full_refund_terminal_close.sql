-- T149 / B6: a verified full refund could not close the service.
--
-- Chain (proven on the local T144/T145 database with VERBOSITY verbose):
--   t103_record_part_result -> t100_private.t103_refresh_parent -> t100_private.commit_verified_finalization
--   -> "update public.service_jobs set status='cancelled' ..."  (action 'refund')
--   -> trigger t142_pause_job_progress -> t100_private.t142_guard_rejected_cost_work()
--   -> accepted additional-cost case with NOT t100_private.t143_case_ready(case)
--   -> 'T143 additional cost finance pauses service progress'.
-- t143_case_ready requires the money to still be held: t143_initial_capture_verified needs the
-- initial intent 'captured', t143_direct_charge_verified needs the additional intent 'captured'
-- with refunded_amount=0. After both are refunded it is false, the whole finalization commit rolls
-- back, and the T103 part / T100 finalization stay 'unknown' although the money was returned.
--
-- The job update then cascades (AFTER trigger t102_assignment_report ->
-- t100_private.invalidate_assignment_report) into "update t100_completion_reports set voided_at=...",
-- which hits the same guard through trigger t142_pause_completion_report.
--
-- Fix (narrow, forward-only): the guard keeps every existing rule and only lets the terminal close
-- through: (1) service_jobs assigned/in_progress -> cancelled, and (2) the resulting void of that
-- job's completion report (only voided_at changes, null -> set, job already cancelled); both only
-- when a verified full-refund close is provable from durable evidence
-- (t100_private.t149_full_refund_close_verified):
--   * a T100 finalization of this job and request with action 'refund' is already 'verified'
--     (commit_verified_finalization marks it right before cancelling the job) and every T103
--     financial part of it is 'verified';
--   * every payment intent of the request is fully returned: 'refunded' with
--     refunded_amount = captured_amount > 0, or voided/cancelled/authorization_failed holding no
--     captured balance;
--   * no authorize/direct_charge/capture/cancel/refund operation of those intents is in_flight or
--     unknown.
-- Anything else (unpaid accepted cost, partial refund, unknown refund, job progress to
-- in_progress/completed, completion reports) is still paused exactly as before. Each use of the
-- exception writes an operational event.

do $$
declare v text;
begin
  select prosrc into v from pg_proc where oid=to_regprocedure('t100_private.t142_guard_rejected_cost_work()');
  if v is null then raise exception 'T149: t142_guard_rejected_cost_work() prerequisite is missing'; end if;
  if v not like '%T143 additional cost finance pauses service progress%' or v not like '%t143_case_ready%' then
    raise exception 'T149: t142_guard_rejected_cost_work() body is not the expected T143 version';
  end if;
  if not exists(select 1 from pg_proc where oid='t100_private.t142_guard_rejected_cost_work()'::regprocedure
                and prosecdef and proconfig @> array['search_path=""']) then
    raise exception 'T149: t142_guard_rejected_cost_work() security contract mismatch';
  end if;
  if to_regprocedure('t100_private.commit_verified_finalization(uuid)') is null
     or to_regclass('public.t103_finance_parts') is null then
    raise exception 'T149: T100/T103 finalization prerequisites are missing';
  end if;
end
$$;

create or replace function t100_private.t149_full_refund_close_verified(p_job_id uuid, p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_job_id is not null and p_request_id is not null
   and exists(
    select 1 from public.t100_finalizations f
    where f.service_request_id=p_request_id and f.job_id=p_job_id
      and f.action='refund' and f.state='verified'
      and not exists(select 1 from public.t103_finance_parts p where p.finalization_id=f.id and p.state<>'verified'))
   and exists(select 1 from public.finance_payment_intents i where i.service_request_id=p_request_id)
   and not exists(
    select 1 from public.finance_payment_intents i
    where i.service_request_id=p_request_id
      and not(
        (i.status='refunded' and i.captured_amount>0 and i.refunded_amount=i.captured_amount)
        or (i.status in('voided','cancelled','authorization_failed') and i.captured_amount=i.refunded_amount)))
   and not exists(
    select 1 from public.finance_iyzico_operations o
    join public.finance_payment_intents i on i.id=o.intent_id
    where i.service_request_id=p_request_id
      and o.operation in('authorize','direct_charge','capture','cancel','refund')
      and o.state in('in_flight','unknown'))
$$;

revoke all on function t100_private.t149_full_refund_close_verified(uuid,uuid) from public, anon, authenticated, service_role;

comment on function t100_private.t149_full_refund_close_verified(uuid,uuid) is
  'T149: true only when a verified T100 refund finalization (all T103 parts verified) has fully returned every payment intent of the request and no provider operation is in flight/unknown.';

create or replace function t100_private.t142_guard_rejected_cost_work()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_job_id uuid;
begin
 if tg_table_name='service_jobs'then v_job_id:=new.id;else v_job_id:=new.job_id;end if;
 -- T149: the only exception: closing (cancelling) the job after a verified full refund.
 -- Nested IFs: PL/pgSQL does not guarantee short-circuit evaluation, and OLD has no
 -- 'status' on t100_completion_reports.
 if tg_table_name='service_jobs' and tg_op='UPDATE' then
  if old.status in('assigned','in_progress') and new.status='cancelled' then
   if t100_private.t149_full_refund_close_verified(new.id,new.service_request_id)
      and exists(select 1 from public.t142_additional_cost_cases c where c.job_id=v_job_id) then
    insert into public.operational_events(service_request_id,job_id,event_type,entity_type,entity_id,payload)
    values(new.service_request_id,new.id,'finance.t149_full_refund_close','service_job',new.id,
     jsonb_build_object('from',old.status,'to',new.status,'providerMutation',false));
    return new;
   end if;
  end if;
 end if;
 -- T149: ... and the cascade of that close: t100_private.invalidate_assignment_report voids the
 -- job's completion report (only voided_at changes, null -> set) once the job is cancelled.
 if tg_table_name='t100_completion_reports' and tg_op='UPDATE' then
  if old.voided_at is null and new.voided_at is not null
     and (to_jsonb(new)-'voided_at')=(to_jsonb(old)-'voided_at') then
   if exists(select 1 from public.service_jobs j where j.id=new.job_id and j.status='cancelled')
      and t100_private.t149_full_refund_close_verified(new.job_id,new.service_request_id) then
    return new;
   end if;
  end if;
 end if;
 if exists(select 1 from public.t142_additional_cost_cases c where c.job_id=v_job_id and(
  c.decision='rejected'and c.state in('admin_review','pending_initial_cancel','pending_partial_capture','unknown','requires_review')
  or c.decision='accepted'and(c.state<>'ready_to_continue'or not t100_private.t143_case_ready(c.id))))
 then raise exception 'T143 additional cost finance pauses service progress';end if;
 return new;
end
$$;

revoke all on function t100_private.t142_guard_rejected_cost_work() from public, anon, authenticated, service_role;

do $$
begin
  if not exists(select 1 from pg_trigger where tgname='t142_pause_job_progress' and tgrelid='public.service_jobs'::regclass and not tgisinternal)
     or not exists(select 1 from pg_trigger where tgname='t142_pause_completion_report' and tgrelid='public.t100_completion_reports'::regclass and not tgisinternal) then
    raise exception 'T149: T142 pause triggers are missing';
  end if;
  if not exists(select 1 from pg_proc where oid='t100_private.t142_guard_rejected_cost_work()'::regprocedure
                and prosecdef and proconfig @> array['search_path=""'] and prosrc like '%T143 additional cost finance pauses service progress%') then
    raise exception 'T149: guard lost its security contract or pause rule';
  end if;
  if has_function_privilege('anon','t100_private.t149_full_refund_close_verified(uuid,uuid)','execute')
     or has_function_privilege('authenticated','t100_private.t149_full_refund_close_verified(uuid,uuid)','execute') then
    raise exception 'T149: helper is executable by a client role';
  end if;
end
$$;
