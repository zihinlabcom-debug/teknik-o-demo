-- T154 A6 — integration test on a disposable, network-less Hosted TEST replica ONLY
-- (tests/t151-db-alignment/build-replica.sh, container name hizmetpey-t151-*). Never run against a hosted project.
-- Run as supabase_admin after A1, A3, A5 and A6:  psql -v t154_disposable=network-none-replica -f <this file>
-- One transaction, rolled back; probes roll back their own effects. Synthetic data only (A5 fixtures reused).
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
     or current_database()<>'postgres'
     or not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719')
     or to_regclass('public.finance_marketplace_ledger_entries') is null
  then raise exception 'Refusing T154 A6 tests outside a local network-less Hosted TEST replica with A6'; end if;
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

-- ---- A6-0: standard mode — worker, scheduler and health are inert ---------------------------------------------------
set local session_replication_role=replica;
update public.finance_runtime_config set provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true,
  gate_mode='test_only' where id=1;
insert into auth.users(id) values
 ('15450000-0000-4000-8000-000000000001'),('15450000-0000-4000-8000-000000000002'),('15450000-0000-4000-8000-000000000003'),
 ('15450000-0000-4000-8000-000000000004');
insert into public.users(id,name,role,is_active,is_test) values
 ('15450000-0000-4000-8000-000000000001','T154 A6 synthetic customer','customer',true,true),
 ('15450000-0000-4000-8000-000000000002','T154 A6 synthetic technician 1','technician',true,true),
 ('15450000-0000-4000-8000-000000000003','T154 A6 synthetic technician 2','technician',true,true),
 ('15450000-0000-4000-8000-000000000004','T154 A6 synthetic admin','admin',true,true);
insert into public.service_requests(id,customer_id) values
 ('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000001'),
 ('15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000001');
set local session_replication_role=origin;
do $$ begin
  perform pg_temp.assert_true(public.t154_payout_tick_begin()->>'reason'='marketplace_disabled','A6-0 worker refuses while off');
  perform pg_temp.assert_true(public.t154_enqueue_payout_tick() is null,'A6-0 scheduler does nothing while off');
  perform pg_temp.assert_true(not exists(select 1 from public.finance_payout_tick_runs),'A6-0 nothing recorded while off');
  perform pg_temp.assert_true((public.t154_payout_health()->>'runtimeReady')::boolean=false
    and (public.t154_payout_health()->>'cronInstalled')::boolean=false,'A6-0 health: off, no cron');
  perform pg_temp.assert_true(public.t154_payout_candidates(10)='[]'::jsonb,'A6-0 no candidates');
  perform pg_temp.expect_error($q$select public.t154_admin_payout_overview('15450000-0000-4000-8000-000000000002',10)$q$,'forbidden');
  perform pg_temp.assert_true(public.t154_admin_payout_overview('15450000-0000-4000-8000-000000000004',10)->'assignments'='[]'::jsonb,
    'A6-0 admin overview works and is empty');
  perform pg_temp.expect_error($q$select public.t154_install_payout_cron()$q$,'Vault prerequisites missing|vault|cron');
end $$;
update public.finance_runtime_config set merchant_model='marketplace' where id=1;

-- ---- marketplace-period fixtures ------------------------------------------------------------------------------------
-- R1: main service 100.00 TRY, job completed 25 h ago (hold passed), tech1.
-- R2: additional cost 40.00 TRY on a job completed 26 h ago (A6: hold passed too), tech2.
set local session_replication_role=replica;
insert into public.service_jobs(id,service_request_id,technician_id,status,completed_at,created_at) values
 ('15450000-0000-4000-8000-000000000301','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000002',
  'completed',clock_timestamp()-interval '25 hours',clock_timestamp()-interval '30 hours'),
 ('15450000-0000-4000-8000-000000000302','15450000-0000-4000-8000-000000000102','15450000-0000-4000-8000-000000000003',
  'completed',clock_timestamp()-interval '26 hours',clock_timestamp()-interval '30 hours');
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


