-- T154 S1 — automatic payout recovery / replanning: integration test on a disposable, network-less Hosted TEST replica
-- ONLY (tests/t151-db-alignment/build-replica.sh, container name hizmetpey-t151-*). Never run against a hosted project.
-- Run as supabase_admin after A1, A3, A5, A6 and 20261218100000:  psql -v t154_disposable=network-none-replica -f <this>
-- One transaction, rolled back; probes roll back their own effects. Synthetic data only. No provider call anywhere.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
     or not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719')
     or to_regprocedure('public.t154_payout_recover(integer)') is null
  then raise exception 'Refusing T154 S1 recovery tests outside a local network-less Hosted TEST replica with the migration'; end if;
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

-- Moves every recovery-relevant clock of one item back (cooldown / backoff simulation; replica role skips guards).
create or replace function pg_temp.age_item(p_item uuid,p_by interval) returns void language plpgsql as $$
begin
  set local session_replication_role=replica;
  update public.finance_payout_assignments set updated_at=updated_at-p_by where item_id=p_item;
  update public.finance_payout_recovery_events set created_at=created_at-p_by where item_id=p_item;
  update public.finance_reconciliation_issues set resolved_at=resolved_at-p_by
    where intent_id=(select intent_id from public.finance_payment_items where id=p_item) and resolved_at is not null;
  set local session_replication_role=origin;
end $$;

-- Drives the live assignment of an item through the real A5/A6 functions: lease, item_update answered unknown
-- (a local refusal such as sandbox_endpoint_denied), signed retrieve proving it did not land; n times.
-- Returns the state reported by the last finalize_retrieve.
create or replace function pg_temp.fail_updates(p_item uuid,p_times integer,p_last_unproven boolean default false)
returns text language plpgsql as $$
declare a public.finance_payout_assignments%rowtype; l jsonb; m jsonb; r jsonb; st text; i integer;
  it public.finance_payment_items%rowtype; tk text;
begin
  select * into it from public.finance_payment_items where id=p_item;
  select * into a from public.finance_payout_assignments where item_id=p_item and state not in ('superseded','failed');
  set local session_replication_role=replica;
  update public.finance_payout_assignments set next_attempt_at=clock_timestamp()-interval '1 second',lease_token=null,
    lease_expires_at=null where id=a.id;
  update public.finance_payout_assignments set next_attempt_at=clock_timestamp()+interval '1 day'
    where id<>a.id and state in ('planned','updating','updated','verified','approving');
  set local session_replication_role=origin;
  l:=public.t154_payout_claim_next(300);
  if (l->>'assignmentId')::uuid is distinct from a.id then raise exception 'ASSERT: lease went to another assignment'; end if;
  tk:=pg_temp.h((select submerchant_key from public.finance_submerchants where id=a.target_submerchant_id));
  for i in 1..p_times loop
    m:=public.t154_payout_claim_mutation(a.id,(l->>'leaseToken')::uuid,'item_update',repeat('1',64),a.assignment_revision,tk,
      a.submerchant_price_minor,a.technician_minor);
    if m->>'kind'<>'claimed' then return 'refused:'||(m->>'code'); end if;
    perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'unknown','sandbox_endpoint_denied');
    if p_last_unproven and i=p_times then return 'unproven'; end if;
    r:=public.t154_payout_claim_retrieve(it.intent_id,a.id,(l->>'leaseToken')::uuid,lpad(i::text||a.assignment_revision::text,64,'e'));
    st:=public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,it.payment_transaction_id,
      pg_temp.h('synthetic-platform-key-s1'),it.item_price_minor,it.paid_price_minor,0,0,1::smallint,'POST_AUTH')->>'state';
  end loop;
  return st;
end $$;

-- ---- S1R-0: standard mode — recovery is inert -------------------------------------------------------------------------
set local session_replication_role=replica;
update public.finance_runtime_config set provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true,
  gate_mode='test_only' where id=1;
