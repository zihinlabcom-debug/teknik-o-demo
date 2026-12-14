-- T154 A5 — integration test on a disposable, network-less Hosted TEST replica ONLY
-- (tests/t151-db-alignment/build-replica.sh, container name hizmetpey-t151-*). Never run against a hosted project.
-- Run as supabase_admin after A1, A3 and A5:  psql -v t154_disposable=network-none-replica -f <this file>
-- Everything runs inside one transaction that is rolled back: the replica keeps no fixture rows. Negative cases run
-- inside probes that roll back their own effects. Synthetic data only; keys are synthetic strings, never real keys.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
     or current_database()<>'postgres'
     or not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719')
     or to_regprocedure('public.t154_payout_claim_next(integer)') is null
  then raise exception 'Refusing T154 A5 tests outside a local network-less Hosted TEST replica with A5'; end if;
end $$;

begin;

create or replace function pg_temp.assert_true(value boolean,message text)
returns void language plpgsql as $$
begin
  if value is distinct from true then raise exception 'ASSERT: %',message; end if;
end $$;

create or replace function pg_temp.expect_error(statement text,pattern text)
returns void language plpgsql as $$
declare failed boolean:=false;detail text;
begin
  begin execute statement;
  exception when others then failed:=true;detail:=sqlerrm; end;
  if not failed then raise exception 'ASSERT: expected failure for %',statement; end if;
  if detail !~* pattern then raise exception 'ASSERT: wrong failure %, expected %',detail,pattern; end if;
end $$;

-- Runs statements, checks a condition, then rolls everything back (subtransaction).
create or replace function pg_temp.probe(statements text,check_sql text,message text)
returns void language plpgsql as $$
declare ok boolean;
begin
  begin
    execute statements;
    execute check_sql into ok;
    if ok is distinct from true then raise exception 'ASSERT: %',message; end if;
    raise exception 'T154_PROBE_ROLLBACK';
  exception when others then
    if sqlerrm<>'T154_PROBE_ROLLBACK' then raise; end if;
  end;
end $$;

create or replace function pg_temp.h(k text) returns text language sql as $$ select public.t154_key_sha256(k) $$;

-- ---- S0: standard mode — every A5 entry point is inert -------------------------------------------------------------
set local session_replication_role=replica;
update public.finance_runtime_config set provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true,
  gate_mode='test_only' where id=1;
set local session_replication_role=origin;
do $$ begin
  perform pg_temp.assert_true(public.t154_payout_candidates(10)='[]'::jsonb,'S0 standard: no candidates');
  perform pg_temp.assert_true(public.t154_payout_claim_next(60) is null,'S0 standard: nothing to lease');
  perform pg_temp.assert_true(public.t154_merchant_model_at(clock_timestamp())='standard','S0 model history default');
  perform pg_temp.expect_error($q$select public.t154_payout_claim_retrieve(gen_random_uuid(),null,null,repeat('a',64))$q$,'marketplace disabled');
  perform pg_temp.assert_true((public.finance_marketplace_split_for(1001,1,'service')->>'technicianMinor')::bigint=701,'S0 70/30 half-up');
  perform pg_temp.assert_true((public.finance_marketplace_split_for(1001,1,'additional')->>'technicianMinor')::bigint=1001,'S0 additional 100%');
  perform pg_temp.assert_true((public.finance_marketplace_split_for(1001,1,'additional')->>'platformMinor')::bigint=0,'S0 additional platform 0');
  perform pg_temp.expect_error($q$select public.finance_marketplace_split_for(100,1,'tip')$q$,'purpose invalid');
  perform pg_temp.assert_true(public.t154_submerchant_price_for(4200,10000,6000)=7000,'S0 partial capture inverse scaling');
  perform pg_temp.expect_error($q$select public.t154_submerchant_price_for(7001,10000,7000)$q$,'input invalid');
  -- complaints never decide payout content (target/amount). T154 G1 / D07 (locked): an open complaint or warranty
  -- claim may only HOLD the payout, via the single 'complaint_review_hold' refusal.
  perform pg_temp.assert_true(pg_get_functiondef('public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer)'::regprocedure)
    !~* 'complaint' or (select count(*) from regexp_matches(pg_get_functiondef('public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer)'::regprocedure),'then return ''complaint_review_hold''','g'))=1,
    'S0 complaints can at most hold the payout');
end $$;

-- ---- S1: merchant-model switch lock and history ----------------------------------------------------------------------
-- fixtures that exist before the switch (standard period)
set local session_replication_role=replica;
insert into auth.users(id) values
 ('15450000-0000-4000-8000-000000000001'),('15450000-0000-4000-8000-000000000002'),('15450000-0000-4000-8000-000000000003');
