-- T154 R2 / C01 — technician-reported lower final price. Disposable, network-less replica ONLY.
-- Run as supabase_admin after 20261219180000. One transaction, rolled back. Fixture = the T143 suite's own helpers.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'C01 FAIL: %',m; end if; raise notice 'C01 OK: %',m; end$$;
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
 if p_accept is not null then cost_id:=public.stage10_create_additional_cost(job_id,t,500,'T143 synthetic additional scope','t143:'||p_label||':cost','[]');
 perform public.stage10_admin_review_additional_cost(cost_id,admin_id,true,'T143 approved synthetic additional scope',1);
 perform public.stage10_customer_decide_additional_cost(cost_id,c,p_accept,2); end if;
 select x.id,x.additional_intent_id into case_id,additional_id from public.t142_additional_cost_cases x where x.additional_cost_id=cost_id;
 insert into t143_fixture values(p_label,c,t,admin_id,a,(created->>'id')::uuid,job_id,(created->>'paymentIntentId')::uuid,cost_id,case_id,additional_id);
end$$;
create function pg_temp.fp_sql(p_label text,p_amount text,p_reason text,p_tech uuid default null)returns text language sql as $$
 select format('select public.t154_complete_service_job_with_final_price(%L,%L,%s,%L)',f.job_id,coalesce(p_tech,f.technician_id),p_amount,p_reason)
 from t143_fixture f where f.label=p_label$$;

select pg_temp.t143_make_fixture('final-price-main',null);
select pg_temp.t143_make_fixture('final-price-extra',true);
select pg_temp.ok((select amount=2000 and authorized_amount=2000 from public.finance_payment_intents i join t143_fixture f on f.initial_intent_id=i.id where f.label='final-price-main'),'C01-0 fixture PRE_AUTH 2000');

-- C01-1 invalid amounts / reason / actor are refused and leave no report.
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','0','Malzeme gerekmedi, iş kısa sürdü')) ~ 'final price invalid','C01-1 zero refused');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','-10','Malzeme gerekmedi, iş kısa sürdü')) ~ 'final price invalid','C01-1 negative refused');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','1400.555','Malzeme gerekmedi, iş kısa sürdü')) ~ 'final price invalid','C01-1 sub-kuruş refused');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','2000','Malzeme gerekmedi, iş kısa sürdü')) ~ 'must be lower','C01-1 equal refused (normal completion path)');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','2500','Malzeme gerekmedi, iş kısa sürdü')) ~ 'must be lower','C01-1 higher refused (additional-cost path)');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','1400','kısa')) ~ 'reason required','C01-1 reason required');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','1400','Malzeme gerekmedi, iş kısa sürdü',gen_random_uuid())) is not null,'C01-1 other actor refused');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-extra','1400','Malzeme gerekmedi, iş kısa sürdü')) ~ 'not available with additional cost','C01-1 accepted additional cost: lower final price refused (no mixed distribution)');
select pg_temp.ok((select count(*)=0 from public.t100_completion_reports r join t143_fixture f on f.job_id=r.job_id where f.label in('final-price-main','final-price-extra')),'C01-1 no completion report created by refusals');

-- C01-2 valid report: completion reported through the normal flow, no capture, customer notified, 24 h review kept.
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','1400','Malzeme gerekmedi, iş kısa sürdü')) is null,'C01-2 lower final price accepted');
select pg_temp.ok((select deadline-reported_at=interval '24 hours' and response='pending' from public.t100_completion_reports r join t143_fixture f on f.job_id=r.job_id where f.label='final-price-main'),'C01-2 normal 24 h customer review window');
select pg_temp.ok((select public.t100_approved_total(f.request_id)=2000 from t143_fixture f where f.label='final-price-main'),'C01-2 approved total / funding checks unchanged (2000)');
select pg_temp.ok((select count(*)=1 from public.operational_events e join t143_fixture f on f.request_id=e.service_request_id where f.label='final-price-main' and e.event_type='service.final_price_reduced'
  and (e.payload->>'finalAmount')::numeric=1400 and (e.payload->>'approvedAmount')::numeric=2000 and e.payload->>'separateApprovalRequired'='false'),'C01-2 customer notification with new amount, no separate approval');
select pg_temp.ok((select count(*)=0 from public.finance_iyzico_operations o join t143_fixture f on f.initial_intent_id=o.intent_id where f.label='final-price-main' and o.operation='capture'),'C01-2 report alone captures nothing');
select pg_temp.ok((select status='authorized' from public.finance_payment_intents i join t143_fixture f on f.initial_intent_id=i.id where f.label='final-price-main'),'C01-2 PRE_AUTH untouched');
-- C01-3 idempotent replay; a different second report is refused; additional cost is closed afterwards (H-13).
select pg_temp.ok((select (public.t154_complete_service_job_with_final_price(f.job_id,f.technician_id,1400,'Malzeme gerekmedi, iş kısa sürdü')->>'replay')::boolean from t143_fixture f where f.label='final-price-main'),'C01-3 identical replay is a no-op');
select pg_temp.ok(pg_temp.err(pg_temp.fp_sql('final-price-main','1300','Malzeme gerekmedi, iş kısa sürdü')) ~ 'already reported','C01-3 second different final price refused');
select pg_temp.ok(pg_temp.err(format('select public.stage10_create_additional_cost(%L,%L,500,%L,%L,%L)',f.job_id,f.technician_id,'C01 late scope','c01:late','[]')) is not null,'C01-3 additional cost refused after final price') from t143_fixture f where f.label='final-price-main';
select pg_temp.ok((select count(*)=1 from public.t154_final_price_reports p join t143_fixture f on f.request_id=p.service_request_id where f.label='final-price-main'),'C01-3 exactly one final price row');

