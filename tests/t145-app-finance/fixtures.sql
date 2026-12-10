-- T145: committed synthetic fixtures for the TypeScript application finance E2E suite.
-- Isolated PG17 container only (network none). Reuses the T143 fixture helpers verbatim.
\set ON_ERROR_STOP on
begin;
drop table if exists public.t145_fixture;
create temporary table t143_fixture(
 label text primary key,customer_id uuid,technician_id uuid,admin_id uuid,address_id uuid,
 request_id uuid,job_id uuid,initial_intent_id uuid,cost_id uuid,case_id uuid,additional_intent_id uuid
);

create function pg_temp.t143_make_fixture(p_label text,p_accept boolean)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;cost_id uuid;case_id uuid;additional_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t),(admin_id);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T143 synthetic customer','customer',true,true),(t,'T143 synthetic technician','technician',true,true),(admin_id,'T143 synthetic admin','admin',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T143 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)
  select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T143 synthetic request','T143 direct charge',
  't143:local','t143:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','t143:'||p_label||':intent');
 authorize_id:='t143-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t143-payment-'||(created->>'id'),'t143-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,'t143:'||p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)values(job_id,clock_timestamp()+interval'1 hour','confirmed');
 cost_id:=public.stage10_create_additional_cost(job_id,t,500,'T143 synthetic additional scope','t143:'||p_label||':cost','[]');
 perform public.stage10_admin_review_additional_cost(cost_id,admin_id,true,'T143 approved synthetic additional scope',1);
 perform public.stage10_customer_decide_additional_cost(cost_id,c,p_accept,2);
 select x.id,x.additional_intent_id into case_id,additional_id from public.t142_additional_cost_cases x where x.additional_cost_id=cost_id;
 insert into t143_fixture values(p_label,c,t,admin_id,a,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid,cost_id,case_id,additional_id);
end$$;

create function pg_temp.t143_capture_initial(p_label text)returns void language plpgsql as $$
declare f t143_fixture%rowtype;claim jsonb;op text;provider_claim jsonb;
begin
 select * into f from t143_fixture where label=p_label;
 claim:=public.t142_claim_additional_finance_action(f.case_id);
 if claim->>'action'<>'capture_initial'then raise exception 'A02 initial action mismatch';end if;
 op:='t143-initial-'||replace(gen_random_uuid()::text,'-','');
 perform public.t142_bind_additional_finance_operation(f.case_id,(claim->>'reservation')::uuid,op);
 provider_claim:=public.finance_iyzico_claim_operation(f.initial_intent_id,f.request_id,f.customer_id,f.job_id,'capture',op,op,op,repeat('b',64),2000,'TRY',f.request_id::text,
  (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),null,null);
 perform public.finance_iyzico_finalize_operation(op,(provider_claim->>'claimToken')::uuid,'succeeded',
  (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),'t143-initial-tx',null,'POST_AUTH',true,false,null);
 perform public.finance_apply_iyzico_operation(f.initial_intent_id,op);
 perform public.t142_record_additional_finance_result(f.case_id,(claim->>'reservation')::uuid,op,'succeeded');
 if(select state from public.t142_additional_cost_cases where id=f.case_id)<>'awaiting_additional_payment'then raise exception 'A02 did not open direct payment';end if;
end$$;