insert into auth.users(id) values
 ('15460000-0000-4000-8000-000000000001'),('15460000-0000-4000-8000-000000000002'),('15460000-0000-4000-8000-000000000004');
insert into public.users(id,name,role,is_active,is_test) values
 ('15460000-0000-4000-8000-000000000001','T154 S1 synthetic customer','customer',true,true),
 ('15460000-0000-4000-8000-000000000002','T154 S1 synthetic technician','technician',true,true),
 ('15460000-0000-4000-8000-000000000004','T154 S1 synthetic admin','admin',true,true);
insert into public.service_requests(id,customer_id) values
 ('15460000-0000-4000-8000-000000000101','15460000-0000-4000-8000-000000000001'),
 ('15460000-0000-4000-8000-000000000102','15460000-0000-4000-8000-000000000001');
set local session_replication_role=origin;
do $$ begin
  perform pg_temp.assert_true(public.t154_payout_recover(10)='{"held":0,"failed":0,"planned":0,"released":0}'::jsonb,
    'S1R-0 recovery does nothing while the marketplace is off');
end $$;
update public.finance_runtime_config set merchant_model='marketplace' where id=1;

-- ---- fixtures: two captured 1.322,50 TRY service payments, jobs completed 25 h ago, one technician ---------------------
set local session_replication_role=replica;
insert into public.service_jobs(id,service_request_id,technician_id,status,completed_at,created_at) values
 ('15460000-0000-4000-8000-000000000301','15460000-0000-4000-8000-000000000101','15460000-0000-4000-8000-000000000002',
  'completed',clock_timestamp()-interval '25 hours',clock_timestamp()-interval '30 hours'),
 ('15460000-0000-4000-8000-000000000302','15460000-0000-4000-8000-000000000102','15460000-0000-4000-8000-000000000002',
  'completed',clock_timestamp()-interval '25 hours',clock_timestamp()-interval '30 hours');
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,
  status,currency,amount,authorized_amount,captured_amount,provider_reference,creation_idempotency_key,created_at) values
 ('15460000-0000-4000-8000-000000000201','15460000-0000-4000-8000-000000000101',gen_random_uuid(),
  '15460000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',1322.50,1322.50,1322.50,'pay-s1-1',
  't154-s1-fixture-1',clock_timestamp()),
 ('15460000-0000-4000-8000-000000000202','15460000-0000-4000-8000-000000000102',gen_random_uuid(),
  '15460000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',1322.50,1322.50,1322.50,'pay-s1-2',
  't154-s1-fixture-2',clock_timestamp());
insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,job_id,provider,environment,operation,
  operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,
  provider_phase,signature_verified,retryable,lease_expires_at) values
 ('15460000-0000-4000-8000-000000000201','15460000-0000-4000-8000-000000000101','15460000-0000-4000-8000-000000000001',
  '15460000-0000-4000-8000-000000000301','iyzico','sandbox','capture','t154s1-cap-1','t154s1:capture:1','t154s1-conv-cap-1',
  repeat('a',64),'succeeded',1322.50,'TRY','basket-s1-1','pay-s1-1','POST_AUTH',true,false,clock_timestamp()),
 ('15460000-0000-4000-8000-000000000202','15460000-0000-4000-8000-000000000102','15460000-0000-4000-8000-000000000001',
  '15460000-0000-4000-8000-000000000302','iyzico','sandbox','capture','t154s1-cap-2','t154s1:capture:2','t154s1-conv-cap-2',
  repeat('b',64),'succeeded',1322.50,'TRY','basket-s1-2','pay-s1-2','POST_AUTH',true,false,clock_timestamp());
insert into public.t100_finalizations(id,service_request_id,job_id,source,action,amount,intent_id,state,verified_at) values
 ('15460000-0000-4000-8000-000000000401','15460000-0000-4000-8000-000000000101','15460000-0000-4000-8000-000000000301',
  'timeout','distribute',1322.50,'15460000-0000-4000-8000-000000000201','verified',clock_timestamp()),
 ('15460000-0000-4000-8000-000000000402','15460000-0000-4000-8000-000000000102','15460000-0000-4000-8000-000000000302',
  'timeout','distribute',1322.50,'15460000-0000-4000-8000-000000000202','verified',clock_timestamp());