insert into public.users(id,name,role,is_active,is_test) values
 ('15450000-0000-4000-8000-000000000001','T154 A5 synthetic customer','customer',true,true),
 ('15450000-0000-4000-8000-000000000002','T154 A5 synthetic technician 1','technician',true,true),
 ('15450000-0000-4000-8000-000000000003','T154 A5 synthetic technician 2','technician',true,true);
insert into public.service_requests(id,customer_id) values
 ('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001'),
 ('15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000001'),
 ('15450000-0000-4000-8000-000000000109','15450000-0000-4000-8000-000000000001');
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,
  status,currency,amount,authorized_amount,creation_idempotency_key) values
 ('15450000-0000-4000-8000-000000000209','15450000-0000-4000-8000-000000000109',gen_random_uuid(),
  '15450000-0000-4000-8000-000000000001','iyzico','sandbox','initial','authorized','TRY',50.00,50.00,'t154-a5-fixture-wip');
set local session_replication_role=origin;
do $$ begin
  perform pg_temp.assert_true(public.t154_finance_work_in_progress()='payment_in_progress','S1 authorized intent is work in progress');
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='marketplace' where id=1$q$,
    'merchant model change refused: payment_in_progress');
  perform pg_temp.assert_true(not exists(select 1 from public.finance_merchant_model_history),'S1 refused switch leaves no history');
end $$;
set local session_replication_role=replica;
update public.finance_payment_intents set status='voided' where id='15450000-0000-4000-8000-000000000209';
set local session_replication_role=origin;
update public.finance_runtime_config set merchant_model='marketplace' where id=1;
do $$ begin
  perform pg_temp.assert_true((select count(*) from public.finance_merchant_model_history)=1,'S1 switch recorded');
  perform pg_temp.assert_true(public.t154_merchant_model_at(clock_timestamp())='marketplace','S1 model now marketplace');
  perform pg_temp.assert_true(public.t154_merchant_model_at('2026-01-01')='standard','S1 earlier payments stay standard');
  perform pg_temp.expect_error($q$delete from public.finance_merchant_model_history$q$,'append');
  -- other runtime columns stay writable (trigger fires only on a merchant_model change)
  update public.finance_runtime_config set updated_at=clock_timestamp() where id=1;
end $$;

-- ---- marketplace-period fixtures ------------------------------------------------------------------------------------
-- R1: main service 100.00 TRY, job completed 25 h ago (hold passed), tech1.
-- R2: additional cost 40.00 TRY on a job completed 1 h ago (hold running), tech2.
set local session_replication_role=replica;
insert into public.service_jobs(id,service_request_id,technician_id,status,completed_at,created_at) values
 ('15450000-0000-4000-8000-000000000301','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000002',
  'completed',clock_timestamp()-interval '25 hours',clock_timestamp()-interval '30 hours'),
 ('15450000-0000-4000-8000-000000000302','15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000003',
  'completed',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '5 hours');
insert into public.service_additional_cost_requests(id,service_request_id,job_id,technician_id,original_quote_id,
  original_total,requested_amount,reason,status,final_total,idempotency_key) values
 ('15450000-0000-4000-8000-000000000501','15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000302',
  '15450000-0000-4000-8000-000000000003',gen_random_uuid(),100.00,40.00,'T154 A5 synthetic additional cost reason',
  'customer_accepted',140.00,'t154-a5-cost-1');
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,
  status,currency,amount,authorized_amount,captured_amount,provider_reference,creation_idempotency_key,created_at,
  additional_cost_id,approval_version) values
 ('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000101',gen_random_uuid(),
  '15450000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',100.00,100.00,100.00,'pay-r1',
  't154-a5-fixture-r1',clock_timestamp(),null,null),
 ('15450000-0000-4000-8000-000000000203','15450000-0000-4000-8000-000000000102',gen_random_uuid(),
  '15450000-0000-4000-8000-000000000001','iyzico','sandbox','additional','captured','TRY',40.00,40.00,40.00,'pay-r2a',
  't154-a5-fixture-r2a',clock_timestamp(),'15450000-0000-4000-8000-000000000501',1);
insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,job_id,provider,environment,operation,
  operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,
  provider_phase,signature_verified,retryable,lease_expires_at) values
 ('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001',
  '15450000-0000-4000-8000-000000000301','iyzico','sandbox','capture','t154a5-cap-r1','t154a5:capture:r1','t154a5-conv-cap-r1',
  repeat('a',64),'succeeded',100.00,'TRY','basket-r1','pay-r1','POST_AUTH',true,false,clock_timestamp()),
 ('15450000-0000-4000-8000-000000000203','15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000001',
  null,'iyzico','sandbox','direct_charge','t154a5-dc-r2','t154a5:direct_charge:r2','t154a5-conv-dc-r2',
  repeat('b',64),'succeeded',40.00,'TRY','basket-r2','pay-r2a','AUTH',true,false,clock_timestamp());
