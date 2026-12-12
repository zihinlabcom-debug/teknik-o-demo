-- T154 A1 — integration test on a disposable, network-less Hosted TEST replica ONLY
-- (tests/t151-db-alignment/build-replica.sh, container name hizmetpey-t151-*). Never run against a hosted project.
-- Run as supabase_admin after the A1 migration:  psql -v t154_disposable=network-none-replica -f <this file>
-- Everything runs inside one transaction that is rolled back: the replica keeps no fixture rows.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
     or current_database()<>'postgres'
     or not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719')
  then raise exception 'Refusing T154 A1 tests outside a local network-less Hosted TEST replica'; end if;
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

-- Fixture rows in existing tables. Existing triggers/FKs are bypassed only while inserting these synthetic
-- rows (session_replication_role=replica); every A1 assertion below runs with triggers ON (origin).
set local session_replication_role=replica;
insert into auth.users(id) values
 ('15400000-0000-4000-8000-000000000001'),('15400000-0000-4000-8000-000000000002'),
 ('15400000-0000-4000-8000-000000000003'),('15400000-0000-4000-8000-000000000004');
insert into public.users(id,name,role,is_active,is_test) values
 ('15400000-0000-4000-8000-000000000001','T154 synthetic customer','customer',true,true),
 ('15400000-0000-4000-8000-000000000002','T154 synthetic technician 1','technician',true,true),
 ('15400000-0000-4000-8000-000000000003','T154 synthetic technician 2','technician',true,true),
 ('15400000-0000-4000-8000-000000000004','T154 synthetic inactive technician','technician',false,true);
insert into public.service_requests(id,customer_id) values
 ('15400000-0000-4000-8000-000000000101','15400000-0000-4000-8000-000000000001'),
 ('15400000-0000-4000-8000-000000000102','15400000-0000-4000-8000-000000000001');
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,
  status,currency,amount,authorized_amount,creation_idempotency_key) values
 ('15400000-0000-4000-8000-000000000201','15400000-0000-4000-8000-000000000101',gen_random_uuid(),
  '15400000-0000-4000-8000-000000000001','iyzico','sandbox','initial','authorized','TRY',100.00,100.00,'t154-a1-fixture-iyzico'),
 ('15400000-0000-4000-8000-000000000202','15400000-0000-4000-8000-000000000102',gen_random_uuid(),
  '15400000-0000-4000-8000-000000000001','fake','sandbox','initial','authorized','TRY',100.00,100.00,'t154-a1-fixture-fake');
-- completed_at: with A5 a payout needs the verified completion time (24 h hold); harmless before A5
insert into public.service_jobs(id,service_request_id,technician_id,status,completed_at) values
 ('15400000-0000-4000-8000-000000000301','15400000-0000-4000-8000-000000000101','15400000-0000-4000-8000-000000000002','completed',clock_timestamp()),
 ('15400000-0000-4000-8000-000000000302','15400000-0000-4000-8000-000000000101','15400000-0000-4000-8000-000000000003','cancelled',null);
insert into public.t100_finalizations(id,service_request_id,job_id,source,action,amount,intent_id,state,verified_at) values
 ('15400000-0000-4000-8000-000000000401','15400000-0000-4000-8000-000000000101','15400000-0000-4000-8000-000000000301',
  'customer_yes','distribute',100.00,'15400000-0000-4000-8000-000000000201','verified',clock_timestamp());
set local session_replication_role=origin;

do $$
declare
  cust uuid:='15400000-0000-4000-8000-000000000001'; t1 uuid:='15400000-0000-4000-8000-000000000002';
  t2 uuid:='15400000-0000-4000-8000-000000000003'; tin uuid:='15400000-0000-4000-8000-000000000004';
  r1 uuid:='15400000-0000-4000-8000-000000000101'; r2 uuid:='15400000-0000-4000-8000-000000000102';
  i1 uuid:='15400000-0000-4000-8000-000000000201'; ifake uuid:='15400000-0000-4000-8000-000000000202';
  j1 uuid:='15400000-0000-4000-8000-000000000301'; j2 uuid:='15400000-0000-4000-8000-000000000302';
  f1 uuid:='15400000-0000-4000-8000-000000000401';
  plat uuid; sm1 uuid; sm2 uuid; plat_live uuid; item uuid; a1 uuid; a2 uuid; r record; n bigint; tech bigint;
