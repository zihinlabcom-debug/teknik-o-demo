-- T154 G1 / E13 — daily reconciliation: detects, opens issues idempotently, never moves money. Disposable replica ONLY.
\set ON_ERROR_STOP on
select set_config('t154.disposable',:'t154_disposable',false);
do $$ begin
  if current_setting('t154.disposable')<>'network-none-replica' or inet_server_addr() is not null
  then raise exception 'refusing: not a disposable network-less replica'; end if;
end $$;
begin;
create function pg_temp.ok(b boolean,m text)returns void language plpgsql as $$begin if not coalesce(b,false) then raise exception 'E13 FAIL: %',m; end if; raise notice 'E13 OK: %',m; end$$;
create function pg_temp.err(q text)returns text language plpgsql as $$begin execute q; return null; exception when others then return sqlerrm; end$$;
set local session_replication_role=replica;
insert into auth.users(id) values('16130000-0000-4000-8000-000000000001');
insert into public.users(id,name,role,is_active,is_test) values('16130000-0000-4000-8000-000000000001','E13 synthetic customer','customer',true,true);
insert into public.service_requests(id,customer_id) select ('16130000-0000-4000-8000-00000000010'||g)::uuid,'16130000-0000-4000-8000-000000000001' from generate_series(1,4) g;
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,status,currency,amount,authorized_amount,captured_amount,creation_idempotency_key) values
 ('16130000-0000-4000-8000-000000000201','16130000-0000-4000-8000-000000000101',gen_random_uuid(),'16130000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',100,100,100,'e13-fixture-intent-1'),
 ('16130000-0000-4000-8000-000000000202','16130000-0000-4000-8000-000000000102',gen_random_uuid(),'16130000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',100,100,100,'e13-fixture-intent-2'),
 ('16130000-0000-4000-8000-000000000203','16130000-0000-4000-8000-000000000103',gen_random_uuid(),'16130000-0000-4000-8000-000000000001','iyzico','sandbox','initial','captured','TRY',50,50,50,'e13-fixture-intent-3'),
 ('16130000-0000-4000-8000-000000000204','16130000-0000-4000-8000-000000000104',gen_random_uuid(),'16130000-0000-4000-8000-000000000001','iyzico','sandbox','initial','authorized','TRY',70,70,0,'e13-fixture-intent-4');
insert into public.finance_transactions(id,intent_id,service_request_id,operation,status,amount,currency,idempotency_key) values
 ('16130000-0000-4000-8000-000000000301','16130000-0000-4000-8000-000000000201','16130000-0000-4000-8000-000000000101','capture','succeeded',100,'TRY','e13-fixture-tx-1'),
 ('16130000-0000-4000-8000-000000000302','16130000-0000-4000-8000-000000000202','16130000-0000-4000-8000-000000000102','capture','succeeded',90,'TRY','e13-fixture-tx-2'),
 ('16130000-0000-4000-8000-000000000303','16130000-0000-4000-8000-000000000203','16130000-0000-4000-8000-000000000103','capture','succeeded',50,'TRY','e13-fixture-tx-3');
insert into public.finance_ledger_entries(transaction_id,intent_id,service_request_id,account,direction,amount,currency) values
 ('16130000-0000-4000-8000-000000000301','16130000-0000-4000-8000-000000000201','16130000-0000-4000-8000-000000000101','provider_clearing','debit',100,'TRY'),
 ('16130000-0000-4000-8000-000000000301','16130000-0000-4000-8000-000000000201','16130000-0000-4000-8000-000000000101','service_settlement','credit',100,'TRY'),
 ('16130000-0000-4000-8000-000000000302','16130000-0000-4000-8000-000000000202','16130000-0000-4000-8000-000000000102','provider_clearing','debit',90,'TRY'),
 ('16130000-0000-4000-8000-000000000302','16130000-0000-4000-8000-000000000202','16130000-0000-4000-8000-000000000102','service_settlement','credit',90,'TRY');
insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,signature_verified,retryable,lease_expires_at,created_at,basket_id,job_id) values
 ('16130000-0000-4000-8000-000000000201','16130000-0000-4000-8000-000000000101','16130000-0000-4000-8000-000000000001','iyzico','sandbox','capture','e13-op-1','e13:capture:1','e13-conv-1',repeat('a',64),'succeeded',100,'TRY','p1',true,false,clock_timestamp(),clock_timestamp(),'e13-basket',gen_random_uuid()),
 ('16130000-0000-4000-8000-000000000202','16130000-0000-4000-8000-000000000102','16130000-0000-4000-8000-000000000001','iyzico','sandbox','capture','e13-op-2','e13:capture:2','e13-conv-2',repeat('a',64),'succeeded',90,'TRY','p2',true,false,clock_timestamp(),clock_timestamp(),'e13-basket',gen_random_uuid()),
 ('16130000-0000-4000-8000-000000000203','16130000-0000-4000-8000-000000000103','16130000-0000-4000-8000-000000000001','iyzico','sandbox','capture','e13-op-3','e13:capture:3','e13-conv-3',repeat('a',64),'succeeded',50,'TRY','p3',true,false,clock_timestamp(),clock_timestamp(),'e13-basket',gen_random_uuid()),
 ('16130000-0000-4000-8000-000000000204','16130000-0000-4000-8000-000000000104','16130000-0000-4000-8000-000000000001','iyzico','sandbox','authorize','e13-op-4','e13:authorize:4','e13-conv-4',repeat('a',64),'unknown',70,'TRY','p4',false,true,clock_timestamp(),clock_timestamp()-interval '2 hours','e13-basket',gen_random_uuid());
