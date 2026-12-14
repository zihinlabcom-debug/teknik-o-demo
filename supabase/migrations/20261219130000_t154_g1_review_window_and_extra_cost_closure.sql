-- T154 G1 / review window + H-13.
-- 1) Locked decision: the customer's completion review window is 24 hours (was 1 hour) for NEW completion reports.
--    Only the deadline written by complete_service_job changes; reports already filed keep their stored deadline.
--    The payout reference is unchanged: approve_not_before = service_jobs.completed_at + 24 hours (T154 A5).
-- 2) H-13: once the technician has reported completion (active report) or the service resolution is reserved
--    (any T100 finalization), no new additional-cost request and no new T142 finance case may be opened.
--    Locked rule: an additional cost cannot be opened on a finalized job; the reported completion fixes the price.

-- Reports filed before this migration keep their 1-hour deadline (validated as-is); new reports get 24 hours.
alter table public.t100_completion_reports drop constraint t100_completion_reports_check;
alter table public.t100_completion_reports add constraint t100_completion_reports_check
  check (deadline in (reported_at + interval '1 hour', reported_at + interval '24 hours'));

CREATE OR REPLACE FUNCTION public.complete_service_job(p_job_id uuid, p_technician_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.service_jobs%rowtype; r public.t100_completion_reports%rowtype;
 req public.service_requests%rowtype; a public.service_appointments%rowtype; stamp timestamptz;
begin
 perform t100_private.assert_actor(p_technician_id,'technician');
 -- All T100 paths serialize on the request first, then the current job.
 select * into j from public.service_jobs where id=p_job_id;
 if not found or j.technician_id<>p_technician_id then raise exception 'T100 forbidden'; end if;
 select * into req from public.service_requests where id=j.service_request_id for update;
 select * into j from public.service_jobs where id=p_job_id for update;
 if j.technician_id<>p_technician_id then raise exception 'T100 assignment changed'; end if;
 select * into r from public.t100_completion_reports where job_id=p_job_id;
 if found and r.voided_at is null then return p_job_id; end if;
 if j.status not in ('assigned','in_progress') or req.status in ('cancelled','completed','technician_unavailable')
    or exists(select 1 from public.t100_finalizations where service_request_id=req.id)
 then raise exception 'T100 job not available to report'; end if;
 -- Preserve existing appointment scheduling/date restrictions for reporting.
 select * into a from public.service_appointments where job_id=j.id and status in ('scheduled','confirmed');
 if j.status='assigned' and a.id is null and clock_timestamp()>j.assigned_at+interval '1 hour'
 then raise exception 'Appointment scheduling window has expired'; end if;
 -- T154 S1: an active appointment is required for every service mode.
 if a.id is null then raise exception 'Active appointment required before completion'; end if;
 if req.requested_service_mode='scheduled' and
   (a.id is null or req.requested_service_date is null or
    (clock_timestamp() at time zone 'Europe/Istanbul')::date<req.requested_service_date or
    (a.starts_at at time zone 'Europe/Istanbul')::date<>req.requested_service_date)
 then raise exception 'Scheduled job cannot be reported before valid service date'; end if;
 stamp:=clock_timestamp();
 insert into public.t100_completion_reports(job_id,service_request_id,technician_id,reported_at,deadline)
 values(j.id,req.id,p_technician_id,stamp,stamp+interval '24 hours');
 insert into public.operational_events(service_request_id,job_id,actor_user_id,event_type,entity_type,entity_id,payload)
 values(req.id,j.id,p_technician_id,'completion.reported','service_job',j.id,jsonb_build_object('deadline',stamp+interval '24 hours'));
 return j.id;
end $function$;

create or replace function t100_private.t154_g1_additional_cost_after_completion()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.service_jobs where id=new.job_id for update;
  if exists(select 1 from public.t100_completion_reports r where r.job_id=new.job_id and r.voided_at is null)
     or exists(select 1 from public.t100_finalizations f where f.service_request_id=new.service_request_id)
  then raise exception 'T154 completion reported; additional cost closed'; end if;
  return new;
end $$;
revoke all on function t100_private.t154_g1_additional_cost_after_completion() from public,anon,authenticated,service_role;
create trigger t154_g1_additional_cost_after_completion
  before insert on public.service_additional_cost_requests
  for each row execute function t100_private.t154_g1_additional_cost_after_completion();
create trigger t154_g1_additional_case_after_completion
  before insert on public.t142_additional_cost_cases
  for each row execute function t100_private.t154_g1_additional_cost_after_completion();
