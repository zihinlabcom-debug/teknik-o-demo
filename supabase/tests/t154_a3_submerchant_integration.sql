-- T154 A3 — integration test on a disposable, network-less Hosted TEST replica ONLY
-- (tests/t151-db-alignment/build-replica.sh, container name hizmetpey-t151-*). Never run against a hosted project.
-- Run as supabase_admin after the A1 and A3 migrations:  psql -v t154_disposable=network-none-replica -f <this file>
-- Everything runs inside one transaction that is rolled back: the replica keeps no fixture rows.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
     or current_database()<>'postgres'
     or not exists(select 1 from supabase_migrations.schema_migrations where version='20261028113719')
     or to_regprocedure('public.t154_submerchant_reserve(text,text,uuid,text)') is null
  then raise exception 'Refusing T154 A3 tests outside a local network-less Hosted TEST replica with A3'; end if;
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

-- Synthetic fixtures (no real people). Triggers are bypassed only while inserting rows into existing tables.
set local session_replication_role=replica;
update public.finance_runtime_config set provider='iyzico',environment='sandbox' where id=1;
insert into auth.users(id) values
 ('15430000-0000-4000-8000-000000000001'),('15430000-0000-4000-8000-000000000002'),
 ('15430000-0000-4000-8000-000000000003'),('15430000-0000-4000-8000-000000000004');
insert into public.users(id,name,role,is_active,is_test) values
 ('15430000-0000-4000-8000-000000000001','T154 A3 synthetic customer','customer',true,true),
 ('15430000-0000-4000-8000-000000000002','T154 A3 synthetic technician 1','technician',true,true),
 ('15430000-0000-4000-8000-000000000003','T154 A3 synthetic technician 2','technician',true,true),
 ('15430000-0000-4000-8000-000000000004','T154 A3 synthetic inactive technician','technician',false,true);
insert into public.service_requests(id,customer_id) values
 ('15430000-0000-4000-8000-000000000101','15430000-0000-4000-8000-000000000001');
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,
  status,currency,amount,authorized_amount,creation_idempotency_key) values
 ('15430000-0000-4000-8000-000000000201','15430000-0000-4000-8000-000000000101',gen_random_uuid(),
  '15430000-0000-4000-8000-000000000001','iyzico','sandbox','initial','authorized','TRY',100.00,100.00,'t154-a3-fixture-iyzico');
-- completed_at: with A5 a payout needs the verified completion time (24 h hold); harmless before A5
insert into public.service_jobs(id,service_request_id,technician_id,status,completed_at) values
 ('15430000-0000-4000-8000-000000000301','15430000-0000-4000-8000-000000000101','15430000-0000-4000-8000-000000000002','completed',clock_timestamp());
insert into public.t100_finalizations(id,service_request_id,job_id,source,action,amount,intent_id,state,verified_at) values
 ('15430000-0000-4000-8000-000000000401','15430000-0000-4000-8000-000000000101','15430000-0000-4000-8000-000000000301',
  'customer_yes','distribute',100.00,'15430000-0000-4000-8000-000000000201','verified',clock_timestamp());
set local session_replication_role=origin;

do $$
declare
  t1 uuid:='15430000-0000-4000-8000-000000000002'; t2 uuid:='15430000-0000-4000-8000-000000000003';
  tin uuid:='15430000-0000-4000-8000-000000000004'; cust uuid:='15430000-0000-4000-8000-000000000001';
  r1 uuid:='15430000-0000-4000-8000-000000000101'; i1 uuid:='15430000-0000-4000-8000-000000000201';
  j1 uuid:='15430000-0000-4000-8000-000000000301'; f1 uuid:='15430000-0000-4000-8000-000000000401';
  v jsonb; v2 jsonb; sm1 uuid; sm2 uuid; plat uuid; item uuid; asg uuid; rev int;
