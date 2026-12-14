-- T154 S1 regression (isolated network-none replica only): T100 completion requires an active appointment for
-- every service mode, and a timeout finalization of an appointment-backed immediate job is no longer blocked by the
-- one-hour assignment window. assigned_at / deadline are moved only inside this disposable replica transaction.
\set ON_ERROR_STOP on
begin;
-- Reference geography exists on TEST but not in the bare replica: seed one city and district in this transaction.
insert into public.cities(name,plate_code) select 'T154 S1 Il',99 where not exists(select 1 from public.cities);
insert into public.districts(city_id,name) select (select min(id) from public.cities),'T154 S1 Ilce' where not exists(select 1 from public.districts);
create temporary table s1(label text primary key,customer_id uuid,technician_id uuid,request_id uuid,job_id uuid,intent_id uuid);
create function pg_temp.s1_fixture(p_label text,p_mode text default 'immediate',p_date date default null)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t),(admin_id);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T154S1 synthetic customer','customer',true,true),(t,'T154S1 synthetic technician','technician',true,true),(admin_id,'T154S1 synthetic admin','admin',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T154S1 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)
  select t,id,'approved'from public.service_categories where code='painting';
 update public.technician_service_categories set approval_status='approved' where technician_id=t; -- new rows start pending (stage4 trigger)
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T154S1 synthetic request','T154S1 direct charge',
  't154s1:local','t154s1:'||p_label,'{"schemaVersion":"1","category":"painting"}',p_mode,p_date,'TRY',2000,0,2000,'{}','t154s1:'||p_label||':intent');
 authorize_id:='t154s1-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t154s1-payment-'||(created->>'id'),'t154s1-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,'t154s1:'||p_label||':accept');
 insert into s1 values(p_label,c,t,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid);
end$$;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'S1 FAIL: %',m; end if; raise notice 'S1 OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;

-- S1-1 immediate job, no appointment: completion report refused (was accepted before the fix).
select pg_temp.s1_fixture('noappt');
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,technician_id))='Active appointment required before completion',
 'S1-1 immediate without appointment -> Active appointment required before completion') from s1 where label='noappt';
select pg_temp.ok(not exists(select 1 from public.t100_completion_reports r join s1 on s1.job_id=r.job_id where s1.label='noappt'),'S1-1 no completion report written');

-- S1-2 immediate appointment beyond 24h of assignment refused (existing rule kept).
select pg_temp.ok(pg_temp.err(format('select public.create_service_appointment(%L,%L,%L)',job_id,technician_id,(select assigned_at from public.service_jobs where id=job_id)+interval '24 hours 1 minute'))
 in ('Immediate appointment must be within 24 hours of assignment','Appointment cannot start after 20:00'),'S1-2 immediate appointment > 24h refused') from s1 where label='noappt';

-- S1-3 appointment after the 60-minute window refused (existing rule kept).
select pg_temp.s1_fixture('late');
update public.service_jobs set assigned_at=assigned_at-interval '61 minutes' where id=(select job_id from s1 where label='late');
select pg_temp.ok(pg_temp.err(format('select public.create_service_appointment(%L,%L,%L)',job_id,technician_id,clock_timestamp()+interval '5 minutes'))='Appointment scheduling window has expired',
 'S1-3 appointment after 60 min refused') from s1 where label='late';
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,technician_id))='Appointment scheduling window has expired','S1-3 completion after expired window refused') from s1 where label='late';

-- S1-4 start without appointment refused (existing rule kept).
select pg_temp.s1_fixture('flow');
select pg_temp.ok(pg_temp.err(format('select public.start_service_job(%L,%L)',job_id,technician_id))='Active appointment required before starting job','S1-4 start without appointment refused') from s1 where label='flow';

-- S1-5 valid flow: appointment inside 60 min and 24 h, start, completion report, customer review window (T154 G1 locked decision: 24 hours, was 1 hour).
select public.create_service_appointment(job_id,technician_id,case when (now() at time zone 'Europe/Istanbul')::time between time '09:00' and time '19:50'
 then clock_timestamp()+interval '5 minutes'
 else (((now() at time zone 'Europe/Istanbul')::date + case when (now() at time zone 'Europe/Istanbul')::time>=time '19:50' then 1 else 0 end)+time '10:00') at time zone 'Europe/Istanbul' end) from s1 where label='flow';
select public.start_service_job(job_id,technician_id) from s1 where label='flow';
select public.complete_service_job(job_id,technician_id) from s1 where label='flow';
select pg_temp.ok((select r.deadline-r.reported_at=interval '24 hours' and r.response='pending' and r.resolution is null from public.t100_completion_reports r join s1 on s1.job_id=r.job_id where s1.label='flow'),'S1-5 report written, customer window exactly 24 hours (G1)');