create function pg_temp.t143_direct(p_label text,p_outcome text,p_error text default null)returns text language plpgsql as $$
declare f t143_fixture%rowtype;op text;claim jsonb;v_state text;
begin
 select * into f from t143_fixture where label=p_label;
 op:='t143-direct-'||replace(gen_random_uuid()::text,'-','');
 perform public.t143_authorize_additional_payment(f.additional_intent_id,f.customer_id,op);
 claim:=public.finance_iyzico_claim_operation(f.additional_intent_id,f.request_id,f.customer_id,null,'direct_charge',op,op,op,repeat('c',64),500,'TRY',f.request_id::text,null,null,null);
 if claim->>'kind'<>'claimed'then raise exception 'A04 direct charge not claimed';end if;
 if p_outcome='succeeded'then
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'succeeded','t143-direct-payment-'||f.case_id::text,
   't143-direct-item-'||f.case_id::text,null,'AUTH',true,false,null);
  perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 elsif p_outcome='declined'then
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'declined',null,null,null,null,true,false,coalesce(p_error,'provider_fraud_declined'));
  perform public.finance_apply_iyzico_operation(f.additional_intent_id,op);
 else
  perform public.finance_iyzico_finalize_operation(op,(claim->>'claimToken')::uuid,'unknown',null,null,null,null,false,false,coalesce(p_error,'iyzico_transport_unknown'));
 end if;
 v_state:=public.t143_record_direct_charge_outcome(f.additional_intent_id,op,p_outcome);
 return op;
end$$;
create function pg_temp.t144_make_legacy(p_label text)returns void language plpgsql as $$
declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();
 created jsonb;v_dispatch_id uuid;job_id uuid;authorize_id text;
begin
 insert into auth.users(id)values(c),(t);
 insert into public.users(id,name,role,is_active,is_test)values
  (c,'T144 synthetic customer','customer',true,true),(t,'T144 synthetic technician','technician',true,true)
  on conflict(id)do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)
  on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','T144 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T144 legacy request','T144 legacy PRE_AUTH',
  't144:local','t144:'||p_label,'{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','t144:'||p_label||':intent');
 authorize_id:='t144-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',authorize_id,authorize_id,authorize_id,repeat('a',64),'succeeded',2000,'TRY',created->>'id','t144-payment-'||(created->>'id'),'t144-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,authorize_id);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,authorize_id);
 select id into v_dispatch_id from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=v_dispatch_id and status='offered'order by offered_at,id limit 1;
 job_id:=public.accept_service_dispatch(v_dispatch_id,t,'t144:'||p_label||':accept');
 insert into public.service_appointments(job_id,starts_at,status)values(job_id,clock_timestamp()+interval'1 hour','confirmed');
 insert into t143_fixture(label,customer_id,technician_id,request_id,job_id,initial_intent_id)
 values(p_label,c,t,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid);
end$$;

-- Completion as the product performs it: technician report, versioned customer "yes", prepare.

-- Request idempotency keys derive from the label, so every run gets a unique suffix (psql -v run=...).
select pg_temp.t143_make_fixture(l||':'||:'run',true)from unnest(array['t145-ok','t145-admin','t145-tamper','t145-tsdirect','t145-tsunknown','t145-tsdecline','t145-review','t145-ts3ds','t145-tsneg','t145-conc','t145-drift'])l;
select pg_temp.t144_make_legacy('t145-legacy:'||:'run');
select pg_temp.t144_make_legacy('t145-legacy2:'||:'run');
select pg_temp.t143_capture_initial(label)from t143_fixture where label not like 't145-legacy%';
select pg_temp.t143_direct(label,'succeeded')from t143_fixture where split_part(label,':',1)in('t145-ok','t145-admin','t145-tamper','t145-conc','t145-drift');
select pg_temp.t143_direct(label,'unknown')from t143_fixture where split_part(label,':',1)='t145-review';
update t143_fixture set label=split_part(label,':',1);
-- Checkout profile data the real customer payment action reads (synthetic, test-only accounts).
update auth.users a set email='t145-'||left(a.id::text,8)||'@example.test',email_confirmed_at=clock_timestamp()
 where a.id in(select customer_id from t143_fixture);
update public.users u set phone='5550000000',email='t145-'||left(u.id::text,8)||'@example.test'
 where u.id in(select customer_id from t143_fixture);
drop table if exists public.t145_fixture;
create table public.t145_fixture as select * from t143_fixture;
revoke all on public.t145_fixture from public,anon,authenticated,service_role;
commit;
select label,request_id,job_id from public.t145_fixture order by label;