insert into public.t100_finalizations(id,service_request_id,job_id,source,action,amount,intent_id,state,verified_at) values
 ('15450000-0000-4000-8000-000000000401','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301',
  'customer_yes','distribute',100.00,'15450000-0000-4000-8000-000000000201','verified',clock_timestamp()),
 ('15450000-0000-4000-8000-000000000402','15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000302',
  'customer_yes','distribute',140.00,'15450000-0000-4000-8000-000000000203','verified',clock_timestamp());
set local session_replication_role=origin;
insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key,status,last_verified_at)
  values('sandbox','platform','hp-platform-a5','PRIVATE_COMPANY','synthetic-platform-key-a5','active',clock_timestamp());
insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type,submerchant_key,status,last_verified_at)
  values('sandbox','technician','15450000-0000-4000-8000-000000000002','hp-tech-a5-1','PERSONAL','synthetic-tech1-key-a5','active',clock_timestamp()),
        ('sandbox','technician','15450000-0000-4000-8000-000000000003','hp-tech-a5-2','PERSONAL','synthetic-tech2-key-a5','active',clock_timestamp());

-- ---- S2: candidates, signed registration, assignment planning (server rows only) -------------------------------------
do $$
declare c jsonb; r jsonb; item uuid; item2 uuid; a public.finance_payout_assignments%rowtype; asg uuid;
begin
  perform pg_temp.assert_true(public.t154_finance_work_in_progress()='payout_not_registered','S2 lock: captured marketplace payment pending');
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='standard' where id=1$q$,'payout_not_registered');
  c:=public.t154_payout_candidates(10);
  perform pg_temp.assert_true(jsonb_array_length(c)=2,'S2 two candidates');
  perform pg_temp.assert_true(c @> '[{"intentId":"15450000-0000-4000-8000-000000000201","purpose":"service","paymentId":"pay-r1","basketId":"basket-r1","authorizationAmount":"100.00","capturedAmount":"100.00"}]','S2 R1 candidate');
  perform pg_temp.assert_true(c @> '[{"intentId":"15450000-0000-4000-8000-000000000203","purpose":"additional","basketId":"basket-r2"}]','S2 R2 candidate');
  -- unsigned retrieve: recorded unknown, cannot register
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,false,'invalid_response_signature',
    null,null,null,null,null,null,null,null);
  perform pg_temp.expect_error(format($q$select public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',%L)$q$,r->>'operationId'),'evidence invalid');
  -- wrong initial target (technician key on a service item) is refused
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    pg_temp.h('synthetic-tech1-key-a5'),10000,10000,0,0,1::smallint,'POST_AUTH');
  perform pg_temp.expect_error(format($q$select public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',%L)$q$,r->>'operationId'),'initial target mismatch');
  -- wrong amount refused
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    pg_temp.h('synthetic-platform-key-a5'),10000,9000,0,0,1::smallint,'POST_AUTH');
  perform pg_temp.expect_error(format($q$select public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',%L)$q$,r->>'operationId'),'amount mismatch');
  -- correct signed evidence: platform key, share 0, awaiting approval
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    pg_temp.h('synthetic-platform-key-a5'),10000,10000,0,0,1::smallint,'POST_AUTH'))->>'state'='evidence','S2 evidence recorded');
  item:=public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',r->>'operationId');
  perform pg_temp.assert_true(public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',r->>'operationId')=item,'S2 register idempotent');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payment_items where id=item and purpose='service'
    and item_price_minor=10000 and paid_price_minor=10000 and initial_submerchant_price_minor=0 and payment_transaction_id='ptx-r1'),'S2 service item');
  asg:=public.t154_payout_plan_assignment(item);
  perform pg_temp.assert_true(public.t154_payout_plan_assignment(item)=asg,'S2 plan idempotent');
  select * into a from public.finance_payout_assignments where id=asg;
  perform pg_temp.assert_true(a.state='planned' and a.technician_minor=7000 and a.platform_minor=3000 and a.submerchant_price_minor=7000
    and a.technician_id='15450000-0000-4000-8000-000000000002'
    and a.approve_not_before=a.service_completed_at+interval '24 hours','S2 R1 assignment 70/30 with 24 h hold');
  -- R2: additional item already on tech2 at 100 %
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000203',null,null,repeat('d',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000,4000,4000,1::smallint,'AUTH');
  item2:=public.t154_payout_register_item('15450000-0000-4000-8000-000000000203',r->>'operationId');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payment_items where id=item2 and purpose='additional'
    and initial_submerchant_price_minor=4000),'S2 additional item');
  asg:=public.t154_payout_plan_assignment(item2);
  select * into a from public.finance_payout_assignments where id=asg;
  perform pg_temp.assert_true(a.technician_minor=4000 and a.platform_minor=0 and a.submerchant_price_minor=4000
    and a.technician_id='15450000-0000-4000-8000-000000000003','S2 additional assignment 100 % technician');
  perform pg_temp.assert_true(public.t154_payout_candidates(10)='[]'::jsonb,'S2 no candidates left');
  -- a direct insert with a 70/30 split on the additional item is refused by the guard
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
    select %L,'15450000-0000-4000-8000-000000000402','15450000-0000-4000-8000-000000000302','15450000-0000-4000-8000-000000000003',
      id,1,4000,2800,1200,2800,'planned',2 from public.finance_submerchants where external_id='hp-tech-a5-2'$q$,item2),'amount mismatch');