-- C01-4 customer YES -> finalization amount = final price; partial capture of 1400 verified; remainder recorded as unverified.
do $$declare f t143_fixture%rowtype; rep public.t100_completion_reports%rowtype; fid uuid; fin public.t100_finalizations%rowtype; claim jsonb; op text; pc jsonb; st text;
begin
 select * into f from t143_fixture where label='final-price-main';
 select * into rep from public.t100_completion_reports where job_id=f.job_id;
 perform public.t100_answer_completion(f.job_id,f.customer_id,'yes',rep.report_version::text);
 fid:=public.t100_prepare_finalization(f.job_id);
 select * into fin from public.t100_finalizations where id=fid;
 if fin.amount<>1400 or fin.action<>'distribute' then raise exception 'C01 FAIL: finalization amount % action %',fin.amount,fin.action; end if;
 raise notice 'C01 OK: C01-4 finalization distributes the final price 1400';
 claim:=public.t100_claim_finalization(fid);
 op:='c01-cap-'||replace(gen_random_uuid()::text,'-','');
 perform public.t100_bind_finance_operation(fid,(claim->>'reservation')::uuid,op);
 pc:=public.finance_iyzico_claim_operation(f.initial_intent_id,f.request_id,f.customer_id,f.job_id,'capture',op,op,op,repeat('d',64),1400,'TRY',f.request_id::text,
   (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),null,null);
 perform public.finance_iyzico_finalize_operation(op,(pc->>'claimToken')::uuid,'succeeded',
   (select provider_reference from public.finance_payment_intents where id=f.initial_intent_id),'c01-tx',null,'POST_AUTH',true,false,null);
 perform public.finance_apply_iyzico_operation(f.initial_intent_id,op);
 st:=public.t100_record_finance_result(fid,(claim->>'reservation')::uuid,op,'succeeded');
 if st<>'verified' then raise exception 'C01 FAIL: record result %',st; end if;
 raise notice 'C01 OK: C01-4 partial POST_AUTH of 1400 verified';
end$$;
select pg_temp.ok((select captured_amount=1400 and authorized_amount=2000 from public.finance_payment_intents i join t143_fixture f on f.initial_intent_id=i.id where f.label='final-price-main'),'C01-4 captured 1400 of 2000 authorized');
select pg_temp.ok((select authorization_remainder=600 and remainder_status='bank_release_unverified' from public.t154_final_price_reports p join t143_fixture f on f.request_id=p.service_request_id where f.label='final-price-main'),'C01-4 remainder 600 recorded as bank-release-unverified');
select pg_temp.ok((select count(*)=1 from public.operational_events e join t143_fixture f on f.request_id=e.service_request_id where f.label='final-price-main' and e.event_type='finance.authorization_remainder_unverified' and e.payload->>'providerVerified'='false'),'C01-4 remainder event, no provider-verified claim');
select pg_temp.ok((select coalesce(sum(case when direction='debit' then amount else -amount end),0)=0 from public.finance_ledger_entries l join t143_fixture f on f.initial_intent_id=l.intent_id where f.label='final-price-main'),'C01-4 ledger balanced');
select pg_temp.ok((public.finance_marketplace_split_for(140000,1,'service')->>'technicianMinor')::bigint=98000 and (public.finance_marketplace_split_for(140000,1,'service')->>'platformMinor')::bigint=42000,'C01-4 policy split on captured 1400 = 980 / 420 (no hard-coded rate)');
select pg_temp.ok((select count(*)=1 and min(amount)=1400 and max(amount)=1400 from public.finance_transactions t join t143_fixture f on f.initial_intent_id=t.intent_id where f.label='final-price-main' and t.operation='capture' and t.status='succeeded'),'C01-4 exactly one capture transaction of 1400 (never the full 2000)');
select pg_temp.ok((public.finance_marketplace_split_for(350000,1,'service')->>'technicianMinor')::bigint=245000 and (public.finance_marketplace_split_for(350000,1,'service')->>'platformMinor')::bigint=105000,'C01-5 founder example 5000 -> 3500: technician 2450 / HizmetPey 1050');
select pg_temp.ok(not has_function_privilege('authenticated','public.t154_complete_service_job_with_final_price(uuid,uuid,numeric,text)','EXECUTE')
  and has_function_privilege('service_role','public.t154_complete_service_job_with_final_price(uuid,uuid,numeric,text)','EXECUTE')
  and not has_table_privilege('authenticated','public.t154_final_price_reports','SELECT'),'C01-6 ACL / RLS');
select 'T154_R2_C01_LOWER_FINAL_PRICE_INTEGRATION|PASS' as result;
rollback;
