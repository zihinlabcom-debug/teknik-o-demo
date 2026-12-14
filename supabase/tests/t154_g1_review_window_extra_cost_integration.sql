-- T154 G1 — 24-hour customer review window (new reports) and H-13 additional cost closure after completion.
-- Disposable, network-less replica ONLY. Run as supabase_admin after 20261219130000. One transaction, rolled back.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'RW FAIL: %',m; end if; raise notice 'RW OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
create temp table jx(label text primary key,request_id uuid,job_id uuid,c uuid,t uuid,adm uuid,intent uuid);
create function pg_temp.mk(p_label text)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();adm uuid:=gen_random_uuid();created jsonb;d uuid;j uuid;op text;
begin
 insert into auth.users(id)values(c),(t),(adm);
 insert into public.users(id,name,role,is_active,is_test)values(c,'RW customer','customer',true,true),(t,'RW technician','technician',true,true),(adm,'RW admin','admin',true,true)
  on conflict(id)do update set role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','RW isolated',x.id,dd.id,true,1 from public.cities x join public.districts dd on dd.city_id=x.id order by x.id,dd.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'RW request','RW review window','rw:local','rw:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','rw:'||p_label||':intent');
 op:='rw-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',op,op,op,repeat('a',64),'succeeded',2000,'TRY',created->>'id','rw-payment-'||(created->>'id'),'rw-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,op);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,op);
 select id into d from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=d and status='offered'order by offered_at,id limit 1;
 j:=public.accept_service_dispatch(d,t,'rw:'||p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)values(j,clock_timestamp()+interval'1 hour','confirmed');
 insert into jx values(p_label,(created->>'id')::uuid,j,c,t,adm,(created->>'paymentIntentId')::uuid);
end$$;
create function pg_temp.cost_sql(p_label text,p_key text)returns text language sql as $$
 select format('select public.stage10_create_additional_cost(%L,%L,500,%L,%L,%L)',job_id,t,'RW synthetic additional scope text',p_key,'[]') from jx where label=p_label$$;

select pg_temp.mk('rw-window'); select pg_temp.mk('rw-yes'); select pg_temp.mk('rw-pending-cost');

-- RW-1 new report: deadline = reported_at + 24h (was 1h); the completion.reported event carries the same deadline.
select public.complete_service_job(job_id,t) from jx where label='rw-window';
select pg_temp.ok((select deadline=reported_at+interval '24 hours' from public.t100_completion_reports r join jx on jx.job_id=r.job_id where jx.label='rw-window'),'RW-1 review deadline is 24 hours');
select pg_temp.ok((select (payload->>'deadline')::timestamptz=(select deadline from public.t100_completion_reports r where r.job_id=jx.job_id) from public.operational_events e join jx on jx.job_id=e.job_id where jx.label='rw-window' and e.event_type='completion.reported'),'RW-1 event deadline matches');
-- RW-2 the expiry tick does not time out a report inside its 24-hour window (no finalization, still pending).
select public.t100_completion_tick(50);
select pg_temp.ok((select response='pending' from public.t100_completion_reports r join jx on jx.job_id=r.job_id where jx.label='rw-window'),'RW-2 report still pending after tick');
select pg_temp.ok((select count(*)=0 from public.t100_finalizations f join jx on jx.request_id=f.service_request_id where jx.label='rw-window'),'RW-2 no timeout finalization inside the window');
-- RW-3 an early customer YES finalizes immediately (window is an upper bound, not a wait).
select public.complete_service_job(job_id,t) from jx where label='rw-yes';
select public.t100_answer_completion(job_id,c,'yes',public.t100_completion_version(job_id)) from jx where label='rw-yes';
select pg_temp.ok((select response='yes' and resolution='customer_yes' from public.t100_completion_reports r join jx on jx.job_id=r.job_id where jx.label='rw-yes'),'RW-3 early YES resolves the report immediately inside the window');
-- RW-4 payout reference unchanged: approve_not_before = completed_at + 24h (A5 guard), independent of the review window.
select pg_temp.ok(pg_get_functiondef('public.t154_guard_payout_assignment'::regproc) ~ 'approve_not_before:=j.completed_at\+interval ''24 hours''','RW-4 payout hold still completed_at + 24h');

-- H13-1 after the completion report a new additional cost is refused.
select pg_temp.ok(pg_temp.err(pg_temp.cost_sql('rw-window','rw:after-report:1')) ~ 'T154 completion reported; additional cost closed','H13-1 no additional cost after completion report');
-- H13-2 after customer YES (finalization reserved) it is refused as well.
select pg_temp.ok(pg_temp.err(pg_temp.cost_sql('rw-yes','rw:after-yes:1')) ~ 'T154 completion reported; additional cost closed','H13-2 no additional cost after customer YES');
-- H13-3 a cost requested before the report cannot be turned into a finance case once the report is filed.
select pg_temp.ok(pg_temp.err(pg_temp.cost_sql('rw-pending-cost','rw:before-report:1')) is null,'H13-3 cost before report is allowed');
select public.stage10_admin_review_additional_cost(r.id,jx.adm,true,'RW approved synthetic additional scope',1)
  from public.service_additional_cost_requests r join jx on jx.job_id=r.job_id where jx.label='rw-pending-cost';
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',job_id,t)) is null,'H13-3 completion report filed while the cost waits for the customer') from jx where label='rw-pending-cost';
select pg_temp.ok(pg_temp.err(format('select public.stage10_customer_decide_additional_cost(%L,%L,true,2)',r.id,jx.c)) ~ 'T154 completion reported; additional cost closed',
  'H13-3 customer acceptance after the report is refused') from public.service_additional_cost_requests r join jx on jx.job_id=r.job_id where jx.label='rw-pending-cost';
select pg_temp.ok((select count(*)=0 from public.t142_additional_cost_cases c join jx on jx.job_id=c.job_id where jx.label='rw-pending-cost'),'H13-3 no finance case, no extra money movement');
-- H13-4 before any report additional costs still work (no regression of the normal path).
select pg_temp.ok(not has_function_privilege('service_role','t100_private.t154_g1_additional_cost_after_completion()','EXECUTE'),'H13-4 helper closed to client roles');
select 'T154_G1_REVIEW_WINDOW_H13_INTEGRATION|PASS' as result;
rollback;