set local session_replication_role=origin;
create temp table e13_before as select (select count(*) from public.finance_transactions) tx,(select count(*) from public.finance_iyzico_operations) ops,
  (select count(*) from public.finance_ledger_entries) led,(select md5(string_agg(id||status||captured_amount||refunded_amount,',' order by id)) from public.finance_payment_intents) intents;

select pg_temp.ok(pg_temp.err($q$select public.t154_daily_reconciliation(current_date+1)$q$) ~ 'day invalid','E13-0 future day refused');
create temp table e13_r1 as select public.t154_daily_reconciliation(current_date,
  '[{"paymentId":"p1","operation":"capture","amountMinor":10000},{"paymentId":"p2","operation":"capture","amountMinor":9500},
    {"paymentId":"p9","operation":"capture","amountMinor":500}]'::jsonb) s;
select pg_temp.ok((select (s->'byCode'->>'e13_intent_total_mismatch')::int=1 from e13_r1),'E13-1 intent total vs transactions mismatch found');
select pg_temp.ok((select (s->'byCode'->>'e13_ledger_missing')::int=1 from e13_r1),'E13-2 missing ledger found');
select pg_temp.ok((select (s->'byCode'->>'e13_provider_uncertain')::int=1 from e13_r1),'E13-3 uncertain provider op reported, not retried');
select pg_temp.ok((select (s->'byCode'->>'e13_provider_amount_mismatch')::int=1 from e13_r1),'E13-4 provider amount mismatch found');
select pg_temp.ok((select (s->'byCode'->>'e13_provider_record_unknown_locally')::int=1 from e13_r1),'E13-5 provider record unknown locally reported');
select pg_temp.ok((select (s->'byCode'->>'e13_local_record_missing_at_provider')::int=1 from e13_r1),'E13-6 local record missing at provider found');
select pg_temp.ok((select (s->>'issuesOpened')::int=5 and (s->>'moneyMoved')::boolean=false from e13_r1),'E13-7 five issues opened, no money moved');
select pg_temp.ok(not exists(select 1 from public.finance_reconciliation_issues where intent_id='16130000-0000-4000-8000-000000000201'),'E13-8 consistent intent stays clean');
create temp table e13_r2 as select public.t154_daily_reconciliation(current_date,
  '[{"paymentId":"p1","operation":"capture","amountMinor":10000},{"paymentId":"p2","operation":"capture","amountMinor":9500},
    {"paymentId":"p9","operation":"capture","amountMinor":500}]'::jsonb) s;
select pg_temp.ok((select (s->>'issuesOpened')::int=0 from e13_r2) and (select count(*)=5 from public.finance_reconciliation_issues where status='open')
  and (select count(*)=1 from public.finance_reconciliation_runs),'E13-9 rerun is idempotent (no duplicate issues, one daily report)');
select pg_temp.ok((select tx=(select count(*) from public.finance_transactions) and ops=(select count(*) from public.finance_iyzico_operations)
  and led=(select count(*) from public.finance_ledger_entries)
  and intents=(select md5(string_agg(id||status||captured_amount||refunded_amount,',' order by id)) from public.finance_payment_intents) from e13_before),
  'E13-10 no transaction, provider operation, ledger line or intent changed');
create temp table e13_r3 as select public.t154_daily_reconciliation(current_date) s;
select pg_temp.ok((select (s->>'providerReportSupplied')::boolean=false and s->'byCode' ? 'e13_intent_total_mismatch'
  and not (s->'byCode' ? 'e13_local_record_missing_at_provider') from e13_r3),'E13-11 without provider report only local checks run');
select pg_temp.ok(pg_temp.err($q$select public.t154_daily_reconciliation(current_date,'[{"paymentId":"p1"}]')$q$) ~ 'row invalid','E13-12 malformed provider row refused');
select pg_temp.ok(not has_function_privilege('authenticated','public.t154_daily_reconciliation(date,jsonb)','EXECUTE')
  and not has_table_privilege('authenticated','public.finance_reconciliation_runs','SELECT')
  and (select relrowsecurity from pg_class where oid='public.finance_reconciliation_runs'::regclass),'E13-13 client roles have no access, RLS on');
select pg_temp.ok(to_regclass('cron.job') is null or not exists(select 1 from cron.job where command ilike '%reconciliation%'),'E13-14 no scheduler installed');
select 'T154_G1_E13_INTEGRATION|PASS' as result;
rollback;
