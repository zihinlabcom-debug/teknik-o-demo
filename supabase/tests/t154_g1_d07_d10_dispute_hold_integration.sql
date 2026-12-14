-- T154 G1 / D07 + D10 — payout hold on open complaint / warranty claim / chargeback; chargeback minimum record.
-- Built on the T154 A5 payout fixture (lines 1..343 of t154_a5_marketplace_payout_integration.sql, verbatim): at that point
-- every A5 approve gate passes, so each probe below isolates exactly one new hold. Disposable replica ONLY; rolled back.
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
create function pg_temp.raises(q text)returns text language plpgsql as $f$begin execute q; return null; exception when others then return sqlerrm; end$f$;
do $$
declare l jsonb; r jsonb; m jsonb; asg uuid; tok uuid; fp text:=repeat('1',64); fpa text:=repeat('2',64); cb uuid;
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

  -- ===================== T154 G1 additions =====================
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_complaints(service_request_id,related_job_id,applicant_user_id,applicant_role,description,idempotency_key)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301','15450000-0000-4000-8000-000000000001','customer',
        'G1 synthetic post-payment complaint text','g1-d07-complaint-1');
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='complaint_review_hold'
      and (select status from public.finance_payment_intents where id='15450000-0000-4000-8000-000000000201')='captured'
      and (select count(*) from public.finance_iyzico_operations where intent_id='15450000-0000-4000-8000-000000000201' and operation='refund')=0$q$,asg,tk),
    'D07-1 open complaint holds the payout and creates no refund');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_complaints(service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301','15450000-0000-4000-8000-000000000001','customer',
        'G1 synthetic resolved complaint text','resolved','g1-d07-complaint-2');
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1) is null$q$,asg,tk),'D07-2 a resolved complaint releases the hold');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_warranty_claims(service_request_id,customer_id,original_job_id,warranty_class,warranty_days,service_completed_at,description,status,idempotency_key)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001','15450000-0000-4000-8000-000000000301','electronic_30',30,
        clock_timestamp()-interval '2 days','G1 synthetic warranty defect text','correction_assigned','g1-d07-warranty-1');
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1)='complaint_review_hold'$q$,asg,tk),'D07-3 unresolved warranty correction holds the payout');
  perform pg_temp.probe($q$set local session_replication_role=replica;
      insert into public.service_warranty_claims(service_request_id,customer_id,original_job_id,warranty_class,warranty_days,service_completed_at,description,status,idempotency_key)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001','15450000-0000-4000-8000-000000000301','electronic_30',30,
        clock_timestamp()-interval '2 days','G1 synthetic rejected warranty text','rejected','g1-d07-warranty-2');
      set local session_replication_role=origin;$q$,
    format($q$select public.t154_payout_approve_gate(%L,%L,7000,7000,1) is null$q$,asg,tk),'D07-4 rejected warranty claim does not hold');

  -- D10 chargeback minimum: admin record, evidence, deadline reminder, outcome; payout hold and no second refund.
  set local session_replication_role=replica;
  insert into auth.users(id) values('15450000-0000-4000-8000-0000000000a1');
  insert into public.users(id,name,role,is_active,is_test) values('15450000-0000-4000-8000-0000000000a1','G1 synthetic admin','admin',true,true)
    on conflict(id) do update set role='admin',is_active=true;
  set local session_replication_role=origin;
  perform pg_temp.assert_true(pg_temp.raises(format($q$select public.t154_chargeback_open(%L,'15450000-0000-4000-8000-000000000201','cb-ref-1',10,clock_timestamp()+interval '5 days','x')$q$,
    '15450000-0000-4000-8000-000000000001')) ~ 'forbidden','D10-1 non-admin cannot open a chargeback');
  perform pg_temp.assert_true(pg_temp.raises($q$select public.t154_chargeback_open('15450000-0000-4000-8000-0000000000a1','15450000-0000-4000-8000-000000000201','cb-ref-1',1000000,clock_timestamp()+interval '5 days',null)$q$) ~ 'amount invalid','D10-2 amount above captured refused');
  cb:=public.t154_chargeback_open('15450000-0000-4000-8000-0000000000a1','15450000-0000-4000-8000-000000000201','cb-ref-1',10,clock_timestamp()+interval '1 day','G1 bank chargeback notice');
  perform pg_temp.assert_true(public.t154_chargeback_open('15450000-0000-4000-8000-0000000000a1','15450000-0000-4000-8000-000000000201','cb-ref-1',10,clock_timestamp()+interval '1 day',null)=cb,'D10-3 duplicate open is idempotent');
  perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,7000,7000,1)='chargeback_hold','D10-4 open chargeback holds the payout');
  perform pg_temp.assert_true(pg_temp.raises($q$insert into public.t100_finalizations(service_request_id,job_id,source,action,amount,intent_id)
      values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301','admin_refund','refund',10,'15450000-0000-4000-8000-000000000201')$q$)
      ~ 'chargeback open; refund blocked','D10-5 second (platform) refund blocked while open');
  perform pg_temp.assert_true(jsonb_array_length(public.t154_chargeback_due(interval '48 hours'))=1
      and jsonb_array_length(public.t154_chargeback_due(interval '48 hours'))=0,'D10-6 deadline reminder emitted once per window');
  perform pg_temp.assert_true(public.t154_chargeback_record_evidence('15450000-0000-4000-8000-0000000000a1',cb,'Service evidence: photos, completion report')='evidence_submitted','D10-7 evidence recorded');
  perform pg_temp.assert_true((public.t154_chargeback_close('15450000-0000-4000-8000-0000000000a1',cb,'lost','Bank ruled for the cardholder')->'financialEffect'->>'customerReturnedByBank')::numeric=10,'D10-8 lost outcome records the financial effect');
  perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,7000,7000,1)='chargeback_hold','D10-9 lost chargeback keeps the payout held');
  perform pg_temp.assert_true((public.t154_chargeback_close('15450000-0000-4000-8000-0000000000a1',cb,'lost','Bank ruled for the cardholder')->>'replay')='true','D10-10 close replay stable');
  perform pg_temp.assert_true(pg_temp.raises(format($q$select public.t154_chargeback_close(%L,%L,'won','Opposite outcome after close')$q$,'15450000-0000-4000-8000-0000000000a1',cb)) ~ 'closed','D10-11 opposite outcome after close refused');
  perform pg_temp.assert_true((select count(*) from public.operational_events where entity_id=cb and event_type like 'finance.chargeback_%')=3,'D10-12 every admin action audited');
  perform pg_temp.assert_true(not has_table_privilege('authenticated','public.finance_chargeback_cases','SELECT')
      and not has_function_privilege('authenticated','public.t154_chargeback_open(uuid,uuid,text,numeric,timestamptz,text)','EXECUTE')
      and not has_function_privilege('anon','public.t154_chargeback_close(uuid,uuid,text,text)','EXECUTE'),'D10-13 client roles have no access');
  perform pg_temp.assert_true((select relrowsecurity from pg_class where oid='public.finance_chargeback_cases'::regclass),'D10-14 RLS enabled');
end $$;
select 'T154_G1_D07_D10_INTEGRATION|PASS' as result;
rollback;