set local session_replication_role=origin;
insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key,status,last_verified_at)
  values('sandbox','platform','hp-platform-s1','PRIVATE_COMPANY','synthetic-platform-key-s1','active',clock_timestamp());
insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type,submerchant_key,status,last_verified_at)
  values('sandbox','technician','15460000-0000-4000-8000-000000000002','hp-tech-s1','PERSONAL','synthetic-tech-key-s1','active',clock_timestamp());

create temp table s1(k text primary key,v text) on commit drop;
do $$
declare r jsonb; i integer; intent uuid;
begin
  for i in 1..2 loop
    intent:=('15460000-0000-4000-8000-00000000020'||i)::uuid;
    r:=public.t154_payout_claim_retrieve(intent,null,null,repeat(i::text,64));
    perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-s1-'||i,
      pg_temp.h('synthetic-platform-key-s1'),132250,132250,0,0,1::smallint,'POST_AUTH');
    insert into s1 values('item'||i,public.t154_payout_register_item(intent,r->>'operationId')::text);
    insert into s1 values('asg'||i||'r1',public.t154_payout_plan_assignment((select v::uuid from s1 where k='item'||i))::text);
  end loop;
  perform pg_temp.assert_true((select technician_minor=92575 and platform_minor=39675 from public.finance_payout_assignments
    where id=(select v::uuid from s1 where k='asg1r1')),'fixture: 70/30 of 1.322,50 TRY');
  perform pg_temp.assert_true(public.t154_payout_recover(10)->>'planned'='0','fixture: live assignments are never replanned');
end $$;

-- ---- S1R-1: proven-not-applied update exhaustion is released after the cooldown and replanned in the same call -------
do $$
declare item uuid:=(select v::uuid from s1 where k='item1'); asg uuid:=(select v::uuid from s1 where k='asg1r1');
  res jsonb; r2 public.finance_payout_assignments%rowtype; r1 public.finance_payout_assignments%rowtype;
begin
  perform pg_temp.assert_true(pg_temp.fail_updates(item,3)='blocked','S1R-1 three not_applied updates block the assignment');
  perform pg_temp.assert_true((select block_code from public.finance_payout_assignments where id=asg)='marketplace_item_update_exhausted'
    and exists(select 1 from public.finance_reconciliation_issues where code='marketplace_item_update_exhausted' and status='open'
      and intent_id='15460000-0000-4000-8000-000000000201'),'S1R-1 blocked with an open issue');
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'released'='0' and res->>'planned'='0' and (res->>'held')::int>=1
    and (select state from public.finance_payout_assignments where id=asg)='blocked','S1R-1 cooldown: nothing released at once');
  perform pg_temp.age_item(item,interval '16 minutes');
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'released'='1' and res->>'planned'='1' and res->>'failed'='0','S1R-1 released and replanned');
  select * into r1 from public.finance_payout_assignments where id=asg;
  select * into r2 from public.finance_payout_assignments where item_id=item and assignment_revision=2;
  perform pg_temp.assert_true(r1.state='superseded' and r2.state='planned' and r2.technician_minor=r1.technician_minor
    and r2.platform_minor=r1.platform_minor and r2.submerchant_price_minor=r1.submerchant_price_minor
    and r2.target_submerchant_id=r1.target_submerchant_id and r2.technician_id=r1.technician_id,
    'S1R-1 revision 2: same target, same 70/30 amounts (server rows)');
  perform pg_temp.assert_true(r2.approve_not_before=r1.approve_not_before and r2.approve_not_before=r2.service_completed_at+interval '24 hours',
    'S1R-1 the 24 h hold is unchanged (completion + 24 h)');
  perform pg_temp.assert_true((select string_agg(kind||':'||outcome,',' order by created_at) from public.finance_payout_recovery_events
    where item_id=item)='auto_release:released,replan:planned','S1R-1 both steps recorded');
  perform pg_temp.assert_true((select status||':'||(detail->>'resolvedBy') from public.finance_reconciliation_issues
    where code='marketplace_item_update_exhausted' and intent_id='15460000-0000-4000-8000-000000000201')='resolved:t154_auto_recovery',
    'S1R-1 the exhaustion issue is closed by the recovery, audibly');
  insert into s1 values('asg1r2',r2.id::text);
  -- revision 2 starts with a fresh update budget: its operation ids are scoped to the new assignment
  perform pg_temp.assert_true(not exists(select 1 from public.finance_marketplace_operations where assignment_id=r2.id),
    'S1R-1 no provider operation was created by the recovery');
