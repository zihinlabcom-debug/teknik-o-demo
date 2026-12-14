-- T154 G1 — local-only fixture helpers for concurrency / load tests. Installed ONLY into the disposable, network-less
-- container hizmetpey-t154-g1-finance (schema t154_g1_test); never part of a migration or a hosted project.
\set ON_ERROR_STOP on
do $$ begin if inet_server_addr() is not null then raise exception 'refusing: networked server'; end if; end $$;
create schema if not exists t154_g1_test;
revoke all on schema t154_g1_test from public,anon,authenticated,service_role;
-- One iyzico (sandbox, synthetic journal) service: request → verified PRE_AUTH → dispatch accepted → appointment.
create or replace function t154_g1_test.job(p_amount numeric,p_label text,p_appointment_in interval default interval '1 hour')
returns jsonb language plpgsql set search_path='' as $f$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();adm uuid:=gen_random_uuid();
 created jsonb;d uuid;j uuid;op text;
begin
 insert into auth.users(id)values(c),(t),(adm);
 insert into public.users(id,name,role,is_active,is_test)values(c,'G1 customer '||p_label,'customer',true,true),
  (t,'G1 technician '||p_label,'technician',true,true),(adm,'G1 admin '||p_label,'admin',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','G1 isolated',x.id,dd.id,true,1 from public.cities x join public.districts dd on dd.city_id=x.id order by x.id,dd.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1
  and (gate_mode,provider,environment,iyzico_sandbox_enabled) is distinct from ('test_only','iyzico','sandbox',true); -- no singleton row lock under load
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'G1 request '||p_label,'G1 load/concurrency','g1:local','g1:'||p_label,
  '{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',p_amount,0,p_amount,'{}','g1:'||p_label||':intent');
 op:='g1-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',op,op,op,repeat('a',64),'succeeded',p_amount,'TRY',created->>'id','g1-payment-'||(created->>'id'),'g1-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,op);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,op);
 select id into d from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=d and status='offered'order by offered_at,id limit 1;
 j:=public.accept_service_dispatch(d,t,'g1:'||p_label||':accept');
 if p_appointment_in is not null then
  insert into public.service_appointments(job_id,starts_at,status)values(j,clock_timestamp()+p_appointment_in,'confirmed');
 end if;
 return jsonb_build_object('request',created->>'id','intent',created->>'paymentIntentId','job',j,'c',c,'t',t,'admin',adm);
end $f$;