-- ---- A6-1: B2 stale registration read, B1 bounded backoff and the stuck issue -----------------------------------------
create temp table t6(k text primary key,v text) on commit drop;
do $$
declare r jsonb; c jsonb; i integer; iss uuid; res jsonb;
begin
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform pg_temp.expect_error($q$select public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64))$q$,
    'registration in flight');
  -- the worker died: the claim expires (B2) — next scan closes it as unknown, never as success or failure
  set local session_replication_role=replica;
  update public.finance_marketplace_operations set lease_expires_at=clock_timestamp()-interval '1 second' where operation_id=r->>'operationId';
  set local session_replication_role=origin;
  c:=public.t154_payout_candidates(10);
  perform pg_temp.assert_true((select state||':'||error_code from public.finance_marketplace_operations where operation_id=r->>'operationId')
    ='unknown:interrupted_before_confirmation','A6-1 B2 stale registration read expired to unknown');
  perform pg_temp.assert_true(jsonb_array_length(c)=1 and c->0->>'intentId'='15450000-0000-4000-8000-000000000203',
    'A6-1 B1 R1 waits for its backoff; R2 is not blocked behind it');
  perform pg_temp.assert_true(public.t154_finance_work_in_progress() is distinct from 'marketplace_operation_unresolved','A6-1 unknown read does not lock');
  -- after the first delay R1 is listed again, behind fresh candidates (fewest attempts first)
  set local session_replication_role=replica;
  update public.finance_marketplace_operations set created_at=created_at-interval '2 minutes' where intent_id='15450000-0000-4000-8000-000000000201';
  set local session_replication_role=origin;
  c:=public.t154_payout_candidates(10);
  perform pg_temp.assert_true(jsonb_array_length(c)=2 and c->0->>'intentId'='15450000-0000-4000-8000-000000000203'
    and c->1->>'intentId'='15450000-0000-4000-8000-000000000201','A6-1 B1 ordering: fewest attempts first');
  -- four more unsigned reads (5 in total) -> stuck issue, R1 leaves the list
  for i in 1..4 loop
    r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
    perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,false,'invalid_response_signature',
      null,null,null,null,null,null,null,null);
  end loop;
  set local session_replication_role=replica;
  update public.finance_marketplace_operations set created_at=created_at-interval '3 hours' where intent_id='15450000-0000-4000-8000-000000000201';
  set local session_replication_role=origin;
  c:=public.t154_payout_candidates(10);
  perform pg_temp.assert_true(jsonb_array_length(c)=1 and c->0->>'intentId'='15450000-0000-4000-8000-000000000203','A6-1 B1 stuck intent excluded');
  select id into iss from public.finance_reconciliation_issues where intent_id='15450000-0000-4000-8000-000000000201'
    and code='marketplace_registration_stuck' and status='open';
  perform pg_temp.assert_true(iss is not null,'A6-1 B1 stuck issue opened');
  perform public.t154_payout_candidates(10);
  perform pg_temp.assert_true((select count(*) from public.finance_reconciliation_issues where code='marketplace_registration_stuck')=1,
    'A6-1 B1 issue opened once');
  -- admin resolution (audited) restarts the count
  perform pg_temp.expect_error(format($q$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','resolve_issue',null,%L,'too short','t154-a6-k-0001')$q$,iss),
    'reason and target required');
  perform pg_temp.expect_error(format($q$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000002','resolve_issue',null,%L,'Technician cannot resolve payout issues here','t154-a6-k-0002')$q$,iss),
    'forbidden');
  res:=public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','resolve_issue',null,iss,
    'Sandbox kaydı iyzico panelinden kontrol edildi, yeniden denenecek.','t154-a6-k-0003');
  perform pg_temp.assert_true(res->>'status'='resolved' and (res->>'replayed')::boolean=false,'A6-1 admin resolved the issue');
  perform pg_temp.assert_true((public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','resolve_issue',null,iss,
    'Sandbox kaydı iyzico panelinden kontrol edildi, yeniden denenecek.','t154-a6-k-0003')->>'replayed')::boolean,'A6-1 idempotent replay');
  perform pg_temp.expect_error(format($q$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','resolve_issue',null,%L,'A different reason text for the same idempotency key','t154-a6-k-0003')$q$,iss),
    'idempotency conflict');
  perform pg_temp.assert_true((select count(*) from public.finance_payout_admin_actions)=1
    and exists(select 1 from public.operational_events where event_type='admin.payout_action_recorded'
      and entity_id=(select id from public.finance_payout_admin_actions limit 1)),'A6-1 one audit row and one event');
  perform pg_temp.expect_error($q$update public.finance_payout_admin_actions set reason='changed reason changed reason'$q$,'immutable|not allowed|append');
  perform pg_temp.expect_error($q$delete from public.finance_payout_admin_actions$q$,'immutable|not allowed|append');
  -- standard (non-marketplace) issues are never closable through this action
  perform pg_temp.probe($q$insert into public.finance_reconciliation_issues(id,service_request_id,intent_id,code)
      values('15450000-0000-4000-8000-000000000901','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000201','t145_capture_unknown');
      select pg_temp.expect_error($i$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','resolve_issue',null,
        '15450000-0000-4000-8000-000000000901','Standart iyzico kaydı bu ekrandan kapatılamamalı.','t154-a6-k-0004')$i$,'not resolvable');$q$,
    $q$select (select status from public.finance_reconciliation_issues where id='15450000-0000-4000-8000-000000000901')='open'$q$,
    'A6-1 standard issues are not closable here');
  c:=public.t154_payout_candidates(10);
  perform pg_temp.assert_true(jsonb_array_length(c)=2,'A6-1 B1 resolved issue restarts the count');

  -- register both (signed evidence)
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000201',null,null,repeat('c',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    pg_temp.h('synthetic-platform-key-a5'),10000,10000,0,0,1::smallint,'POST_AUTH');
  insert into t6 values('item1',public.t154_payout_register_item('15450000-0000-4000-8000-000000000201',r->>'operationId')::text);
  r:=public.t154_payout_claim_retrieve('15450000-0000-4000-8000-000000000203',null,null,repeat('d',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000,4000,4000,1::smallint,'AUTH');
  insert into t6 values('item2',public.t154_payout_register_item('15450000-0000-4000-8000-000000000203',r->>'operationId')::text);
  insert into t6 values('asg1',public.t154_payout_plan_assignment((select v::uuid from t6 where k='item1'))::text);
  insert into t6 values('asg2',public.t154_payout_plan_assignment((select v::uuid from t6 where k='item2'))::text);
  perform pg_temp.assert_true(public.t154_payout_candidates(10)='[]'::jsonb,'A6-1 registered intents leave the list');
end $$;

-- ---- A6-2: admin interventions: retry now, release for replan; nothing else -------------------------------------------
do $$
declare asg1 uuid:=(select v::uuid from t6 where k='asg1'); item1 uuid:=(select v::uuid from t6 where k='item1'); res jsonb;
begin
  -- a blocked assignment cannot be replanned without an audited release
  perform pg_temp.probe(format($q$select public.t154_payout_block(%L,'marketplace_payout_mismatch');
      create temp table t6p on commit drop as select public.t154_payout_plan_assignment('%s') as id;$q$,asg1,item1),
    format($q$select (select id from t6p)=%L and not exists(select 1 from public.finance_payout_assignments where item_id=%L and assignment_revision=2)$q$,asg1,item1),
    'A6-2 blocked row stays the live one: no new revision without an audited release');
  -- release_for_replan: blocked -> superseded; plan creates revision 2 from server rows (same 70/30, same target)
  perform pg_temp.probe(format($q$select public.t154_payout_block(%L,'marketplace_payout_mismatch');
      select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','release_for_replan',%L,null,
        'Hedef uyuşmazlığı incelendi, yeni revizyonla yeniden planlanacak.','t154-a6-k-0101');
      select public.t154_payout_plan_assignment(%L);$q$,asg1,asg1,item1),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='superseded'
      and exists(select 1 from public.finance_payout_assignments where item_id=%L and assignment_revision=2 and state='planned'
        and technician_minor=7000 and platform_minor=3000)$q$,asg1,item1),'A6-2 release then replan');
  -- release is refused for a live assignment
  perform pg_temp.expect_error(format($q$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','release_for_replan',%L,null,
    'Canlı hak ediş serbest bırakılamaz, bu deneme reddedilmeli.','t154-a6-k-0102')$q$,asg1),'not releasable');
  -- retry_now: due immediately, audited; never changes amounts, target or hold
  set local session_replication_role=replica;
  update public.finance_payout_assignments set next_attempt_at=clock_timestamp()+interval '1 hour' where id=asg1;
  set local session_replication_role=origin;
  res:=public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','retry_now',asg1,null,
    'iyzico Sandbox kesintisi bitti, hak ediş hemen yeniden denensin.','t154-a6-k-0103');
  perform pg_temp.assert_true((select next_attempt_at<=clock_timestamp() and technician_minor=7000 and approve_not_before=service_completed_at+interval '24 hours'
    from public.finance_payout_assignments where id=asg1),'A6-2 retry_now due now; amounts and hold unchanged');
  perform pg_temp.expect_error(format($q$select public.t154_admin_payout_action('15450000-0000-4000-8000-000000000004','approve',%L,null,
    'Yönetici doğrudan onay veremez, bu eylem tanımsız olmalı.','t154-a6-k-0104')$q$,asg1),'reason and target required');