end $$;

-- ---- S3: lease queue -------------------------------------------------------------------------------------------------
create temp table t154_lease(k text primary key,v jsonb) on commit drop;
do $$
declare l jsonb; l2 jsonb;
begin
  l:=public.t154_payout_claim_next(120);
  perform pg_temp.assert_true(l is not null and l->>'state'='planned','S3 a planned row is leased');
  perform pg_temp.assert_true(l ? 'targetSubmerchantKey' and l ? 'databaseNow' and l ? 'approveNotBefore','S3 lease payload');
  l2:=public.t154_payout_claim_next(120);
  perform pg_temp.assert_true(l2 is not null and l2->>'assignmentId'<>l->>'assignmentId','S3 second lease takes the other row');
  perform pg_temp.assert_true(public.t154_payout_claim_next(120) is null,'S3 leased rows are not handed out twice');
  insert into t154_lease values('r1',case when l->>'purpose'='service' then l else l2 end),('r2',case when l->>'purpose'='service' then l2 else l end);
  perform pg_temp.expect_error(format($q$select public.t154_payout_claim_mutation(%L,gen_random_uuid(),'item_update',repeat('e',64),1,%L,7000,7000)$q$,
    l->>'assignmentId',pg_temp.h('synthetic-tech1-key-a5')),'lease lost');
end $$;

-- ---- S4: R2 additional — no update needed; verified by a signed retrieve; 24 h hold holds ------------------------------
do $$
declare l jsonb; r jsonb; m jsonb;
begin
  select v into l from t154_lease where k='r2';
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,(l->>'assignmentId')::uuid,(l->>'leaseToken')::uuid,repeat('f',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000,4000,4000,1::smallint,'AUTH'))->>'state'='verified','S4 additional verified without update');
  m:=public.t154_payout_claim_mutation((l->>'assignmentId')::uuid,(l->>'leaseToken')::uuid,'item_approve',repeat('9',64),1,
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000);
  perform pg_temp.assert_true(m->>'kind'='refused' and m->>'code'='payout_hold_24h' and not (m ? 'blocked'),'S4 24 h hold refuses approve, not blocking');
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=(l->>'assignmentId')::uuid)='verified','S4 still verified');
  perform public.t154_payout_release((l->>'assignmentId')::uuid,(l->>'leaseToken')::uuid,0,'payout_hold_24h');
  perform pg_temp.assert_true(public.t154_payout_claim_next(60) is null,'S4 verified row waits for its hold (r1 still leased)');
end $$;

-- ---- S5: R1 service — update, verification, every approval gate, approval ------------------------------------------------
do $$
declare l jsonb; r jsonb; m jsonb; asg uuid; tok uuid; fp text:=repeat('1',64); fpa text:=repeat('2',64);
  tk text:=pg_temp.h('synthetic-tech1-key-a5');