begin
  -- T-S2 runtime flag ----------------------------------------------------------------------------------------
  perform pg_temp.assert_true((select merchant_model from public.finance_runtime_config where id=1)='standard','S2 default standard');
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='marketplace',provider='fake' where id=1$q$,
    -- with A5 the merchant-model lock (BEFORE trigger) may refuse first: both refusals keep the row unchanged
    'finance_runtime_marketplace_provider_check|merchant model change refused');
  perform pg_temp.expect_error($q$update public.finance_runtime_config set merchant_model='other' where id=1$q$,
    'finance_runtime_config_merchant_model_check|merchant model change refused');

  -- T-S3 central split == T100 formula, exact, total preserved --------------------------------------------------
  for n in 1..100000 loop
    tech:=(public.finance_marketplace_split(n,1)->>'technicianMinor')::bigint;
    if tech<>round(n*0.70)::bigint or tech+(public.finance_marketplace_split(n,1)->>'platformMinor')::bigint<>n then
      raise exception 'ASSERT: S3 split mismatch at %',n; end if;
  end loop;
  perform pg_temp.expect_error('select public.finance_marketplace_split(0,1)','split amount invalid');
  perform pg_temp.expect_error('select public.finance_marketplace_split(100,99)','commission policy unavailable');
  perform pg_temp.assert_true(public.finance_active_commission_policy('2026-12-12 12:00:00+03')=1,'S3 active policy v1');
  perform pg_temp.assert_true(public.finance_active_commission_policy('2026-12-11 12:00:00+03') is null,'S3 no policy before decision');

  -- T-S4 commission policy append-only ------------------------------------------------------------------------
  perform pg_temp.expect_error('update public.finance_commission_policies set technician_bps=6000','append only');
  perform pg_temp.expect_error('delete from public.finance_commission_policies','append only');
  perform pg_temp.assert_true((select platform_bps from public.finance_commission_policies where version=1)=3000,'S4 platform 30%');

  -- T-S5 sub-merchants ----------------------------------------------------------------------------------------
  perform pg_temp.expect_error(format($q$insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values('sandbox','platform',%L,'hp-platform-x','PERSONAL')$q$,t1),'role_user_check');
  perform pg_temp.expect_error($q$insert into public.finance_submerchants(environment,role,external_id,submerchant_type)
    values('sandbox','technician','hp-tech-x','PERSONAL')$q$,'role_user_check|active technician');
  perform pg_temp.expect_error(format($q$insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values('sandbox','technician',%L,'hp-platform-y','PERSONAL')$q$,t1),'role_external_check');
  perform pg_temp.expect_error(format($q$insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values('sandbox','technician',%L,'hp-tech-inactive','PERSONAL')$q$,tin),'active technician');
  perform pg_temp.expect_error(format($q$insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values('sandbox','technician',%L,'hp-tech-cust','PERSONAL')$q$,cust),'active technician');
  perform pg_temp.expect_error($q$insert into public.finance_submerchants(environment,role,external_id,submerchant_type,status)
    values('sandbox','platform','hp-platform-noverify','PERSONAL','active')$q$,'active_check');
  perform pg_temp.expect_error($q$insert into public.finance_submerchants(environment,role,external_id,submerchant_type,iban_last4)
    values('sandbox','platform','hp-platform-pii','PERSONAL','TR00-SYNTHETIC-NOT-AN-IBAN')$q$,'iban_last4');
  insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key,status,last_verified_at)
    values('sandbox','platform','hp-platform-sandbox','PRIVATE_COMPANY','sm-key-platform','active',clock_timestamp()) returning id into plat;
  insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key,status,last_verified_at)
    values('live','platform','hp-platform-live','PRIVATE_COMPANY','sm-key-platform-live','active',clock_timestamp()) returning id into plat_live;
  perform pg_temp.expect_error($q$insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key,status,last_verified_at)
    values('sandbox','platform','hp-platform-second','PERSONAL','sm-key-2','active',clock_timestamp())$q$,'one_active_platform');
  insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type,submerchant_key,status,last_verified_at,iban_last4)
    values('sandbox','technician',t1,'hp-tech-t1','PERSONAL','sm-key-t1','active',clock_timestamp(),'2315') returning id into sm1;
  insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type,submerchant_key,status,last_verified_at)
    values('sandbox','technician',t2,'hp-tech-t2','PERSONAL','sm-key-t2','active',clock_timestamp()) returning id into sm2;
  perform pg_temp.expect_error(format($q$insert into public.finance_submerchants(environment,role,user_id,external_id,submerchant_type)
    values('sandbox','technician',%L,'hp-tech-t1-dup','PERSONAL')$q$,t1),'finance_submerchants_technician_uq');
  perform pg_temp.expect_error($q$insert into public.finance_submerchants(environment,role,external_id,submerchant_type,submerchant_key)
    values('sandbox','platform','hp-platform-dupkey','PERSONAL','sm-key-t1')$q$,'finance_submerchants_key_uq');
  perform pg_temp.expect_error(format('update public.finance_submerchants set submerchant_key=%L where id=%L','other',sm1),'immutable');
  perform pg_temp.expect_error(format('update public.finance_submerchants set user_id=%L where id=%L',t2,sm1),'immutable');
  perform pg_temp.expect_error(format('update public.finance_submerchants set external_id=%L where id=%L','hp-tech-zz',sm1),'immutable');
  perform pg_temp.expect_error(format('delete from public.finance_submerchants where id=%L',sm1),'never deleted');
  -- Every status update increments the revision (A1 guard). The direct needs_update -> active step is the A1 state as
  -- applied on Hosted TEST (2026-12-12). Once T154 A3 is present, its status guard refuses that shortcut on purpose:
  -- a flagged row must be resubmitted and re-verified. Both database states are asserted; neither check is skipped.
  update public.finance_submerchants set status='needs_update' where id=sm2;
  perform pg_temp.assert_true((select revision from public.finance_submerchants where id=sm2)=2,'S5 revision increments');
  if to_regprocedure('public.t154_guard_submerchant_status()') is null then
    -- A1 only (historical)
    update public.finance_submerchants set status='active' where id=sm2;
    perform pg_temp.assert_true((select revision from public.finance_submerchants where id=sm2)=3,'S5 revision increments (A1 only)');
  else
    -- A1 + A3: shortcut refused, row unchanged; the valid path still increments the revision on each step
    perform pg_temp.expect_error(format($q$update public.finance_submerchants set status='active' where id=%L$q$,sm2),
      'transition needs_update -> active refused');
    perform pg_temp.assert_true((select status||'/'||revision from public.finance_submerchants where id=sm2)='needs_update/2',
      'S5 refused shortcut leaves the row unchanged (A1+A3)');
    update public.finance_submerchants set status='submitted' where id=sm2;
    update public.finance_submerchants set status='active',last_verified_at=clock_timestamp() where id=sm2;
    perform pg_temp.assert_true((select status||'/'||revision from public.finance_submerchants where id=sm2)='active/4',
      'S5 resubmission + re-verification increments the revision (A1+A3)');
  end if;

  -- T-S6 payment items ----------------------------------------------------------------------------------------
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'sandbox','p1','ptx1',10000,%L,0)$q$,i1,r1,sm1),'scope mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'sandbox','p1','ptx1',10000,%L,7000)$q$,i1,r1,plat),'initial_submerchant_price_minor_check|finance_payment_items_initial_price_check');
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'live','p1','ptx1',10000,%L,0)$q$,i1,r1,plat_live),'scope mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'sandbox','p2','ptx2',10000,%L,0)$q$,ifake,r2,plat),'scope mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'sandbox','p1','ptx1',10000,%L,0)$q$,i1,r2,plat),'finance_payment_items_intent_fk');
  insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,payment_transaction_id,
    item_price_minor,initial_submerchant_id,initial_submerchant_price_minor,provider_transaction_status)
    values(i1,r1,'sandbox','p1','ptx1',10000,plat,0,1) returning id into item;
  perform pg_temp.expect_error(format($q$insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,
    payment_transaction_id,item_price_minor,initial_submerchant_id,initial_submerchant_price_minor)
    values(%L,%L,'sandbox','p1b','ptx1b',10000,%L,0)$q$,i1,r1,plat),'finance_payment_items_intent_uq');
  perform pg_temp.expect_error(format('update public.finance_payment_items set paid_price_minor=10001 where id=%L',item),'paid_check');
  perform pg_temp.expect_error(format('update public.finance_payment_items set payment_transaction_id=%L where id=%L','ptx9',item),'immutable');
  perform pg_temp.expect_error(format('delete from public.finance_payment_items where id=%L',item),'never deleted');

  -- T-S7 payout assignments (before capture: refused) ---------------------------------------------------------
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,10000,7000,3000,7000,1)$q$,item,f1,j1,t1,sm1),'amount mismatch');
  update public.finance_payment_items set paid_price_minor=6000 where id=item;
  perform pg_temp.expect_error(format('update public.finance_payment_items set paid_price_minor=10000 where id=%L',item),'paid amount is final');
  -- wrong targets
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4200,1800,7000,1)$q$,item,f1,j1,t1,plat),'scope mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4200,1800,7000,1)$q$,item,f1,j1,t1,sm2),'scope mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4200,1800,7000,1)$q$,item,f1,j2,t2,sm2),'scope mismatch');
  -- wrong amounts
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4300,1700,7000,1)$q$,item,f1,j1,t1,sm1),'amount mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,10000,7000,3000,7000,1)$q$,item,f1,j1,t1,sm1),'amount mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4200,1700,7000,1)$q$,item,f1,j1,t1,sm1),'split_check|amount mismatch');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision,state,
    verified_evidence_operation_id,verified_at,approved_at)
    values(%L,%L,%L,%L,%L,1,6000,4200,1800,7000,1,'approved','hp-retrieve-00000001',clock_timestamp(),clock_timestamp())$q$,
    item,f1,j1,t1,sm1),'must start planned');
  -- valid: 60.00 captured of 100.00; technician 42.00; subMerchantPrice written against item price (70.00)
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,target_submerchant_id,policy_version,
    paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(item,f1,j1,t1,sm1,1,6000,4200,1800,7000,1) returning id into a1;
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,6000,4200,1800,7000,2)$q$,item,f1,j1,t1,sm1),'finance_payout_one_live_uq');
  perform pg_temp.expect_error(format('update public.finance_payout_assignments set target_submerchant_id=%L where id=%L',sm2,a1),'immutable');
  perform pg_temp.expect_error(format('update public.finance_payout_assignments set technician_minor=4300,platform_minor=1700 where id=%L',a1),'immutable');
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='approved',approved_at=clock_timestamp(),
    verified_evidence_operation_id='hp-retrieve-00000001',verified_at=clock_timestamp() where id=%L$q$,a1),'transition planned -> approved refused');
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='verified' where id=%L$q$,a1),'transition planned -> verified refused');
  update public.finance_payout_assignments set state='updating',update_operation_id='hp-item-update-0001' where id=a1;
  update public.finance_payout_assignments set state='updated' where id=a1;
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='verified' where id=%L$q$,a1),'finance_payout_verified_check');
  update public.finance_payout_assignments set state='verified',verified_evidence_operation_id='hp-retrieve-00000001',verified_at=clock_timestamp() where id=a1;
  update public.finance_payout_assignments set state='approving',approve_operation_id='hp-item-approve-0001' where id=a1;
  update public.finance_payout_assignments set state='approved',approved_at=clock_timestamp() where id=a1;
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='superseded' where id=%L$q$,a1),'final');
  perform pg_temp.expect_error(format('delete from public.finance_payout_assignments where id=%L',a1),'never deleted');
  update public.finance_payment_items set provider_transaction_status=2,approved_at=clock_timestamp() where id=item;
  perform pg_temp.expect_error(format('update public.finance_payment_items set provider_transaction_status=1,approved_at=null where id=%L',item),'final');

  -- T-S8 privileges and RLS -----------------------------------------------------------------------------------
  for r in select c.oid,c.relname,c.relrowsecurity from pg_class c where c.relnamespace='public'::regnamespace
    and c.relname in ('finance_commission_policies','finance_submerchants','finance_payment_items','finance_payout_assignments') loop
    perform pg_temp.assert_true(r.relrowsecurity,'S8 RLS on '||r.relname);
    perform pg_temp.assert_true(not exists(select 1 from pg_policy p where p.polrelid=r.oid),'S8 no policy on '||r.relname);
    perform pg_temp.assert_true(not has_table_privilege(x.role,r.oid,x.priv),format('S8 %s %s %s',x.role,x.priv,r.relname))
      from (select role,priv from unnest(array['anon','authenticated']) role,
            unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) priv) x;
    perform pg_temp.assert_true(has_table_privilege('service_role',r.oid,'SELECT'),'S8 service_role select '||r.relname);
    perform pg_temp.assert_true(not has_table_privilege('service_role',r.oid,x.priv),format('S8 service_role %s %s',x.priv,r.relname))
      from unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) x(priv);
    n:=coalesce(n,0)+1;
  end loop;
  perform pg_temp.assert_true(n=4,'S8 four tables checked');
  perform pg_temp.assert_true(not has_function_privilege(x.role,'public.finance_marketplace_split(bigint,integer)','EXECUTE')
    and not has_function_privilege(x.role,'public.finance_active_commission_policy(timestamptz)','EXECUTE'),'S8 exec '||x.role)
    from unnest(array['anon','authenticated']) x(role);
  perform pg_temp.assert_true(has_function_privilege('service_role','public.finance_marketplace_split(bigint,integer)','EXECUTE'),'S8 service_role exec');
  perform pg_temp.assert_true(not has_function_privilege(x.role,'public.t154_guard_payout_assignment()','EXECUTE'),'S8 guard exec '||x.role)
    from unnest(array['anon','authenticated','service_role']) x(role);
  perform pg_temp.assert_true(not exists(select 1 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef
    and p.proname in ('t154_guard_submerchant','t154_guard_payment_item','t154_guard_payout_assignment',
                      'finance_marketplace_split','finance_active_commission_policy')
    and not coalesce(p.proconfig,'{}')::text[] @> array['search_path=""']),'S8 search_path pinned');
end $$;

select 'T154_A1_INTEGRATION|PASS|'||case when to_regprocedure('public.t154_guard_submerchant_status()') is null
  then 'A1_ONLY' else 'A1_PLUS_A3' end;
rollback;