end $$;

-- ---- A6-3: lease carries attemptCount (B9) ----------------------------------------------------------------------------
create temp table t6l(k text primary key,v jsonb) on commit drop;
do $$
declare l jsonb; l2 jsonb;
begin
  l:=public.t154_payout_claim_next(120);
  perform pg_temp.assert_true(l ? 'attemptCount' and (l->>'attemptCount')::integer=0,'A6-3 attemptCount in lease');
  perform public.t154_payout_release((l->>'assignmentId')::uuid,(l->>'leaseToken')::uuid,0,'item_retrieve_unverified');
  l:=public.t154_payout_claim_next(120);
  l2:=public.t154_payout_claim_next(120);
  perform pg_temp.assert_true(greatest((l->>'attemptCount')::integer,(l2->>'attemptCount')::integer)=1,'A6-3 release counted');
  insert into t6l values('r1',case when l->>'purpose'='service' then l else l2 end),('r2',case when l->>'purpose'='service' then l2 else l end);
end $$;

-- ---- A6-4: R1 service approved with signed fee evidence -> balanced ledger (B6/B7) ------------------------------------
do $$
declare l jsonb; r jsonb; m jsonb; asg uuid; tok uuid; tk text:=pg_temp.h('synthetic-tech1-key-a5'); res jsonb;
begin
  select v into l from t6l where k='r1'; asg:=(l->>'assignmentId')::uuid; tok:=(l->>'leaseToken')::uuid;
  m:=public.t154_payout_claim_mutation(asg,tok,'item_update',repeat('1',64),1,tk,7000,7000);
  perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'accepted','unsigned_item_update');
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('3',64));
  perform pg_temp.assert_true((public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    tk,10000,10000,7000,7000,1::smallint,'POST_AUTH'))->>'state'='verified','A6-4 verified');
  m:=public.t154_payout_claim_mutation(asg,tok,'item_approve',repeat('2',64),1,tk,7000,7000);
  perform pg_temp.assert_true(m->>'kind'='claimed','A6-4 approve claimed after the 24 h hold');
  perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'accepted','unsigned_item_approve');
  -- a fee above the paid amount is an anomaly: no fee line, issue (probe)
  perform pg_temp.probe(format($q$create temp table t6x on commit drop as select public.t154_payout_claim_retrieve(%L,%L,%L,repeat('4',64)) as r;
      create temp table t6y on commit drop as select public.t154_payout_finalize_retrieve((select r->>'operationId' from t6x),
        (select (r->>'claimToken')::uuid from t6x),true,null,'ptx-r1',%L,10000,10000,7000,7000,2::smallint,'POST_AUTH',null,9000,2000) as f;$q$,
      l->>'intentId',asg,tok,tk),
    format($q$select (select f->>'code' from t6y)='fee_anomaly'
      and not exists(select 1 from public.finance_marketplace_ledger_entries where assignment_id=%L and account='iyzico_fee_expense')
      and exists(select 1 from public.finance_reconciliation_issues where code='marketplace_fee_anomaly' and status='open')$q$,asg),'A6-4 fee anomaly');
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('4',64));
  perform pg_temp.expect_error(format($q$select public.t154_payout_finalize_retrieve(%L,%L,true,null,'ptx-r1',%L,10000,10000,7000,7000,2::smallint,'POST_AUTH',-1)$q$,
    r->>'operationId',r->>'claimToken',tk),'merchant payout invalid');
  -- fee = iyziCommissionRateAmount 275 + iyziCommissionFee 25 = 300; merchant blockage 100 is held back, never a fee;
  -- merchantPayoutAmount 2600 nets both and is informational only
  res:=public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',
    tk,10000,10000,7000,7000,2::smallint,'POST_AUTH',2600,275,25,100,0);
  perform pg_temp.assert_true(res->>'state'='approved' and res->>'code'='fee_posted','A6-4 approved, fee posted');
  perform pg_temp.assert_true((select string_agg(line||':'||account||':'||direction||':'||amount_minor,',' order by line)
    from public.finance_marketplace_ledger_entries where assignment_id=asg)=
    '1:marketplace_provider_receivable:debit:10000,2:technician_payable:credit:7000,3:platform_commission_revenue:credit:3000,4:iyzico_fee_expense:debit:300,5:marketplace_provider_receivable:credit:300',
    'A6-4 ledger 70/30 plus fee 300 borne by HizmetPey');
  perform pg_temp.assert_true((select observed_blockage_merchant_minor=100 and observed_merchant_payout_minor=2600
    from public.finance_marketplace_operations where operation_id=r->>'operationId'),'A6-4 blockage recorded on the evidence only');
  perform pg_temp.assert_true(public.t154_payout_post_ledger(asg,r->>'operationId')='already_posted','A6-4 ledger idempotent');
  perform pg_temp.assert_true((select count(*) from public.finance_marketplace_ledger_entries where assignment_id=asg)=5,'A6-4 no duplicate lines');
  perform pg_temp.expect_error($q$update public.finance_marketplace_ledger_entries set amount_minor=1$q$,'append');
  perform pg_temp.expect_error($q$delete from public.finance_marketplace_ledger_entries$q$,'append');
  perform pg_temp.expect_error(format($q$insert into public.finance_marketplace_ledger_entries(assignment_id,intent_id,entry_group,account,direction,line,amount_minor,currency,evidence_operation_id)
    values(%L,'15450000-0000-4000-8000-000000000201','approval','technician_payable','credit',5,1,'TRY','t154-unbalanced-1'); set constraints all immediate$q$,asg),
    'duplicate key|not balanced');