end $$;

-- ---- S1R-2: idempotency and duplicate protection -----------------------------------------------------------------------
do $$
declare item uuid:=(select v::uuid from s1 where k='item1'); asg uuid:=(select v::uuid from s1 where k='asg1r1');
  res jsonb;
begin
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'released'='0' and res->>'planned'='0','S1R-2 a second run changes nothing');
  perform pg_temp.assert_true(public.t154_payout_plan_assignment(item)=(select v::uuid from s1 where k='asg1r2'),
    'S1R-2 planning again returns the live revision');
  perform pg_temp.assert_true((select count(*) from public.finance_payout_assignments where item_id=item)=2,'S1R-2 no third revision');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_recovery_events(item_id,intent_id,from_assignment_id,kind,outcome,code)
    values(%L,'15460000-0000-4000-8000-000000000201',%L,'auto_release','released','marketplace_item_update_exhausted')$q$,item,asg),
    'duplicate key');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,state,assignment_revision)
    select item_id,finalization_id,job_id,technician_id,target_submerchant_id,policy_version,paid_minor,technician_minor,
      platform_minor,submerchant_price_minor,'planned',9 from public.finance_payout_assignments where id=%L$q$,asg),
    'duplicate key|one_live');
  perform pg_temp.expect_error($q$update public.finance_payout_recovery_events set code='changed_code'$q$,'append only');
  perform pg_temp.expect_error($q$delete from public.finance_payout_recovery_events$q$,'append only');
end $$;

-- ---- S1R-3: bounded — a second automatic release after 60 min, never a third ----------------------------------------
do $$
declare item uuid:=(select v::uuid from s1 where k='item1'); res jsonb;
begin
  perform pg_temp.assert_true(pg_temp.fail_updates(item,3)='blocked','S1R-3 revision 2 exhausted');
  perform pg_temp.age_item(item,interval '20 minutes');
  perform pg_temp.assert_true(public.t154_payout_recover(10)->>'released'='0','S1R-3 the second release waits 60 min');
  perform pg_temp.age_item(item,interval '45 minutes');
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'released'='1' and res->>'planned'='1','S1R-3 second automatic release and revision 3');
  perform pg_temp.assert_true(pg_temp.fail_updates(item,3)='blocked','S1R-3 revision 3 exhausted');
  perform pg_temp.age_item(item,interval '1 day');
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'released'='0' and res->>'planned'='0'
    and (select state from public.finance_payout_assignments where item_id=item and assignment_revision=3)='blocked'
    and exists(select 1 from public.finance_reconciliation_issues where code='marketplace_item_update_exhausted' and status='open'
      and intent_id='15460000-0000-4000-8000-000000000201'),
    'S1R-3 cap reached: revision 3 stays blocked with an open issue for a human');
  perform pg_temp.assert_true((select count(*) from public.finance_payout_assignments where item_id=item)=3,'S1R-3 no fourth revision');
end $$;

