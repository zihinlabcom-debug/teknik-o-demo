-- T154 G1 / A14 — technician payment-eligibility gates. Disposable, network-less Hosted TEST replica ONLY.
-- Run as supabase_admin after 20261219100000:  psql -v t154_disposable=network-none-replica -f <this file>
-- Everything runs in one transaction that is rolled back. Fixture shortcuts (session_replication_role=replica) are used
-- only to place sub-merchant rows and the merchant model directly; every asserted behaviour runs with triggers on.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
insert into public.cities(name,plate_code) select 'T154 G1 Il',98 where not exists(select 1 from public.cities);
insert into public.districts(city_id,name) select (select min(id) from public.cities),'T154 G1 Ilce' where not exists(select 1 from public.districts);
create temporary table g(label text primary key,id uuid);
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'A14 FAIL: %',m; end if; raise notice 'A14 OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
create function pg_temp.tech(p_label text)returns uuid language plpgsql as $$
declare t uuid:=gen_random_uuid();
begin
 insert into auth.users(id)values(t);
 insert into public.users(id,name,role,is_active,is_test)values(t,'T154G1 '||p_label,'technician',true,true)
  on conflict(id)do update set name=excluded.name,role='technician',is_active=true,is_test=true;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)
  select t,id,'approved'from public.service_categories where code='painting';
 update public.technician_service_categories set approval_status='approved' where technician_id=t;
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 insert into g values(p_label,t);
 return t;
end$$;
create function pg_temp.request(p_label text)returns uuid language plpgsql as $$
declare c uuid:=gen_random_uuid();a uuid:=gen_random_uuid();created jsonb;op text:='t154g1-auth-'||replace(gen_random_uuid()::text,'-','');
begin
 insert into auth.users(id)values(c);
 insert into public.users(id,name,role,is_active,is_test)values(c,'T154G1 customer','customer',true,true)
  on conflict(id)do update set role='customer',is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T154G1 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T154G1 synthetic request','T154G1',
  't154g1:local','t154g1:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','t154g1:'||p_label||':intent');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
  values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',op,op,op,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t154g1-payment-'||(created->>'id'),'t154g1-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,op);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,op);
 insert into g values(p_label,(created->>'id')::uuid);
 return (created->>'id')::uuid;
end$$;
create function pg_temp.dispatch(p_request uuid)returns uuid language sql as $$
 select id from public.service_dispatches where service_request_id=p_request and status='broadcasting' limit 1 $$;
create function pg_temp.sub(p_user uuid,p_status text)returns void language plpgsql as $$
begin
 set local session_replication_role=replica;
 insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type,submerchant_key,status,last_verified_at,revision)
 values('sandbox','technician',p_user,'hp-tech-'||replace(p_user::text,'-',''),'PERSONAL',
  case when p_status='active' then 'g1-key-'||left(p_user::text,8) end,p_status,case when p_status='active' then clock_timestamp() end,1)
 on conflict(environment,external_id) do update set status=excluded.status,submerchant_key=excluded.submerchant_key,last_verified_at=excluded.last_verified_at;
 set local session_replication_role=origin;
end$$;
create function pg_temp.model(p text)returns void language plpgsql as $$
begin set local session_replication_role=replica; update public.finance_runtime_config set merchant_model=p where id=1;
 set local session_replication_role=origin; end$$;

-- standard period: three technicians, all dispatchable (behaviour unchanged under the standard model)
update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
select pg_temp.tech('eligible'),pg_temp.tech('submitted'),pg_temp.tech('none');
-- keep the offer round deterministic: only this test's technicians are available (other replica fixtures switched off)
update public.technician_profiles set is_available=false where user_id not in (select id from g);
select pg_temp.sub((select id from g where label='eligible'),'active');
select pg_temp.sub((select id from g where label='submitted'),'submitted');
select pg_temp.request('r_standard');
select pg_temp.ok((select (select id from g where label='none')=any(public.find_eligible_technicians(id)) from g where label='r_standard'),
 'A14-0 standard model: technician without payment account is still dispatchable');