begin
  -- A3-S1 reserve: idempotent, deterministic external id, duplicate-proof, type immutable -----------------------
  v:=public.t154_submerchant_reserve('sandbox','technician',t1,'PERSONAL');
  perform pg_temp.assert_true(v->>'externalId'='hp-tech-'||t1::text and v->>'status'='draft'
    and v->>'submerchantKey' is null and (v->>'revision')::int=1,'S1 reserve draft');
  v2:=public.t154_submerchant_reserve('sandbox','technician',t1,'PERSONAL');
  perform pg_temp.assert_true(v2->>'id'=v->>'id' and (v2->>'revision')::int=1,'S1 reserve idempotent');
  perform pg_temp.assert_true((select count(*) from public.finance_submerchants where user_id=t1)=1,'S1 single row');
  sm1:=(v->>'id')::uuid;
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_reserve('sandbox','technician',%L,'PRIVATE_COMPANY')$q$,t1),'type is immutable');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_reserve('sandbox','technician',%L,'PERSONAL')$q$,tin),'active technician');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_reserve('sandbox','technician',%L,'PERSONAL')$q$,cust),'active technician');
  perform pg_temp.expect_error($q$select public.t154_submerchant_reserve('live','technician','15430000-0000-4000-8000-000000000003','PERSONAL')$q$,'runtime');
  perform pg_temp.expect_error($q$select public.t154_submerchant_reserve('sandbox','technician',null,'PERSONAL')$q$,'needs a user');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_reserve('sandbox','platform',%L,'PERSONAL')$q$,t1),'no user');
  perform pg_temp.expect_error($q$select public.t154_submerchant_reserve('sandbox','admin',null,'PERSONAL')$q$,'role invalid');
  perform pg_temp.expect_error($q$select public.t154_submerchant_reserve('sandbox','technician','15430000-0000-4000-8000-000000000003','FREELANCER')$q$,'submerchant_type_check');

  -- A3-S2 state machine, revisions, last4 ----------------------------------------------------------------------
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_activate(%L,1,'sm-a3-key-t1','op-a3-activate-1')$q$,sm1),'revision conflict');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_record_key(%L,1,'sm-a3-key-t1')$q$,sm1),'revision conflict');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_mark_submitted(%L,1,'TR0000','1234')$q$,sm1),'iban_last4');
  -- release (local refusal, nothing sent): submitted -> draft only without a key
  v:=public.t154_submerchant_mark_submitted(sm1,1,'1111','2222');
  v:=public.t154_submerchant_release(sm1,2);
  perform pg_temp.assert_true(v->>'status'='draft' and (v->>'revision')::int=3,'S2 released');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_release(%L,3)$q$,sm1),'revision conflict');
  v:=public.t154_submerchant_mark_submitted(sm1,3,'2315','0098');
  perform pg_temp.assert_true(v->>'status'='submitted' and v->>'ibanLast4'='2315' and (v->>'revision')::int=4,'S2 submitted');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_mark_submitted(%L,4,'1111','2222')$q$,sm1),'revision conflict');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_record_key(%L,1,'sm-a3-key-t1')$q$,sm1),'revision conflict');
  v:=public.t154_submerchant_record_key(sm1,4,'sm-a3-key-t1');
  perform pg_temp.assert_true(v->>'submerchantKey'='sm-a3-key-t1' and v->>'status'='submitted','S2 key recorded');
  v:=public.t154_submerchant_record_key(sm1,5,'sm-a3-key-t1');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_record_key(%L,6,'sm-a3-key-other')$q$,sm1),'revision conflict|immutable');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_release(%L,6)$q$,sm1),'revision conflict|cannot be released');
  perform pg_temp.expect_error(format($q$update public.finance_submerchants set status='draft' where id=%L$q$,sm1),'cannot be released');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_activate(%L,6,'sm-a3-key-other','op-a3-activate-1')$q$,sm1),'revision conflict|immutable');
  -- direct table writes are not granted to service_role; the owner-level status guard still refuses jumps
  perform pg_temp.expect_error(format($q$update public.finance_submerchants set status='disabled' where id=%L$q$,sm1),'transition submitted -> disabled');
  perform pg_temp.expect_error(format($q$update public.finance_submerchants set iban_last4='9999' where id=%L$q$,sm1),'last4 changes only');
  v:=public.t154_submerchant_activate(sm1,6,'sm-a3-key-t1','op-a3-activate-1');
  perform pg_temp.assert_true(v->>'status'='active' and v->>'lastVerifiedAt' is not null,'S2 active');
  rev:=(v->>'revision')::int;
  v:=public.t154_submerchant_activate(sm1,rev,'sm-a3-key-t1','op-a3-reverify-1');
  perform pg_temp.assert_true(v->>'status'='active' and (v->>'revision')::int=rev+1,'S2 re-verify keeps active');
  rev:=rev+1;
  perform pg_temp.expect_error(format($q$update public.finance_submerchants set submerchant_key=null where id=%L$q$,sm1),'immutable|recorded only');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_set_status(%L,%s,'active')$q$,sm1,rev),'review status invalid');
  perform pg_temp.expect_error(format($q$select public.t154_submerchant_set_status(%L,%s,'draft')$q$,sm1,rev),'review status invalid');
  perform pg_temp.expect_error(format('delete from public.finance_submerchants where id=%L',sm1),'never deleted');

  -- A3-S3 eligibility contract --------------------------------------------------------------------------------
  v:=public.t154_submerchant_eligibility('sandbox',t1);
  perform pg_temp.assert_true((v->>'eligible')::boolean and v->>'submerchantId'=sm1::text,'S3 t1 eligible');
  v:=public.t154_submerchant_eligibility('sandbox',t2);
  perform pg_temp.assert_true(not (v->>'eligible')::boolean and v->>'reason'='not_registered','S3 t2 not registered');
  v:=public.t154_submerchant_eligibility('live',t1);
  perform pg_temp.assert_true(v->>'reason'='runtime_mismatch','S3 env mismatch');
  v:=public.t154_submerchant_eligibility('sandbox',tin);
  perform pg_temp.assert_true(v->>'reason'='technician_inactive','S3 inactive');
  sm2:=(public.t154_submerchant_reserve('sandbox','technician',t2,'PRIVATE_COMPANY')->>'id')::uuid;
  v:=public.t154_submerchant_eligibility('sandbox',t2);
  perform pg_temp.assert_true(v->>'reason'='status_draft','S3 draft not eligible');
  perform pg_temp.assert_true(public.t154_submerchant_get('sandbox','technician',t2)->>'submerchantType'='PRIVATE_COMPANY','S3 get');
  perform pg_temp.assert_true(public.t154_submerchant_get('sandbox','technician',cust) is null,'S3 get missing');

  -- A3-S4 platform row: separate, one per environment, never a payout target ----------------------------------
  perform pg_temp.assert_true(not public.t154_platform_submerchant_ready('sandbox'),'S4 platform not ready');
  v:=public.t154_submerchant_reserve('sandbox','platform',null,'PRIVATE_COMPANY');
  plat:=(v->>'id')::uuid;
  perform pg_temp.assert_true(v->>'externalId'='hp-platform-sandbox' and v->>'userId' is null,'S4 platform reserve');
  perform public.t154_submerchant_mark_submitted(plat,1,null,null);
  perform public.t154_submerchant_activate(plat,2,'sm-a3-key-platform','op-a3-platform-1');
  perform pg_temp.assert_true(public.t154_platform_submerchant_ready('sandbox'),'S4 platform ready');
  perform pg_temp.assert_true(public.t154_submerchant_get('sandbox','platform',null)->>'id'=plat::text,'S4 platform get');

  -- A3-S5 payout target eligibility guard ---------------------------------------------------------------------
  insert into public.finance_payment_items(intent_id,service_request_id,environment,payment_id,payment_transaction_id,
    item_price_minor,initial_submerchant_id,initial_submerchant_price_minor,provider_transaction_status)
    values(i1,r1,'sandbox','p-a3','ptx-a3',10000,plat,0,1) returning id into item;
  update public.finance_payment_items set paid_price_minor=10000 where id=item;
  -- platform target refused (A1 scope guard and/or A3 eligibility guard)
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,10000,7000,3000,7000,1)$q$,item,f1,j1,t1,plat),'scope mismatch|not eligible');
  -- t1 temporarily needs_update -> not eligible
  v:=public.t154_submerchant_set_status(sm1,rev,'needs_update'); rev:=(v->>'revision')::int;
  perform pg_temp.assert_true(public.t154_submerchant_eligibility('sandbox',t1)->>'reason'='status_needs_update','S5 needs_update');
  perform pg_temp.expect_error(format($q$insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(%L,%L,%L,%L,%L,1,10000,7000,3000,7000,1)$q$,item,f1,j1,t1,sm1),'not eligible');
  -- resubmit + re-verify -> eligible again; key must stay the same
  v:=public.t154_submerchant_mark_submitted(sm1,rev,'2315','0098'); rev:=(v->>'revision')::int;
  v:=public.t154_submerchant_activate(sm1,rev,'sm-a3-key-t1','op-a3-activate-2'); rev:=(v->>'revision')::int;
  insert into public.finance_payout_assignments(item_id,finalization_id,job_id,technician_id,
    target_submerchant_id,policy_version,paid_minor,technician_minor,platform_minor,submerchant_price_minor,assignment_revision)
    values(item,f1,j1,t1,sm1,1,10000,7000,3000,7000,1) returning id into asg;
  -- disable target -> the assignment can no longer move to updating
  v:=public.t154_submerchant_set_status(sm1,rev,'disabled'); rev:=(v->>'revision')::int;
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='updating' where id=%L$q$,asg),'not eligible');
  perform pg_temp.assert_true(public.t154_submerchant_eligibility('sandbox',t1)->>'reason'='status_disabled','S5 disabled');
  -- disabled -> needs_update -> submitted -> active
  v:=public.t154_submerchant_set_status(sm1,rev,'needs_update'); rev:=(v->>'revision')::int;
  v:=public.t154_submerchant_mark_submitted(sm1,rev,'2315','0098'); rev:=(v->>'revision')::int;
  v:=public.t154_submerchant_activate(sm1,rev,'sm-a3-key-t1','op-a3-activate-3'); rev:=(v->>'revision')::int;
  update public.finance_payout_assignments set state='updating' where id=asg;
  perform pg_temp.assert_true((select state from public.finance_payout_assignments where id=asg)='updating','S5 updating allowed');
  -- the technician account is deactivated -> no further approval step
  update public.finance_payout_assignments set state='updated' where id=asg;
  set local session_replication_role=replica;
  update public.users set is_active=false where id=t1;
  set local session_replication_role=origin;
  perform pg_temp.expect_error(format($q$update public.finance_payout_assignments set state='updating' where id=%L$q$,asg),'not eligible');
  perform pg_temp.assert_true(public.t154_submerchant_eligibility('sandbox',t1)->>'reason'='technician_inactive','S5 inactive');

  -- A3-S6 privileges ------------------------------------------------------------------------------------------
  perform pg_temp.assert_true(not has_table_privilege(x.role,'public.finance_submerchants',p),'S6 table '||x.role||' '||p)
    from unnest(array['anon','authenticated','service_role']) x(role), unnest(array['INSERT','UPDATE','DELETE']) p;
  perform pg_temp.assert_true(not has_function_privilege(x.role,f,'EXECUTE'),'S6 '||x.role||' '||f)
    from unnest(array['anon','authenticated']) x(role),
         unnest(array['public.t154_submerchant_reserve(text,text,uuid,text)','public.t154_submerchant_mark_submitted(uuid,integer,text,text)',
           'public.t154_submerchant_record_key(uuid,integer,text)','public.t154_submerchant_activate(uuid,integer,text,text)',
           'public.t154_submerchant_release(uuid,integer)','public.t154_submerchant_set_status(uuid,integer,text)','public.t154_submerchant_get(text,text,uuid)',
           'public.t154_submerchant_eligibility(text,uuid)','public.t154_platform_submerchant_ready(text)']) f;
  perform pg_temp.assert_true(has_function_privilege('service_role',f,'EXECUTE'),'S6 service_role '||f)
    from unnest(array['public.t154_submerchant_reserve(text,text,uuid,text)','public.t154_submerchant_activate(uuid,integer,text,text)',
           'public.t154_submerchant_eligibility(text,uuid)']) f;
  perform pg_temp.assert_true(not has_function_privilege(x.role,f,'EXECUTE'),'S6 internal '||x.role||' '||f)
    from unnest(array['anon','authenticated','service_role']) x(role),
         unnest(array['public.t154_guard_submerchant_status()','public.t154_guard_payout_target_eligible()',
           'public.t154_submerchant_runtime_check(text)','public.t154_submerchant_json(public.finance_submerchants)']) f;
  perform pg_temp.assert_true(not exists(select 1 from pg_proc p where p.pronamespace='public'::regnamespace
    and p.proname like 't154_%' and p.prosecdef and not coalesce(p.proconfig,'{}')::text[] @> array['search_path=""']),
    'S6 search_path pinned');
  -- no raw personal data column exists on the table
  perform pg_temp.assert_true(not exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='finance_submerchants' and column_name ~ '(^iban$|identity_number|tax_number|tckn|vkn|email|phone|gsm|address)'),
    'S6 no raw PII columns');
end $$;

-- A3-S7 service_role can drive the writers through PostgREST-equivalent role switching ------------------------
set local role service_role;
do $$ declare v jsonb; begin
  v:=public.t154_submerchant_eligibility('sandbox','15430000-0000-4000-8000-000000000003');
  if v->>'reason'<>'status_draft' then raise exception 'ASSERT: S7 service_role eligibility %',v; end if;
  begin
    update public.finance_submerchants set status='disabled' where role='technician';
    raise exception 'ASSERT: S7 service_role direct update must fail';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'T154_A3_INTEGRATION|PASS';
rollback;