-- ---- S1R-4: cases that keep needing a human are never released ---------------------------------------------------------
do $$
declare item uuid:=(select v::uuid from s1 where k='item2'); asg uuid:=(select v::uuid from s1 where k='asg2r1');
begin
  -- target / amount mismatch
  perform pg_temp.probe(format($q$select public.t154_payout_block(%L,'marketplace_payout_mismatch');
      select pg_temp.age_item(%L,interval '1 day'); create temp table s1p on commit drop as select public.t154_payout_recover(10) r;$q$,asg,item),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='blocked'
      and (select r->>'released' from s1p)='0'$q$,asg),'S1R-4 payout mismatch is never released automatically');
  -- the last update answer is unresolved (no signed proof): not released, even when blocked as exhausted
  perform pg_temp.probe(format($q$select pg_temp.fail_updates(%L,2,true);
      select public.t154_payout_block(%L,'marketplace_item_update_exhausted');
      select pg_temp.age_item(%L,interval '1 day'); create temp table s1p on commit drop as select public.t154_payout_recover(10) r;$q$,item,asg,item),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='blocked'
      and (select r->>'released' from s1p)='0'$q$,asg),'S1R-4 an unresolved update is never re-sent or released');
  -- iyzico already approved the item
  perform pg_temp.probe(format($q$select pg_temp.fail_updates(%L,3);
      set local session_replication_role=replica; update public.finance_payment_items set provider_transaction_status=2,approved_at=clock_timestamp() where id=%L;
      set local session_replication_role=origin;
      select pg_temp.age_item(%L,interval '1 day'); create temp table s1p on commit drop as select public.t154_payout_recover(10) r;$q$,item,item,item),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='blocked'
      and (select r->>'released' from s1p)='0'$q$,asg),'S1R-4 an approved item is never released');
  -- the marketplace cannot be switched off under an open payout (A5 lock), and the gate itself stops recovery
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='standard' where id=1$q$,'payout_in_progress');
  perform pg_temp.probe(format($q$select pg_temp.fail_updates(%L,3); select pg_temp.age_item(%L,interval '1 day');
      set local session_replication_role=replica; update public.finance_runtime_config set iyzico_sandbox_enabled=false where id=1;
      set local session_replication_role=origin;
      create temp table s1p on commit drop as select public.t154_payout_recover(10) r;$q$,item,item),
    format($q$select (select state from public.finance_payout_assignments where id=%L)='blocked'
      and (select r->>'released' from s1p)='0' and (select r->>'planned' from s1p)='0'$q$,asg),'S1R-4 nothing happens while the runtime is not ready');
end $$;

-- ---- S1R-5: failed replanning backs off, opens an issue after 5 failures, restarts after an admin resolution ---------
do $$
declare item uuid:=(select v::uuid from s1 where k='item2'); asg uuid:=(select v::uuid from s1 where k='asg2r1');
  res jsonb; i integer; iss uuid;