select pg_temp.ok((public.t154_g1_technician_payment_gate((select id from g where label='none'))->>'required')='false','A14-0 gate read: not required under standard');
-- offer exists for every technician from the standard period; marketplace starts now
select pg_temp.request('r_offer');
select pg_temp.model('marketplace');

-- A14-1 dispatch/redistribution list: only the verified active sub-merchant
select pg_temp.ok((select (select id from g where label='eligible')=any(public.find_eligible_technicians(id)) from g where label='r_offer'),'A14-1 verified technician dispatchable');
select pg_temp.ok((select not (select id from g where label='submitted')=any(public.find_eligible_technicians(id)) from g where label='r_offer'),'A14-1 submitted (row exists) not dispatchable');
select pg_temp.ok((select not (select id from g where label='none')=any(public.find_eligible_technicians(id)) from g where label='r_offer'),'A14-1 no row not dispatchable');
select pg_temp.ok((public.t154_g1_technician_payment_gate((select id from g where label='submitted'))->>'reason')='status_submitted','A14-1 gate reason status_submitted');
select pg_temp.ok((public.t154_g1_technician_payment_gate((select id from g where label='none'))->>'reason')='not_registered','A14-1 gate reason not_registered');

-- A14-2 availability: ineligible can switch off, cannot switch on; profile edits stay open
select pg_temp.ok(pg_temp.err(format('select public.set_technician_availability(%L,false)',(select id from g where label='submitted'))) is null,'A14-2 ineligible may become unavailable');
select pg_temp.ok(pg_temp.err(format('select public.set_technician_availability(%L,true)',(select id from g where label='submitted')))='T154 payment account verification required before availability','A14-2 ineligible cannot become available');
select pg_temp.ok((select not is_available from public.technician_profiles where user_id=(select id from g where label='submitted')),'A14-2 refused switch left technician unavailable');
select pg_temp.ok(pg_temp.err(format('update public.technician_profiles set address_city_id=(select min(id) from public.cities),address_district_id=(select min(id) from public.districts),address_line=%L where user_id=%L','G1 yeni adres',(select id from g where label='none'))) is null,'A14-2 profile edit allowed while ineligible');

-- A14-3 an offer made before marketplace cannot be accepted by an ineligible technician; nothing changes
select pg_temp.ok(pg_temp.err(format('select public.accept_service_dispatch(%L,%L,%L)',pg_temp.dispatch(id),(select id from g where label='none'),'g1-accept-none'))
 ='T154 technician payment account is not eligible for new work','A14-3 ineligible accept refused') from g where label='r_offer';
select pg_temp.ok((select count(*)=0 from public.service_jobs j where j.service_request_id=g.id),'A14-3 refused accept created no job') from g where label='r_offer';
select pg_temp.ok((select bool_and(status='offered') from public.service_dispatch_candidates where dispatch_id=pg_temp.dispatch(g.id) and technician_id=(select x.id from g x where x.label='none')),'A14-3 candidate still offered') from g where label='r_offer';
insert into g select 'job',public.accept_service_dispatch(pg_temp.dispatch(id),(select id from g where label='eligible'),'g1-accept-eligible') from g where label='r_offer';
select pg_temp.ok((select technician_id=(select id from g where label='eligible') from public.service_jobs where id=(select id from g where label='job')),'A14-3 eligible accept creates the job');

-- A14-4 admin technician change / manual assignment to an ineligible technician refused; job unchanged
insert into auth.users(id) values('15400000-0000-4000-8000-00000000a14a');
insert into public.users(id,name,role,is_active,is_test) values('15400000-0000-4000-8000-00000000a14a','T154G1 admin','admin',true,true)
 on conflict(id) do update set role='admin',is_active=true,is_test=true;
