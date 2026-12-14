-- T154 G1 / C06 — additional-cost payment attempts. Disposable, network-less Hosted TEST replica ONLY.
-- Run as supabase_admin after 20261219110000:  psql -v t154_disposable=network-none-replica -f <this file>
-- One transaction, rolled back. Fixture helpers are the T143 suite's own (copied verbatim); every provider outcome
-- goes through the real claim / finalize / apply / record functions with triggers on.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'C06 FAIL: %',m; end if; raise notice 'C06 OK: %',m; end$$;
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

select pg_temp.t143_make_fixture('success',true);
select pg_temp.t143_make_fixture('failed',true);
select pg_temp.t143_make_fixture('unknown',true);
select pg_temp.t143_make_fixture('threeds',true);
select pg_temp.t143_make_fixture('bad-evidence',true);
select pg_temp.t143_make_fixture('rejected',false);
select pg_temp.t143_make_fixture('rejected-void',false);
select pg_temp.t143_make_fixture('rejected-timeout',false);


-- Like pg_temp.t143_direct, but stops after claim+finalize to model an unresolved attempt, and returns the op id.
create function pg_temp.attempt(p_label text,p_outcome text)returns text language plpgsql as $$
begin return pg_temp.t143_direct(p_label,p_outcome,case when p_outcome='declined'then '10051' end);end$$;
create function pg_temp.st(p_label text)returns text language sql as $$
 select c.state from public.t142_additional_cost_cases c join t143_fixture f on f.case_id=c.id where f.label=p_label$$;
create function pg_temp.ops(p_label text)returns bigint language sql as $$
 select count(*) from public.finance_iyzico_operations o join t143_fixture f on f.additional_intent_id=o.intent_id
 where f.label=p_label and o.operation='direct_charge'$$;

select pg_temp.t143_make_fixture('c06-retry',true);
select pg_temp.t143_make_fixture('c06-limit',true);
select pg_temp.t143_make_fixture('c06-unknown',true);
select pg_temp.t143_capture_initial('c06-retry');
select pg_temp.t143_capture_initial('c06-limit');
select pg_temp.t143_capture_initial('c06-unknown');

-- C06-1 first attempt declined (signed) → waiting; second attempt with a new operation succeeds; work continues.
select pg_temp.attempt('c06-retry','declined');
select pg_temp.ok(pg_temp.st('c06-retry')='additional_payment_failed','C06-1 first verified decline leaves the case waiting');
select pg_temp.ok((select count(*)=1 from public.finance_reconciliation_issues r join t143_fixture f on f.initial_intent_id=r.intent_id
  where f.label='c06-retry' and r.code='t143_initial_capture_refund_review' and r.status='open'),'C06-1 decline opened the refund review');
select pg_temp.attempt('c06-retry','succeeded');
select pg_temp.ok(pg_temp.st('c06-retry')='ready_to_continue','C06-1 second attempt succeeded and the service may continue');
select pg_temp.ok(pg_temp.ops('c06-retry')=2,'C06-1 exactly two direct charges');
select pg_temp.ok((select status='captured' and captured_amount=amount from public.finance_payment_intents i join t143_fixture f on f.additional_intent_id=i.id where f.label='c06-retry'),'C06-1 additional intent captured once');
select pg_temp.ok((select count(*)=1 from public.finance_transactions t join t143_fixture f on f.additional_intent_id=t.intent_id where f.label='c06-retry' and t.status='succeeded'),'C06-1 one succeeded transaction, no double charge');
select pg_temp.ok((select count(*)=0 from public.finance_reconciliation_issues r join t143_fixture f on f.initial_intent_id=r.intent_id
  where f.label='c06-retry' and r.code='t143_initial_capture_refund_review' and r.status='open'),'C06-1 superseded refund review resolved by the retry');
select pg_temp.ok((select count(*)=1 from public.operational_events e join t143_fixture f on f.request_id=e.service_request_id
  where f.label='c06-retry' and e.event_type='additional_cost.direct_payment_retry_opened'),'C06-1 retry opening is audited');
select pg_temp.ok((select sum(case when direction='debit'then amount else -amount end)=0 from public.finance_ledger_entries l join t143_fixture f on f.additional_intent_id=l.intent_id where f.label='c06-retry'),'C06-1 ledger balanced');
-- No further attempt after success.
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='c06-retry'),(select customer_id from t143_fixture where label='c06-retry'),'c06-after-success-op1')) is not null,
  'C06-1 no new attempt after a successful charge');