begin
  perform pg_temp.probe(format($q$select public.t154_payout_block(%L,'marketplace_payout_mismatch');
      select public.t154_admin_payout_action('15460000-0000-4000-8000-000000000004','release_for_replan',%L,null,
        'Hedef uyuşmazlığı incelendi, yeniden planlamaya bırakılıyor.','t154-s1-k-0001');
      set local session_replication_role=replica;
      update public.finance_submerchants set status='needs_update' where external_id='hp-tech-s1';
      set local session_replication_role=origin;
      create temp table s1f on commit drop as select public.t154_payout_recover(10) r;
      create temp table s1g on commit drop as select public.t154_payout_recover(10) r;$q$,asg,asg),
    format($q$select (select r->>'failed' from s1f)='1' and (select (r->>'held')::int from s1g)>=1 and (select r->>'failed' from s1g)='0'
      and (select code from public.finance_payout_recovery_events where from_assignment_id=%L and outcome='failed')='replan_target_not_eligible'
      and not exists(select 1 from public.finance_payout_assignments where item_id=%L and assignment_revision=2)$q$,asg,item),
    'S1R-5 ineligible target: failure recorded with a code, no revision, backoff holds the next tick');
  perform pg_temp.probe(format($q$select public.t154_payout_block(%L,'marketplace_payout_mismatch');
      select public.t154_admin_payout_action('15460000-0000-4000-8000-000000000004','release_for_replan',%L,null,
        'Hedef uyuşmazlığı incelendi, yeniden planlamaya bırakılıyor.','t154-s1-k-0002');
      set local session_replication_role=replica;
      update public.finance_submerchants set status='needs_update' where external_id='hp-tech-s1';
      set local session_replication_role=origin;
      select public.t154_payout_recover(10), pg_temp.age_item(%L,interval '2 hours') from generate_series(1,5);
      create temp table s1f on commit drop as select public.t154_payout_recover(10) r;
      create temp table s1i on commit drop as select id from public.finance_reconciliation_issues
        where code='marketplace_replan_failed' and status='open' and intent_id='15460000-0000-4000-8000-000000000202';
      select public.t154_admin_payout_action('15460000-0000-4000-8000-000000000004','resolve_issue',null,(select id from s1i),
        'Teknisyen alt üyeliği yeniden etkinleştirildi, yeniden denenecek.','t154-s1-k-0003');
      set local session_replication_role=replica;
      update public.finance_submerchants set status='active' where external_id='hp-tech-s1';
      set local session_replication_role=origin;
      create temp table s1h on commit drop as select public.t154_payout_recover(10) r;$q$,asg,asg,item),
    format($q$select (select count(*) from public.finance_payout_recovery_events where from_assignment_id=%L and outcome='failed')=5
      and (select r->>'failed' from s1f)='0' and exists(select 1 from s1i)
      and (select r->>'planned' from s1h)='1'
      and exists(select 1 from public.finance_payout_assignments where item_id=%L and assignment_revision=2 and state='planned')$q$,asg,item),
    'S1R-5 five failures open marketplace_replan_failed and stop; an audited admin resolution restarts it and it plans');
end $$;

-- ---- S1R-6: the T154 S1 hybrid case — an admin-released item (no successor) is replanned by the tick -----------------
do $$
declare item uuid:=(select v::uuid from s1 where k='item2'); asg uuid:=(select v::uuid from s1 where k='asg2r1'); res jsonb;
begin
  perform pg_temp.assert_true(pg_temp.fail_updates(item,3)='blocked','S1R-6 exhausted (as in TEST)');
  perform public.t154_admin_payout_action('15460000-0000-4000-8000-000000000004','release_for_replan',asg,null,
    'İncelendi, yeniden planlamaya bırak: taşıyıcı düzeltmesi yayında.','t154-s1-k-0004');
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=asg)='superseded','S1R-6 released by the admin');
  res:=public.t154_payout_recover(10);
  perform pg_temp.assert_true(res->>'planned'='1' and res->>'released'='0','S1R-6 the tick plans revision 2 without any other admin step');
  perform pg_temp.assert_true(exists(select 1 from public.finance_payout_assignments where item_id=item and assignment_revision=2
    and state='planned' and technician_minor=92575 and platform_minor=39675),'S1R-6 revision 2 planned with 925,75 / 396,75');
  perform pg_temp.assert_true(not exists(select 1 from public.finance_payout_recovery_events where from_assignment_id=asg and kind='auto_release'),
    'S1R-6 no automatic release was needed');
end $$;

-- ---- S1R-7: privileges ------------------------------------------------------------------------------------------------
do $$ begin
  perform pg_temp.assert_true(not has_function_privilege('authenticated','public.t154_payout_recover(integer)','EXECUTE')
    and not has_function_privilege('anon','public.t154_payout_recover(integer)','EXECUTE')
    and has_function_privilege('service_role','public.t154_payout_recover(integer)','EXECUTE')
    and not has_table_privilege('service_role','public.finance_payout_recovery_events','INSERT')
    and not has_table_privilege('authenticated','public.finance_payout_recovery_events','SELECT'),'S1R-7 privileges');
end $$;

select 'T154 S1 recovery integration: all assertions passed' as result;
rollback;