begin
  select v into l from t154_lease where k='r1'; asg:=(l->>'assignmentId')::uuid; tok:=(l->>'leaseToken')::uuid;
  -- before any update the retrieve shows the initial platform target: stays planned
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('3',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    pg_temp.h('synthetic-platform-key-a5'),10000,10000,0,0,1::smallint,'POST_AUTH'))->>'state'='planned','S5 initial target -> planned');
  -- approve before verification is refused
  m:=public.t154_payout_claim_mutation(asg,tok,'item_approve',fpa,1,tk,7000,7000);
  perform pg_temp.assert_true(m->>'code'='assignment_state','S5 approve before verification refused');
  -- update claim with the server values
  m:=public.t154_payout_claim_mutation(asg,tok,'item_update',fp,1,tk,7000,7000);
  perform pg_temp.assert_true(m->>'kind'='claimed','S5 update claimed');
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=asg)='updating','S5 updating');
  perform pg_temp.assert_true((public.t154_payout_claim_mutation(asg,tok,'item_update',fp,1,tk,7000,7000))->>'code'='reconcile_first','S5 single flight');
  perform pg_temp.expect_error(format($q$select public.t154_payout_claim_mutation(%L,%L,'item_update',repeat('7',64),1,%L,7000,7000)$q$,asg,tok,tk),'fingerprint mismatch');
  perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'accepted','unsigned_item_update');
  perform pg_temp.assert_true((select state from public.finance_marketplace_operations where operation_id=m->>'operationId')='accepted','S5 unsigned success is only accepted');
  -- signed retrieve proves the update
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('3',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    tk,10000,10000,7000,7000,1::smallint,'POST_AUTH'))->>'state'='verified','S5 verified');
  perform pg_temp.assert_true((select state from public.finance_marketplace_operations where operation_id=m->>'operationId')='succeeded'
    and (select resolution_evidence_operation_id from public.finance_marketplace_operations where operation_id=m->>'operationId')=r->>'operationId',
    'S5 update resolved by evidence');
  perform pg_temp.assert_true((select verified_evidence_operation_id from public.finance_payout_assignments where id=asg)=r->>'operationId','S5 evidence bound');

  -- §2.5 gates (each probe rolls back)
  perform pg_temp.probe(format($q$select public.t154_payout_claim_mutation(%L,%L,'item_approve',%L,2,%L,7000,7000)$q$,asg,tok,fpa,tk),
    'select true','S5 probe revision');
  perform pg_temp.assert_true((public.t154_payout_approve_gate(asg,tk,7000,7000,2))='assignment_not_verified','S5 revision mismatch refused');
  perform pg_temp.assert_true((public.t154_payout_approve_gate(asg,tk,7000,6999,1))='wrong_amount','S5 wrong payout refused');
  perform pg_temp.assert_true((public.t154_payout_approve_gate(asg,pg_temp.h('synthetic-tech2-key-a5'),7000,7000,1))='wrong_technician','S5 other technician refused');
  perform pg_temp.assert_true((public.t154_payout_approve_gate(asg,pg_temp.h('synthetic-platform-key-a5'),7000,7000,1))='wrong_technician','S5 platform key refused');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
        business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,payment_transaction_id,signature_verified,retryable,lease_expires_at)
      values('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001',
        'iyzico','sandbox','refund','t154a5-ref-r1','t154a5:refund:r1','t154a5-conv-ref-r1',repeat('a',64),'succeeded',10.00,'TRY',
        'pay-r1','ptx-r1',true,false,clock_timestamp());
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='marketplace_refund_review'$q$,asg,tk),'S5 refund blocks approval');
  perform pg_temp.probe(format($q$select public.t154_payout_claim_mutation(%L,%L,'item_update',%L,1,%L,7000,7000)$q$,asg,tok,fp,tk),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='verified'$q$,asg),'S5 update after verification refused');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
        business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,payment_transaction_id,signature_verified,retryable,lease_expires_at)
      values('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001',
        'iyzico','sandbox','refund','t154a5-ref-r1b','t154a5:refund:r1b','t154a5-conv-ref-r1b',repeat('a',64),'succeeded',10.00,'TRY',
        'pay-r1','ptx-r1',true,false,clock_timestamp());
      set local session_replication_role=origin;
      create temp table t154_probe_out on commit drop as select public.t154_payout_claim_mutation('$q$||asg||$q$','$q$||tok||$q$','item_approve','$q$||fpa||$q$',1,'$q$||tk||$q$',7000,7000) as m;$q$,
    format($q$select (select m->>'blocked' from t154_probe_out)='true'
      and (select state||':'||block_code from public.finance_payout_assignments where id=%L)='blocked:marketplace_refund_review'
      and exists(select 1 from public.finance_reconciliation_issues where intent_id='15450000-0000-4000-8000-000000000201'
                 and code='marketplace_refund_review' and status='open')$q$,asg),'S5 refund review blocks and opens an issue');
  perform pg_temp.probe($q$insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000201','t145_capture_unknown')$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='financial_dispute_open'$q$,asg,tk),'S5 open financial issue blocks');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_jobs(service_request_id,technician_id,status,created_at) values
        ('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000003','assigned',clock_timestamp());
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='wrong_technician'$q$,asg,tk),'S5 newer job blocks (wrong technician)');
  perform pg_temp.probe($q$update public.finance_submerchants set status='disabled' where external_id='hp-tech-a5-1'$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='target_not_eligible'$q$,asg,tk),'S5 disabled target blocks');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      update public.t100_finalizations set state='unknown',verified_at=null where id='15450000-0000-4000-8000-000000000401';
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='finalization_not_verified'$q$,asg,tk),'S5 unverified finalization blocks');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
        business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,signature_verified,retryable,lease_expires_at)
      values('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001',
        'iyzico','sandbox','cancel','t154a5-can-r1','t154a5:cancel:r1','t154a5-conv-can-r1',repeat('a',64),'unknown',10.00,'TRY',
        'pay-r1',false,false,clock_timestamp());
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='provider_operation_unresolved'$q$,asg,tk),'S5 unresolved provider op blocks');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_additional_cost_requests(service_request_id,job_id,technician_id,original_quote_id,original_total,
        requested_amount,reason,status,idempotency_key) values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301',
        '15450000-0000-4000-8000-000000000002',gen_random_uuid(),100.00,20.00,'T154 A5 synthetic undecided additional cost','pending_admin','t154-a5-cost-2');
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='additional_cost_undecided'$q$,asg,tk),'S5 undecided additional cost blocks');
  perform pg_temp.probe(format($q$set local session_replication_role=replica;
      update public.finance_marketplace_operations set updated_at=clock_timestamp()-interval '11 minutes' where operation_id=%L;
      set local session_replication_role=origin;$q$,r->>'operationId'),
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='evidence_stale'$q$,asg,tk),'S5 stale evidence refused');
  perform pg_temp.probe($q$update public.finance_runtime_config set iyzico_sandbox_enabled=false where id=1$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='marketplace_disabled'$q$,asg,tk),'S5 runtime off blocks');
  perform pg_temp.probe(format($q$create temp table t154_p0 on commit drop as
        select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',%L,%L,repeat('3',64)) r;
      select public.t154_payout_finalize_retrieve((select r->>'operationId' from t154_p0),(select (r->>'claimToken')::uuid from t154_p0),
        false,'invalid_response_signature',null,null,null,null,null,null,null,null);$q$,asg,tok),
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1) is null
      and (select state from public.finance_payout_assignments where id=%L)='verified'$q$,asg,tk,asg),
    'S5 an unsigned read neither blocks nor changes the assignment');
  perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,7000,7000,1) is null,'S5 all gates pass');

  -- approve: unknown answer -> signed retrieve shows not applied -> one bounded retry -> still not applied -> blocked (probe)
  perform pg_temp.probe(format($q$
      create temp table t154_p1 on commit drop as select public.t154_payout_claim_mutation(%1$L,%2$L,'item_approve',%3$L,1,%4$L,7000,7000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from t154_p1),(select (m->>'claimToken')::uuid from t154_p1),'unknown','provider_http_error');
      create temp table t154_p2 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',%1$L,%2$L,repeat('3',64)) r;
      create temp table t154_p3 on commit drop as select public.t154_payout_finalize_retrieve((select r->>'operationId' from t154_p2),(select (r->>'claimToken')::uuid from t154_p2),true,null,'ptx-r1',%4$L,10000,10000,7000,7000,1::smallint,'POST_AUTH') s;
      create temp table t154_p4 on commit drop as select public.t154_payout_claim_mutation(%1$L,%2$L,'item_approve',%3$L,1,%4$L,7000,7000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from t154_p4),(select (m->>'claimToken')::uuid from t154_p4),'unknown','provider_http_error');
      create temp table t154_p5 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',%1$L,%2$L,repeat('3',64)) r;
      create temp table t154_p6 on commit drop as select public.t154_payout_finalize_retrieve((select r->>'operationId' from t154_p5),(select (r->>'claimToken')::uuid from t154_p5),true,null,'ptx-r1',%4$L,10000,10000,7000,7000,1::smallint,'POST_AUTH') s;$q$,asg,tok,fpa,tk),
    format($q$select (select s->>'state' from t154_p3)='approving' and (select m->>'kind' from t154_p4)='claimed'
      and (select s->>'state' from t154_p6)='blocked'
      and (select block_code from public.finance_payout_assignments where id=%L)='marketplace_item_approve_unresolved'
      and (select count(*) from public.finance_marketplace_operations where assignment_id=%L and operation='item_approve' and state='not_applied')=2$q$,asg,asg),
    'S5 unresolved approve: one bounded retry, then blocked');
  -- approve declined by iyzico -> failed + issue (probe)
  perform pg_temp.probe(format($q$
      create temp table t154_p7 on commit drop as select public.t154_payout_claim_mutation(%1$L,%2$L,'item_approve',%3$L,1,%4$L,7000,7000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from t154_p7),(select (m->>'claimToken')::uuid from t154_p7),'declined','5223');$q$,asg,tok,fpa,tk),
    format($q$select (select state||':'||block_code from public.finance_payout_assignments where id=%L)='failed:marketplace_item_approve_declined'
      and exists(select 1 from public.finance_reconciliation_issues where code='marketplace_item_approve_declined' and status='open')$q$,asg),
    'S5 declined approve fails with an issue');
  -- retrieve mismatch after verification -> blocked (probe)
  perform pg_temp.probe(format($q$
      create temp table t154_p8 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',%1$L,%2$L,repeat('3',64)) r;
      select public.t154_payout_finalize_retrieve((select r->>'operationId' from t154_p8),(select (r->>'claimToken')::uuid from t154_p8),true,null,'ptx-r1',%3$L,10000,10000,7000,7000,1::smallint,'POST_AUTH');$q$,
      asg,tok,pg_temp.h('synthetic-tech2-key-a5')),
    format($q$select (select state||':'||block_code from public.finance_payout_assignments where id=%L)='blocked:marketplace_payout_mismatch'$q$,asg),
    'S5 wrong key on the item blocks');

  -- happy path: approve accepted (unsigned) -> signed retrieve status 2 -> approved
  m:=public.t154_payout_claim_mutation(asg,tok,'item_approve',fpa,1,tk,7000,7000);
  perform pg_temp.assert_true(m->>'kind'='claimed' and (select state from public.finance_payout_assignments where id=asg)='approving','S5 approve claimed');
  perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'accepted','unsigned_item_approve');
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=asg)='approving','S5 unsigned approve does not approve');
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('3',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    tk,10000,10000,7000,7000,2::smallint,'POST_AUTH'))->>'state'='approved','S5 approved by signed evidence');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payout_assignments where id=asg and state='approved'
    and approved_at is not null and lease_token is null),'S5 assignment approved');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payment_items where intent_id='15450000-0000-4000-8000-000000000201'
    and provider_transaction_status=2 and approved_at is not null),'S5 item approved');
  perform pg_temp.assert_true((select state from public.finance_marketplace_operations where operation_id=m->>'operationId')='succeeded','S5 approve op succeeded');
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='blocked',block_code='x_test' where id=%L$q$,asg),'final');
end $$;