end $$;

-- ---- A6-5: R2 additional — approve answered with 5223 (unknown, B4); signed retrieve proves approval; fee unobserved --
do $$
declare l jsonb; r jsonb; m jsonb; asg uuid; tok uuid; tk text:=pg_temp.h('synthetic-tech2-key-a5'); res jsonb;
begin
  select v into l from t6l where k='r2'; asg:=(l->>'assignmentId')::uuid; tok:=(l->>'leaseToken')::uuid;
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('5',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    tk,4000,4000,4000,4000,1::smallint,'AUTH');
  m:=public.t154_payout_claim_mutation(asg,tok,'item_approve',repeat('6',64),1,tk,4000,4000);
  perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'unknown','iyzico_5223');
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=asg)='approving','A6-5 5223 does not fail the assignment');
  perform pg_temp.assert_true(public.t154_finance_work_in_progress()='marketplace_operation_unresolved','A6-5 unknown approve locks the model');
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,asg,tok,repeat('5',64));
  -- only the commission amount, no fixed fee and a merchant payout figure: the fee is still not proven -> unobserved
  res:=public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    tk,4000,4000,4000,4000,2::smallint,'AUTH',0,120,null,null,null);
  perform pg_temp.assert_true(res->>'state'='approved' and res->>'code'='fee_unobserved','A6-5 approved by signed evidence; fee not guessed');
  perform pg_temp.assert_true((select state from public.finance_marketplace_operations where operation_id=m->>'operationId')='succeeded','A6-5 5223 resolved by evidence');
  perform pg_temp.assert_true((select string_agg(account||':'||direction||':'||amount_minor,',' order by line)
    from public.finance_marketplace_ledger_entries where assignment_id=asg)='marketplace_provider_receivable:debit:4000,technician_payable:credit:4000',
    'A6-5 additional cost 100 % technician, no platform or fee line');
  perform pg_temp.assert_true(exists(select 1 from public.finance_reconciliation_issues where code='marketplace_fee_unobserved' and status='open'),
    'A6-5 unobserved fee opens an issue');
  perform pg_temp.assert_true(public.t154_finance_work_in_progress() is null,'A6-5 lock released after evidence');