-- S1-7 locked decision: an assigned (never started) job with a valid appointment is reported without start_service_job.
select pg_temp.s1_fixture('assigned_appt');
select public.create_service_appointment(job_id,technician_id,case when (now() at time zone 'Europe/Istanbul')::time between time '09:00' and time '19:50'
 then clock_timestamp()+interval '5 minutes'
 else (((now() at time zone 'Europe/Istanbul')::date + case when (now() at time zone 'Europe/Istanbul')::time>=time '19:50' then 1 else 0 end)+time '10:00') at time zone 'Europe/Istanbul' end) from s1 where label='assigned_appt';
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,technician_id)) is null,'S1-7 assigned + appointment + not started -> completion accepted') from s1 where label='assigned_appt';
select pg_temp.ok((select j.status='assigned' and j.started_at is null from public.service_jobs j join s1 on s1.job_id=j.id where s1.label='assigned_appt'),'S1-7 job stays assigned, no start step introduced');
select pg_temp.ok((select r.deadline-r.reported_at=interval '24 hours' and r.response='pending' from public.t100_completion_reports r join s1 on s1.job_id=r.job_id where s1.label='assigned_appt'),'S1-7 customer window exactly 24 hours (G1) after the report');
select pg_temp.ok((select count(*)=1 from public.operational_events e join s1 on s1.job_id=e.job_id where s1.label='assigned_appt' and e.event_type='completion.reported'),'S1-7 one completion.reported event');

-- S1-8 scheduled job without appointment: refused with the appointment error, no report written.
-- No seeded category allows scheduled requests; enable it only inside this rolled-back replica transaction.
update public.service_categories set customer_can_select_date=true where code='painting';
select pg_temp.s1_fixture('sched_noappt','scheduled',((clock_timestamp() at time zone 'Europe/Istanbul')::date+1));
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,technician_id))='Active appointment required before completion','S1-8 scheduled without appointment -> refused') from s1 where label='sched_noappt';
select pg_temp.ok(not exists(select 1 from public.t100_completion_reports r join s1 on s1.job_id=r.job_id where s1.label='sched_noappt'),'S1-8 no completion report written');

-- S1-9 scheduled job with appointment before its service date: existing date rule still refuses.
select public.create_service_appointment(job_id,technician_id,(((clock_timestamp() at time zone 'Europe/Istanbul')::date+1)+time '10:00') at time zone 'Europe/Istanbul') from s1 where label='sched_noappt';
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,technician_id))='Scheduled job cannot be reported before valid service date','S1-9 scheduled + appointment before service date -> existing date rule kept') from s1 where label='sched_noappt';
select pg_temp.ok((select j.status='assigned' from public.service_jobs j join s1 on s1.job_id=j.id where s1.label='sched_noappt'),'S1-9 job unchanged');

-- S1-6 incident shape: assigned (not started) immediate job with appointment, reported, customer silent, finalization
-- runs more than one hour after assignment. Before the fix the report had no appointment and preparation blocked.
select pg_temp.s1_fixture('timeout');
select public.create_service_appointment(job_id,technician_id,case when (now() at time zone 'Europe/Istanbul')::time between time '09:00' and time '19:50'
 then clock_timestamp()+interval '5 minutes'
 else (((now() at time zone 'Europe/Istanbul')::date + case when (now() at time zone 'Europe/Istanbul')::time>=time '19:50' then 1 else 0 end)+time '10:00') at time zone 'Europe/Istanbul' end) from s1 where label='timeout';
select public.complete_service_job(job_id,technician_id) from s1 where label='timeout';
update public.service_jobs set assigned_at=assigned_at-interval '1443 minutes' where id=(select job_id from s1 where label='timeout');
update public.t100_completion_reports set reported_at=reported_at-interval '1441 minutes',deadline=deadline-interval '1441 minutes' where job_id=(select job_id from s1 where label='timeout');
-- T154 G1: customer window is 24 h, so the whole timeline (assignment, appointment, report) is shifted by 24 h + 1 min
-- instead of 61 min; relative order and the 60-minute appointment rule are unchanged.
update public.service_appointments set starts_at=starts_at-interval '1441 minutes' where job_id=(select job_id from s1 where label='timeout');
select public.t100_completion_tick(10);
select pg_temp.ok((select r.resolution='timeout' and not r.prepare_blocked and r.prepare_error_code is null from public.t100_completion_reports r join s1 on s1.job_id=r.job_id where s1.label='timeout'),'S1-6 timeout resolution, preparation not blocked');
select pg_temp.ok((select count(*)=1 from public.t100_finalizations f join s1 on s1.request_id=f.service_request_id where s1.label='timeout' and f.source='timeout' and f.action='distribute'),'S1-6 exactly one distribute finalization (source timeout)');
select pg_temp.ok((select j.status='completed' and j.completed_at is not null from public.service_jobs j join s1 on s1.job_id=j.id where s1.label='timeout'),'S1-6 job completed by finalization');
select pg_temp.ok((select status='authorized' from public.finance_payment_intents i join s1 on s1.intent_id=i.id where s1.label='timeout'),'S1-6 no capture in SQL (POST_AUTH stays with the T100 provider tick)');
select public.t100_completion_tick(10);
select pg_temp.ok((select count(*)=1 from public.t100_finalizations f join s1 on s1.request_id=f.service_request_id where s1.label='timeout'),'S1-6 second tick creates no duplicate finalization');
rollback;