-- ---- S6: item_update unknown -> not applied -> bounded retries -> exhausted; declined update -> failed -------------------
do $$
declare l jsonb; asg uuid; tok uuid; tk text:=pg_temp.h('synthetic-tech2-key-a5');
begin
  -- R2 is the only live non-approved row; give it a fresh lease once its hold is ignored for this probe only
  select v into l from t154_lease where k='r2'; asg:=(l->>'assignmentId')::uuid;
  perform pg_temp.probe(format($q$set local session_replication_role=replica;
      update public.finance_payout_assignments set state='planned',verified_evidence_operation_id=null,verified_at=null,
        lease_token='00000000-0000-4000-8000-0000000000aa',lease_expires_at=clock_timestamp()+interval '5 minutes' where id=%1$L;
      set local session_replication_role=origin;
      create temp table q1 on commit drop as select public.t154_payout_claim_mutation(%1$L,'00000000-0000-4000-8000-0000000000aa','item_update',repeat('4',64),1,%2$L,4000,4000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from q1),(select (m->>'claimToken')::uuid from q1),'unknown','provider_http_error');
      create temp table q2 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000203',%1$L,'00000000-0000-4000-8000-0000000000aa',repeat('5',64)) r;
      create temp table q3 on commit drop as select public.t154_payout_finalize_retrieve((select r->>'operationId' from q2),(select (r->>'claimToken')::uuid from q2),true,null,'ptx-r2a',%3$L,4000,4000,0,0,1::smallint,'AUTH') s;
      create temp table q4 on commit drop as select public.t154_payout_claim_mutation(%1$L,'00000000-0000-4000-8000-0000000000aa','item_update',repeat('4',64),1,%2$L,4000,4000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from q4),(select (m->>'claimToken')::uuid from q4),'unknown','provider_http_error');
      create temp table q5 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000203',%1$L,'00000000-0000-4000-8000-0000000000aa',repeat('5',64)) r;
      select public.t154_payout_finalize_retrieve((select r->>'operationId' from q5),(select (r->>'claimToken')::uuid from q5),true,null,'ptx-r2a',%3$L,4000,4000,0,0,1::smallint,'AUTH');
      create temp table q6 on commit drop as select public.t154_payout_claim_mutation(%1$L,'00000000-0000-4000-8000-0000000000aa','item_update',repeat('4',64),1,%2$L,4000,4000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from q6),(select (m->>'claimToken')::uuid from q6),'unknown','provider_http_error');
      create temp table q7 on commit drop as select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000203',%1$L,'00000000-0000-4000-8000-0000000000aa',repeat('5',64)) r;
      create temp table q8 on commit drop as select public.t154_payout_finalize_retrieve((select r->>'operationId' from q7),(select (r->>'claimToken')::uuid from q7),true,null,'ptx-r2a',%3$L,4000,4000,0,0,1::smallint,'AUTH') s;$q$,
      asg,tk,pg_temp.h('synthetic-platform-key-a5')),
    format($q$select (select s->>'state' from q3)='updating' and (select m->>'kind' from q4)='claimed' and (select s->>'state' from q8)='blocked'
      and (select block_code from public.finance_payout_assignments where id=%L)='marketplace_item_update_exhausted'
      and (select count(*) from public.finance_marketplace_operations where assignment_id=%L and operation='item_update' and state='not_applied')=3$q$,asg,asg),
    'S6 update retried with the same fingerprint at most 3 times, then blocked');
  perform pg_temp.probe(format($q$set local session_replication_role=replica;
      update public.finance_payout_assignments set state='planned',verified_evidence_operation_id=null,verified_at=null,
        lease_token='00000000-0000-4000-8000-0000000000ab',lease_expires_at=clock_timestamp()+interval '5 minutes' where id=%1$L;
      set local session_replication_role=origin;
      create temp table q9 on commit drop as select public.t154_payout_claim_mutation(%1$L,'00000000-0000-4000-8000-0000000000ab','item_update',repeat('4',64),1,%2$L,4000,4000) m;
      select public.t154_payout_finalize_mutation((select m->>'operationId' from q9),(select (m->>'claimToken')::uuid from q9),'declined','5225');$q$,asg,tk),
    format($q$select (select state||':'||block_code from public.finance_payout_assignments where id=%L)='failed:marketplace_item_update_declined'$q$,asg),
    'S6 declined update fails');
  -- an expired in-flight call becomes unknown when the row is leased again (probe)
  perform pg_temp.probe(format($q$set local session_replication_role=replica;
      update public.finance_payout_assignments set state='planned',verified_evidence_operation_id=null,verified_at=null,
        lease_token='00000000-0000-4000-8000-0000000000ac',lease_expires_at=clock_timestamp()+interval '5 minutes' where id=%1$L;
      set local session_replication_role=origin;
      create temp table q10 on commit drop as select public.t154_payout_claim_mutation(%1$L,'00000000-0000-4000-8000-0000000000ac','item_update',repeat('4',64),1,%2$L,4000,4000) m;
      set local session_replication_role=replica;
      update public.finance_marketplace_operations set lease_expires_at=clock_timestamp()-interval '1 minute' where operation_id=(select m->>'operationId' from q10);
      update public.finance_payout_assignments set lease_expires_at=clock_timestamp()-interval '1 minute',next_attempt_at=clock_timestamp()-interval '1 minute' where id=%1$L;
      set local session_replication_role=origin;
      create temp table q11 on commit drop as select public.t154_payout_claim_next(60) l;$q$,asg,tk),
    format($q$select (select l->>'assignmentId' from q11)=%L and (select l->>'unresolvedOperations' from q11)='1'
      and (select state from public.finance_marketplace_operations where operation_id=(select m->>'operationId' from q10))='unknown'$q$,asg),
    'S6 interrupted call becomes unknown on re-lease');