end $$;

-- ---- A6-6: worker run log (B10), overlap guard, summary validation, abandoned runs ---------------------------------------
do $$
declare b jsonb; run bigint;
begin
  b:=public.t154_payout_tick_begin(); run:=(b->>'runId')::bigint;
  perform pg_temp.assert_true(run is not null,'A6-6 run started');
  perform pg_temp.assert_true(public.t154_payout_tick_begin()->>'reason'='tick_overlap','A6-6 overlapping worker refused');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payout_tick_runs where state='skipped' and code='tick_overlap'),'A6-6 overlap recorded');
  perform pg_temp.expect_error(format($q$select public.t154_payout_tick_finish(%s,'succeeded',null,'{"intent":"15450000"}')$q$,run),'summary invalid');
  perform pg_temp.expect_error(format($q$select public.t154_payout_tick_finish(%s,'succeeded',null,'{"x1":1}')$q$,run),'summary invalid');
  perform public.t154_payout_tick_finish(run,'succeeded',null,'{"approved":2,"leases":2}');
  perform pg_temp.assert_true((select state from public.finance_payout_tick_runs where id=run)='succeeded','A6-6 run finished');
  perform pg_temp.expect_error(format($q$update public.finance_payout_tick_runs set state='failed' where id=%s$q$,run),'final');
  perform pg_temp.expect_error($q$delete from public.finance_payout_tick_runs$q$,'never deleted');
  -- a run that never finished is closed as abandoned by the next begin
  b:=public.t154_payout_tick_begin(); run:=(b->>'runId')::bigint;
  set local session_replication_role=replica;
  update public.finance_payout_tick_runs set started_at=clock_timestamp()-interval '11 minutes' where id=run;
  set local session_replication_role=origin;
  perform pg_temp.assert_true(public.t154_payout_tick_begin()->>'runId' is not null,'A6-6 new run after abandoned one');
  perform pg_temp.assert_true((select state||':'||code from public.finance_payout_tick_runs where id=run)='failed:tick_abandoned','A6-6 abandoned closed');
  -- the scheduler fails closed without Vault entries (no request is sent)
  perform pg_temp.assert_true(public.t154_enqueue_payout_tick() is null,'A6-6 enqueue without Vault returns null');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payout_tick_runs where kind='scheduler' and state='failed' and code='vault_missing'),
    'A6-6 vault_missing recorded');