select pg_temp.ok(pg_temp.err(format('select public.stage10_admin_change_technician(%L,%L,%L,%L,%L,%L)',(select id from g where label='r_offer'),(select id from g where label='none'),
 '15400000-0000-4000-8000-00000000a14a','T154 G1 A14 change to ineligible technician','g1-change-none',(select id from g where label='job'))) ~ 'not eligible','A14-4 admin change to ineligible refused');
select pg_temp.ok((select status='assigned' and technician_id=(select id from g where label='eligible') from public.service_jobs where id=(select id from g where label='job')),'A14-4 original job kept');

-- (after the accept: switching off withdraws open offers by design)
select pg_temp.ok(pg_temp.err(format('select public.set_technician_availability(%L,false)',(select id from g where label='eligible'))) is null
 and pg_temp.err(format('select public.set_technician_availability(%L,true)',(select id from g where label='eligible'))) is null,'A14-2 eligible toggles freely');
-- A14-5 eligibility lost later: no new work, active job continues to completion report, can go unavailable
select pg_temp.sub((select id from g where label='eligible'),'disabled');
select pg_temp.request('r_after_loss');
select pg_temp.ok((select not (select id from g where label='eligible')=any(public.find_eligible_technicians(id)) from g where label='r_after_loss'),'A14-5 lost eligibility: not dispatchable');
select public.create_service_appointment((select id from g where label='job'),(select id from g where label='eligible'),case when (now() at time zone 'Europe/Istanbul')::time between time '09:00' and time '19:50'
 then clock_timestamp()+interval '5 minutes'
 else (((now() at time zone 'Europe/Istanbul')::date + case when (now() at time zone 'Europe/Istanbul')::time>=time '19:50' then 1 else 0 end)+time '10:00') at time zone 'Europe/Istanbul' end);
select pg_temp.ok(pg_temp.err(format('select public.complete_service_job(%L,%L)',(select id from g where label='job'),(select id from g where label='eligible'))) is null,'A14-5 existing active job can still be reported complete');
select pg_temp.ok(pg_temp.err(format('select public.set_technician_availability(%L,false)',(select id from g where label='eligible'))) is null,'A14-5 may switch off after losing eligibility');
select pg_temp.ok(pg_temp.err(format('select public.set_technician_availability(%L,true)',(select id from g where label='eligible')))~'payment account','A14-5 cannot switch back on');

-- fixture shortcut: the automatic distribution of r_after_loss ends without an eligible technician (manual assignment path)
set local session_replication_role=replica;
update public.service_distribution_cycles set status='exhausted',current_round=3 where service_request_id=(select id from g where label='r_after_loss');
set local session_replication_role=origin;
select pg_temp.ok(pg_temp.err(format('select public.admin_manual_assign_service_job(%L,%L,%L,%L,%L)',(select id from g where label='r_after_loss'),(select id from g where label='none'),
 '15400000-0000-4000-8000-00000000a14a','T154 G1 A14 manual assignment to ineligible','g1-manual-none')) ~ 'not eligible','A14-5 admin manual assignment to ineligible refused: '||coalesce(pg_temp.err(format('select public.admin_manual_assign_service_job(%L,%L,%L,%L,%L)',(select id from g where label='r_after_loss'),(select id from g where label='none'),'15400000-0000-4000-8000-00000000a14a','T154 G1 A14 manual assignment to ineligible','g1-manual-none')),'accepted'));
select pg_temp.ok((select count(*)=0 from public.service_jobs j where j.service_request_id=(select id from g where label='r_after_loss')),'A14-5 refused manual assignment created no job');

-- A14-6 privileges
select pg_temp.ok(not has_function_privilege('authenticated','public.t154_g1_technician_payment_gate(uuid)','execute')
 and not has_function_privilege('anon','public.t154_g1_technician_payment_gate(uuid)','execute')
 and not has_function_privilege('authenticated','t100_private.t154_g1_technician_payment_eligible(uuid)','execute'),'A14-6 client roles cannot call gate functions');
select 'T154_G1_A14_INTEGRATION|PASS' as result;
rollback;