-- C06-2 three declines → waiting, technician/ops informed once, no 4th attempt, main service not cancelled.
select pg_temp.attempt('c06-limit','declined');
select pg_temp.attempt('c06-limit','declined');
select pg_temp.attempt('c06-limit','declined');
select pg_temp.ok(pg_temp.ops('c06-limit')=3,'C06-2 three attempts recorded');
select pg_temp.ok(pg_temp.st('c06-limit')='additional_payment_failed','C06-2 payment waits after the third decline');
select pg_temp.ok((select count(*)=1 from public.operational_events e join t143_fixture f on f.request_id=e.service_request_id
  where f.label='c06-limit' and e.event_type='additional_cost.direct_payment_attempts_exhausted'),'C06-2 exhaustion announced once');
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='c06-limit'),(select customer_id from t143_fixture where label='c06-limit'),'c06-fourth-attempt-op'))
  ~ 'attempt limit reached','C06-2 fourth authority refused');
select pg_temp.ok(pg_temp.err(format($q$select public.finance_iyzico_claim_operation(%L,%L,%L,null,'direct_charge','c06-fourth-claim-op','c06-fourth-claim-op','c06-fourth-claim-op',repeat('d',64),500,'TRY',%L,null,null,null)$q$,
  (select additional_intent_id from t143_fixture where label='c06-limit'),(select request_id from t143_fixture where label='c06-limit'),
  (select customer_id from t143_fixture where label='c06-limit'),(select request_id::text from t143_fixture where label='c06-limit'))) is not null,
  'C06-2 fourth provider claim refused even without an authority');
select pg_temp.ok(pg_temp.ops('c06-limit')=3,'C06-2 still three: the counter never resets');
select pg_temp.ok((select r.status not in('cancelled') from public.service_requests r join t143_fixture f on f.request_id=r.id where f.label='c06-limit')
  and (select j.status in('assigned','in_progress') from public.service_jobs j join t143_fixture f on f.job_id=j.id where f.label='c06-limit'),
  'C06-2 main service not cancelled');
select pg_temp.ok((select count(*)=0 from public.finance_transactions t join t143_fixture f on f.additional_intent_id=t.intent_id where f.label='c06-limit' and t.status='succeeded'),'C06-2 nothing charged');
select pg_temp.ok((select max(attempt_no)=3 from public.t143_additional_payment_authorities a join t143_fixture f on f.case_id=a.case_id where f.label='c06-limit'),'C06-2 authorities numbered 1..3');

-- C06-3 unresolved attempt blocks any new attempt (no second money movement while undetermined).
select pg_temp.attempt('c06-unknown','unknown');
select pg_temp.ok(pg_temp.st('c06-unknown')='additional_payment_unknown','C06-3 unresolved attempt holds the case');
select pg_temp.ok(pg_temp.err(format('select public.t143_authorize_additional_payment(%L,%L,%L)',
  (select additional_intent_id from t143_fixture where label='c06-unknown'),(select customer_id from t143_fixture where label='c06-unknown'),'c06-after-unknown-op')) is not null,
  'C06-3 new attempt refused while the previous result is unknown');
select pg_temp.ok(pg_temp.ops('c06-unknown')=1,'C06-3 no second charge');

-- C06-4 idempotent replay of the same attempt id and immutability of authority evidence.
select pg_temp.ok((select (public.t143_authorize_additional_payment(f.additional_intent_id,f.customer_id,a.operation_id)->>'attempt')::int=a.attempt_no
  from t143_fixture f join public.t143_additional_payment_authorities a on a.case_id=f.case_id where f.label='c06-limit' and a.attempt_no=2),
  'C06-4 replaying an attempt id returns that attempt');
select pg_temp.ok(pg_temp.err($q$update public.t143_additional_payment_authorities set attempt_no=1 where attempt_no=3$q$) is not null,'C06-4 authority rows stay immutable');

-- C06-5 privileges unchanged: only postgres executes the authority function; helper stays private.
select pg_temp.ok(not has_function_privilege('authenticated','public.t143_authorize_additional_payment(uuid,uuid,text)','EXECUTE')
  and not has_function_privilege('anon','public.t143_authorize_additional_payment(uuid,uuid,text)','EXECUTE')
  and not has_function_privilege('service_role','t100_private.t154_g1_additional_attempts_exhausted()','EXECUTE'),'C06-5 privileges');

select 'T154_G1_C06_INTEGRATION|PASS' as result;
rollback;