end $$;

-- ---- S7: ledger and lock guards, privileges ------------------------------------------------------------------------------
do $$ begin
  perform pg_temp.expect_error($q$delete from public.finance_marketplace_operations$q$,'never deleted');
  perform pg_temp.expect_error($q$update public.finance_marketplace_operations set fingerprint=repeat('0',64)$q$,'immutable');
  perform pg_temp.expect_error($q$update public.finance_marketplace_operations set state='unknown' where state='succeeded'$q$,'final');
  perform pg_temp.assert_true(not exists(select 1 from public.finance_marketplace_operations where target_key_sha256 !~ '^[0-9a-f]{64}$'),'S7 digests only');
  perform pg_temp.assert_true(public.t154_finance_work_in_progress()='payout_in_progress','S7 verified R2 keeps the lock: '||coalesce(public.t154_finance_work_in_progress(),'null'));
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='standard' where id=1$q$,'payout_in_progress');
  perform pg_temp.assert_true(not has_table_privilege('anon','public.finance_marketplace_operations','SELECT')
    and not has_table_privilege('authenticated','public.finance_merchant_model_history','SELECT')
    and not has_table_privilege('service_role','public.finance_marketplace_operations','INSERT')
    and not has_table_privilege('service_role','public.finance_marketplace_operations','UPDATE')
    and has_function_privilege('service_role','public.t154_payout_claim_next(integer)','EXECUTE')
    and not has_function_privilege('anon','public.t154_payout_claim_mutation(uuid,uuid,text,text,integer,text,bigint,bigint)','EXECUTE')
    -- signature-agnostic: A6 (20261216100000) replaces this function with a longer signature; no overload may be
    -- executable by clients before or after A6
    and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname='t154_payout_finalize_retrieve' and has_function_privilege('authenticated',p.oid,'EXECUTE'))
    and exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname='t154_payout_finalize_retrieve' and has_function_privilege('service_role',p.oid,'EXECUTE'))
    and not has_function_privilege('service_role','public.t154_payout_approve_gate(uuid,text,bigint,bigint,integer)','EXECUTE')
    and not has_function_privilege('service_role','public.t154_payout_block(uuid,text)','EXECUTE'),'S7 privileges');
end $$;

select 'T154_A5_INTEGRATION|PASS';
rollback;