end $$;

-- ---- A6-7: admin read model is sanitized; privileges ----------------------------------------------------------------------
do $$
declare o jsonb;
begin
  o:=public.t154_admin_payout_overview('15450000-0000-4000-8000-000000000004',50);
  perform pg_temp.assert_true(jsonb_array_length(o->'assignments')=2 and (o->'ledger'->>'technicianPayableMinor')::bigint=11000
    and (o->'ledger'->>'platformCommissionMinor')::bigint=3000 and (o->'ledger'->>'iyzicoFeeMinor')::bigint=300,'A6-7 overview totals');
  perform pg_temp.assert_true(o::text !~ 'synthetic-(tech|platform)' and o::text !~ 'claimToken|leaseToken|lease_token|claim_token',
    'A6-7 no raw keys or tokens');
  perform pg_temp.assert_true(not has_function_privilege('anon','public.t154_admin_payout_overview(uuid,integer)','EXECUTE')
    and not has_function_privilege('authenticated','public.t154_admin_payout_action(uuid,text,uuid,uuid,text,text)','EXECUTE')
    and not has_function_privilege('service_role','public.t154_install_payout_cron()','EXECUTE')
    and not has_function_privilege('service_role','public.t154_payout_post_ledger(uuid,text)','EXECUTE')
    and has_function_privilege('service_role','public.t154_payout_tick_begin()','EXECUTE')
    and not has_table_privilege('service_role','public.finance_marketplace_ledger_entries','INSERT')
    and not has_table_privilege('authenticated','public.finance_payout_tick_runs','SELECT'),'A6-7 privileges');
  -- standard ledger untouched by marketplace approvals
  perform pg_temp.assert_true(not exists(select 1 from public.finance_ledger_entries l join public.finance_transactions t on t.id=l.transaction_id
    where t.intent_id in ('15450000-0000-4000-8000-000000000201','15450000-0000-4000-8000-000000000203')),'A6-7 standard ledger untouched');
end $$;

rollback;
select 'T154 A6 integration: all assertions passed' as result;
