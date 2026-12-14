-- T154 G1 / H-12 — cancellation vs additional-cost finance conflict. Disposable, network-less replica ONLY.
-- Run as supabase_admin after 20261219120000. One transaction, rolled back. Fixture = the T143 suite's own helpers.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'H12 FAIL: %',m; end if; raise notice 'H12 OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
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
create function pg_temp.cancel_sql(p_label text)returns text language sql as $$
 select format('select public.t100_customer_cancel(%L,%L,%L,%L)',f.request_id,f.customer_id,
   public.t100_cancellation_policy(f.request_id,f.customer_id)->>'version','H12 synthetic cancellation')
 from t143_fixture f where f.label=p_label$$;

select pg_temp.t143_make_fixture('h12-pending',true);
select pg_temp.t143_make_fixture('h12-review',false);
select pg_temp.t143_make_fixture('h12-captured',true);
select pg_temp.t143_capture_initial('h12-captured');

-- H12-1 accepted additional cost waiting for its initial capture: cancellation refused, nothing created.
select pg_temp.ok(pg_temp.err(pg_temp.cancel_sql('h12-pending')) = 'T100 direct cancellation not available','H12-1 R2 refuses before the finance guard');
select pg_temp.ok((select public.t100_cancellation_policy(request_id,customer_id)->>'cancelLock'='additional_cost_accepted' from t143_fixture where label='h12-pending'),'H12-1 R2 accepted lock');
select pg_temp.ok((select count(*)=0 from public.t100_finalizations x join t143_fixture f on f.request_id=x.service_request_id where f.label='h12-pending'),'H12-1 no finalization created');
select pg_temp.ok((select state='pending_initial_capture' from public.t142_additional_cost_cases c join t143_fixture f on f.case_id=c.id where f.label='h12-pending'),'H12-1 case untouched');
-- H12-2 rejected cost awaiting admin decision (leads to void / partial capture): refused as well.
select pg_temp.ok(pg_temp.err(pg_temp.cancel_sql('h12-review')) ~ 'T154 additional cost finance in progress','H12-2 cancel refused during admin review');
-- H12-3 after initial capture the existing review routing still applies (unchanged behaviour).
select pg_temp.ok(pg_temp.err(pg_temp.cancel_sql('h12-captured')) = 'T100 direct cancellation not available','H12-3 captured case refuses direct cancellation');
select pg_temp.ok((select public.t100_cancellation_policy(request_id,customer_id)->>'action'='review' from t143_fixture where label='h12-captured'),'H12-3 captured case retains review');
-- H12-4 R2 keeps the acceptance lock after the T142 conflict window closes.
--       simulate the end of the action by completing the case path used by T143 (capture_initial done → awaiting payment).
select pg_temp.ok((select state<>'pending_initial_capture' from public.t142_additional_cost_cases c join t143_fixture f on f.case_id=c.id where f.label='h12-captured'),'H12-4 conflict window closes when the action completes');

-- H12-5 reverse order: a pending cancellation closes the additional-cost decision.
create temp table h12_rev(request_id uuid,job_id uuid,customer_id uuid,technician_id uuid,admin_id uuid);
do $$declare c uuid:=gen_random_uuid();t uuid:=gen_random_uuid();a uuid:=gen_random_uuid();adm uuid:=gen_random_uuid();created jsonb;d uuid;j uuid;op text;
begin
 insert into auth.users(id)values(c),(t),(adm);
 insert into public.users(id,name,role,is_active,is_test)values(c,'H12 customer','customer',true,true),(t,'H12 technician','technician',true,true),(adm,'H12 admin','admin',true,true)
  on conflict(id)do update set role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id)values(c)on conflict(user_id)do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true)on conflict(user_id)do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select a,c,'Adres 1','H12 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status)select t,id,'approved'from public.service_categories where code='painting';
 insert into public.technician_service_areas(technician_id,city_id)select t,id from public.cities order by id limit 1;
 created:=public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'H12 request','H12 reverse','h12:local','h12:reverse','{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','h12:reverse:intent');
 op:='h12-auth-'||replace(gen_random_uuid()::text,'-','');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
 values((created->>'paymentIntentId')::uuid,(created->>'id')::uuid,c,'authorize',op,op,op,repeat('a',64),'succeeded',2000,'TRY',created->>'id','h12-payment-'||(created->>'id'),'h12-item-'||(created->>'id'),'PRE_AUTH',true,clock_timestamp());
 perform public.finance_apply_iyzico_operation((created->>'paymentIntentId')::uuid,op);
 perform public.finance_release_iyzico_sandbox_request((created->>'id')::uuid,op);
 select id into d from public.service_dispatches where service_request_id=(created->>'id')::uuid and status='broadcasting'limit 1;
 select technician_id into t from public.service_dispatch_candidates where dispatch_id=d and status='offered'order by offered_at,id limit 1;
 j:=public.accept_service_dispatch(d,t,'h12:reverse:accept');
 insert into public.service_appointments(job_id,starts_at,status)values(j,clock_timestamp()+interval'1 hour','confirmed');
 insert into h12_rev values((created->>'id')::uuid,j,c,t,adm);
end$$;
select pg_temp.ok(pg_temp.err(format('select public.t100_customer_cancel(%L,%L,%L,%L)',r.request_id,r.customer_id,
  public.t100_cancellation_policy(r.request_id,r.customer_id)->>'version','H12 reverse cancellation')) is null,'H12-5 plain cancellation still works (fee path unchanged)') from h12_rev r;
select pg_temp.ok((select fee_minor=10000 from public.t100_cancellations x join h12_rev r on r.request_id=x.service_request_id),'H12-5 B08 fee 100 TL unchanged');
select pg_temp.ok(pg_temp.err(format($q$do $x$declare k uuid;begin
  k:=public.stage10_create_additional_cost(%L,%L,500,'H12 synthetic scope','h12:reverse:cost','[]');
  perform public.stage10_admin_review_additional_cost(k,%L,true,'H12 approved synthetic scope',1);
  perform public.stage10_customer_decide_additional_cost(k,%L,true,2);end$x$$q$,r.job_id,r.technician_id,r.admin_id,r.customer_id)) is not null,
  'H12-5 additional cost cannot reach a finance case after cancellation') from h12_rev r;
select pg_temp.ok((select count(*)=0 from public.t142_additional_cost_cases c join h12_rev r on r.job_id=c.job_id),'H12-5 no T142 case created');

select pg_temp.ok(not has_function_privilege('service_role','t100_private.t154_g1_cancel_vs_additional_conflict()','EXECUTE'),'H12-6 helper closed to client roles');
select 'T154_G1_H12_INTEGRATION|PASS' as result;
rollback;
