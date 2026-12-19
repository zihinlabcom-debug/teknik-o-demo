// T154: a 'g8_free_cancellation_review' finding closes on the minute tick only after its free cancel is verified.
// Every scenario runs inside one transaction with migration 20261223260000 and rolls back. Never targets a hosted database.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.match(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),/^none (t154-kalan:snap|t154-g1-base:tmp)$/);
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const mig=readFileSync('supabase/migrations/20261223260000_t154_close_fulfilled_free_cancel_review.sql','utf8');
const rb=readFileSync('supabase/rollbacks/20261223260000_t154_close_fulfilled_free_cancel_review.sql','utf8');
const C='15460000-0000-4000-8000-000000000001',R='15460000-0000-4000-8000-000000000110',I='15460000-0000-4000-8000-000000000210',F='15460000-0000-4000-8000-000000000410';
const R2='15460000-0000-4000-8000-000000000120',I2='15460000-0000-4000-8000-000000000220';
// cancelState: state of the cancel operation; finState: finalization state; intentStatus for R.
const fixture=({cancelState='report_verified',finState='verified',intentStatus='voided',job=null}={})=>`
do $$ begin
 set local session_replication_role=replica;
 insert into public.service_requests(id,customer_id) values('${R}','${C}'),('${R2}','${C}');
 insert into public.service_quotes(id,service_request_id,version,status,subtotal,total_amount,accepted_at) values
  ('15460000-0000-4000-8000-000000000510','${R}',1,'accepted',1322.50,1322.50,clock_timestamp()),
  ('15460000-0000-4000-8000-000000000520','${R2}',1,'accepted',1322.50,1322.50,clock_timestamp());
 insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,status,currency,amount,
  authorized_amount,provider_reference,creation_idempotency_key) values
  ('${I}','${R}','15460000-0000-4000-8000-000000000510','${C}','iyzico','sandbox','initial','${intentStatus}','TRY',1322.50,1322.50,'pay-r1','t154-review-1'),
  ('${I2}','${R2}','15460000-0000-4000-8000-000000000520','${C}','iyzico','sandbox','initial','authorized','TRY',1322.50,1322.50,'pay-r2','t154-review-2');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
  business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,provider_phase,payment_id,signature_verified,retryable,lease_expires_at,error_code,created_at) values
 ('${I}','${R}','${C}','iyzico','sandbox','authorize','hp-authorize-r1','rv:authorize:r1','conv-auth-r1',repeat('a',64),'succeeded',1322.50,'TRY','${R}','PRE_AUTH','pay-r1',true,false,clock_timestamp(),null,clock_timestamp()-interval '2 hours'),
 ('${I}','${R}','${C}','iyzico','sandbox','cancel','hp-cancel-r1','rv:cancel:r1','conv-cancel-r1',repeat('b',64),'${cancelState}',1322.50,'TRY',null,null,'pay-r1',${cancelState==='succeeded'},false,clock_timestamp(),'unsigned_cancel_response',clock_timestamp()-interval '1 hour'),
 ('${I2}','${R2}','${C}','iyzico','sandbox','authorize','hp-authorize-r2','rv:authorize:r2','conv-auth-r2',repeat('c',64),'succeeded',1322.50,'TRY','${R2}','PRE_AUTH','pay-r2',true,false,clock_timestamp(),null,clock_timestamp()-interval '2 hours');
 insert into public.t100_finalizations(id,service_request_id,source,action,amount,intent_id,state,provider_operation_id,verified_at)
  values('${F}','${R}','customer_cancel','cancel',0,'${I}','${finState}','hp-cancel-r1',case when '${finState}'='verified' then clock_timestamp() end);
 ${job?`insert into public.service_jobs(id,service_request_id,technician_id,status,created_at) values(gen_random_uuid(),'${R}','15460000-0000-4000-8000-000000000002','${job}',clock_timestamp());`:''}
 insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail) values
  ('${R}','${I}','g8_free_cancellation_review','{}'),
  ('${R}','${I}','iyzico_amount_mismatch','{"keep":true}'),
  ('${R2}','${I2}','g8_free_cancellation_review','{}');
 set local session_replication_role=origin;
end $$;
create function pg_temp.money() returns text language sql as $f$ select md5(concat_ws('|',
 (select count(*) from finance_transactions),(select count(*) from finance_ledger_entries),(select count(*) from finance_iyzico_operations),
 (select count(*) from finance_marketplace_operations),(select count(*) from t154_test_inbox),(select count(*) from finance_reconciliation_issues),
 (select string_agg(status,',' order by id) from finance_payment_intents)))$f$;
create function pg_temp.st(p_req uuid,p_code text) returns text language sql as $f$
 select status from finance_reconciliation_issues where service_request_id=p_req and code=p_code$f$;
`;
const sc=(name,body,opts)=>{sql('begin;'+base+'end $$;'+mig+fixture(opts)+`do $$ declare n int; s0 text; d jsonb; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};

sc('verified free cancel closes only its review, once, with evidence and no money effect',`
 s0:=pg_temp.money();
 n:=t100_private.t154_close_fulfilled_free_cancel_reviews();
 perform pg_temp.assert_true(n=1,'one closed: '||n);
 select detail into d from finance_reconciliation_issues where service_request_id='${R}' and code='g8_free_cancellation_review';
 perform pg_temp.assert_true(pg_temp.st('${R}','g8_free_cancellation_review')='resolved','resolved');
 perform pg_temp.assert_true(d->>'resolvedBy'='t154_free_cancel_verified' and d->>'finalizationId'='${F}' and d->>'cancelOperationId'='hp-cancel-r1'
   and d->>'cancelEvidence'='provider_report_dual_unsigned' and d->>'finalizationSource'='customer_cancel' and d ? 'verifiedAt','evidence '||d::text);
 perform pg_temp.assert_true((select resolved_at is not null from finance_reconciliation_issues where service_request_id='${R}' and code='g8_free_cancellation_review'),'time');
 perform pg_temp.assert_true(pg_temp.st('${R}','iyzico_amount_mismatch')='open','other finding of the same order untouched');
 perform pg_temp.assert_true(pg_temp.st('${R2}','g8_free_cancellation_review')='open','order without finalization stays open');
 perform pg_temp.assert_true((select count(*)=3 from finance_reconciliation_issues where service_request_id in ('${R}','${R2}')),'no row deleted or added');
 d:=(select detail||jsonb_build_object('t',resolved_at) from finance_reconciliation_issues where service_request_id='${R}' and code='g8_free_cancellation_review');
 n:=t100_private.t154_close_fulfilled_free_cancel_reviews();
 perform pg_temp.assert_true(n=0,'replay closes nothing');
 perform pg_temp.assert_true((select detail||jsonb_build_object('t',resolved_at) from finance_reconciliation_issues where service_request_id='${R}' and code='g8_free_cancellation_review')=d,'replay changes nothing');
 perform pg_temp.assert_true(pg_temp.money()=s0,'no provider op, money, ledger, inbox or other finding change');`);

sc('signed succeeded cancel is evidence too',`
 perform pg_temp.assert_true(t100_private.t154_close_fulfilled_free_cancel_reviews()=1,'closed');
 perform pg_temp.assert_true((select detail->>'cancelEvidence'='signed_response' from finance_reconciliation_issues where service_request_id='${R}' and code='g8_free_cancellation_review'),'signed');`,
 {cancelState:'succeeded'});

for(const [name,opts] of [
 ['cancel finalization not verified (unknown) keeps the review open',{cancelState:'unknown',finState:'unknown',intentStatus:'requires_review'}],
 ['verified finalization with an uncertain cancel operation keeps the review open',{cancelState:'unknown'}],
 ['intent not voided keeps the review open',{intentStatus:'requires_review'}],
 ['a live job keeps the review open',{job:'assigned'}],
]) sc(name,`
 s0:=pg_temp.money();
 perform pg_temp.assert_true(t100_private.t154_close_fulfilled_free_cancel_reviews()=0,'nothing closed');
 perform pg_temp.assert_true(pg_temp.st('${R}','g8_free_cancellation_review')='open' and pg_temp.st('${R2}','g8_free_cancellation_review')='open','both open');
 perform pg_temp.assert_true(pg_temp.money()=s0,'unchanged');`,opts);

sc('the minute tick runs the close after g8_dispatch',`
 perform pg_temp.assert_true((select position('perform t100_private.g8_dispatch();
 perform t100_private.t154_close_fulfilled_free_cancel_reviews();' in pg_get_functiondef('public.t154_test_watch()'::regprocedure))>0),'wired after g8_dispatch');
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 if public.t154_payout_runtime_ready() then
  perform public.t154_test_watch();
  perform pg_temp.assert_true(pg_temp.st('${R}','g8_free_cancellation_review')='resolved' and pg_temp.st('${R2}','g8_free_cancellation_review')='open','tick closed only the fulfilled one');
  raise notice 'tick executed';
 else raise notice 'runtime not ready in replica: tick wiring asserted, close asserted directly'; end if;`);

sql(`begin;
do $$ begin if md5(pg_get_functiondef('public.t154_test_watch()'::regprocedure))<>'7aee2b1e4c19dfcfbd2a6153845743ad' then raise exception 'unexpected start'; end if; end $$;
${mig}
${rb}
do $$ begin
 if md5(pg_get_functiondef('public.t154_test_watch()'::regprocedure))<>'7aee2b1e4c19dfcfbd2a6153845743ad' then raise exception 'rollback did not restore t154_test_watch'; end if;
 if to_regprocedure('t100_private.t154_close_fulfilled_free_cancel_reviews()') is not null then raise exception 'function left'; end if;
end $$;
${mig}
do $$ begin
 if to_regprocedure('t100_private.t154_close_fulfilled_free_cancel_reviews()') is null then raise exception 'reapply failed'; end if;
 if (select proowner::regrole::text from pg_proc where oid='t100_private.t154_close_fulfilled_free_cancel_reviews()'::regprocedure)<>'postgres' then raise exception 'owner'; end if;
 if has_function_privilege('service_role','t100_private.t154_close_fulfilled_free_cancel_reviews()','execute')
  or has_function_privilege('authenticated','t100_private.t154_close_fulfilled_free_cancel_reviews()','execute') then raise exception 'acl'; end if;
end $$;
rollback;`);console.log('apply, rollback, reapply PASS');
console.log('ALL PASS');
