-- T154 S1: T100 completion report requires an active appointment for every
-- service mode (locked product rule: no start or completion without an
-- appointment). Before this change an "immediate" job could be reported while
-- still assigned and without an appointment; after the customer's one-hour
-- window the finalization (legacy_complete_service_job) then ran more than one
-- hour after assignment and always failed with
-- 'Appointment scheduling window has expired' (preparation_requires_review),
-- so POST_AUTH never happened.
-- Only public.complete_service_job changes; signature, owner, security and
-- grants stay as they are. Existing completion reports are not touched.
begin;

do $guard$
begin
  if md5((select prosrc from pg_proc
          where oid='public.complete_service_job(uuid,uuid)'::regprocedure))
     <> '199f9e7299d7e8252c696e9ba69bcb4f' then
    raise exception 'T154 S1: complete_service_job is not the expected pre-change version';
  end if;
end
$guard$;

create or replace function public.complete_service_job(p_job_id uuid, p_technician_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

do $verify$
begin
  if not has_function_privilege('service_role','public.complete_service_job(uuid,uuid)','execute')
     or has_function_privilege('anon','public.complete_service_job(uuid,uuid)','execute')
     or has_function_privilege('authenticated','public.complete_service_job(uuid,uuid)','execute') then
    raise exception 'T154 S1: complete_service_job grants changed unexpectedly';
  end if;
end
$verify$;

commit;
