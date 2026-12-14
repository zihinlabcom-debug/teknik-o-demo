-- Rollback of 20261219130000. Restores the 1-hour deadline for reports filed AFTER rollback; reports filed while the
-- forward migration was active keep their stored 24-hour deadline (no data is rewritten in either direction).
begin;
drop trigger if exists t154_g1_additional_cost_after_completion on public.service_additional_cost_requests;
drop trigger if exists t154_g1_additional_case_after_completion on public.t142_additional_cost_cases;
drop function if exists t100_private.t154_g1_additional_cost_after_completion();
alter table public.t100_completion_reports drop constraint t100_completion_reports_check;
-- Original 1-hour rule. If 24-hour reports were filed meanwhile they are kept: the rule is then NOT VALID (enforced
-- for new rows only) instead of rewriting or deleting any report.
do $$ begin
  if exists(select 1 from public.t100_completion_reports where deadline<>reported_at+interval '1 hour') then
    alter table public.t100_completion_reports add constraint t100_completion_reports_check check (deadline = (reported_at + '01:00:00'::interval)) not valid;
  else
    alter table public.t100_completion_reports add constraint t100_completion_reports_check check (deadline = (reported_at + '01:00:00'::interval));
  end if;
end $$;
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
 values(j.id,req.id,p_technician_id,stamp,stamp+interval '1 hour');
 insert into public.operational_events(service_request_id,job_id,actor_user_id,event_type,entity_type,entity_id,payload)
 values(req.id,j.id,p_technician_id,'completion.reported','service_job',j.id,jsonb_build_object('deadline',stamp+interval '1 hour'));
 return j.id;
end $function$;
commit;
