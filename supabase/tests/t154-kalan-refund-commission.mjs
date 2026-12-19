// T154 kalan işler §5: reported refund commissions are stored exactly, once, matched to our own settled refunds,
// never above the original deduction, never as a fixed-fee refund. Every scenario rolls back.
// iyzico echoes our conversation id as refundConversationId; the report field operationId carries it (20261223250000).
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.match(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),/^none (t154-kalan:snap|t154-g1-base:tmp)$/);
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const R='15450000-0000-4000-8000-000000000120',I='15450000-0000-4000-8000-000000000220',Q='15450000-0000-4000-8000-000000000520';
const fixture=`
do $$ begin
 set local session_replication_role=replica;
 insert into public.service_requests(id,customer_id) values('${R}','15450000-0000-4000-8000-000000000001');
 insert into public.service_quotes(id,service_request_id,version,status,subtotal,total_amount,accepted_at) values('${Q}','${R}',1,'accepted',2645,2645,clock_timestamp());
 insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,status,currency,amount,
  authorized_amount,captured_amount,refunded_amount,provider_reference,creation_idempotency_key) values('${I}','${R}','${Q}','15450000-0000-4000-8000-000000000001',
  'iyzico','sandbox','initial','refunded','TRY',2645,2645,2645,2645,'39440455','t154-kalan-commission');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
  business_operation_key,conversation_id,fingerprint,state,amount,currency,payment_id,payment_transaction_id,signature_verified,retryable,lease_expires_at,created_at) values
 ('${I}','${R}','15450000-0000-4000-8000-000000000001','iyzico','sandbox','refund','hp-refund-aaaaaaaa','kalan:refund:a','conv-refund-a1',repeat('e',64),'succeeded',500,'TRY','39440455','41408712',true,false,clock_timestamp(),clock_timestamp()-interval '2 hours'),
 ('${I}','${R}','15450000-0000-4000-8000-000000000001','iyzico','sandbox','refund','hp-refund-bbbbbbbb','kalan:refund:b','conv-refund-b1',repeat('f',64),'succeeded',2145,'TRY','39440455','41408712',true,false,clock_timestamp(),clock_timestamp()-interval '1 hour');
 update public.users set is_test=true where id='15450000-0000-4000-8000-000000000001';
 set local session_replication_role=origin;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
end $$;
create function pg_temp.rep(a_rate text default '17.4499999977664',b_rate text default '74.8605000022336',b_fixed text default null,
 b_op text default 'conv-refund-b1',b_minor text default '214500',initial text default '92.3105') returns jsonb language sql as $f$
 select jsonb_build_object('paymentId','39440455','paymentTransactionId','41408712','initialRate',initial,'initialFixed','0.25',
  'refunds',jsonb_build_array(
   jsonb_build_object('operationId','conv-refund-a1','refundTxId','3808833','amountMinor','50000','rate',a_rate,'fixed',null,'status','1','currency','TRY'),
   jsonb_build_object('operationId',b_op,'refundTxId','3808840','amountMinor',b_minor,'rate',b_rate,'fixed',b_fixed,'status','1','currency','TRY')))$f$;
create function pg_temp.snap() returns text language sql as $f$ select md5(concat_ws('|',(select count(*) from finance_transactions),
 (select count(*) from finance_ledger_entries),(select count(*) from t154_marketplace_adjustments),(select count(*) from finance_reconciliation_issues),
 (select string_agg(refund_operation_id||rate_raw,',' order by refund_operation_id) from t100_private.g13_refund_commission)))$f$;
`;
const sc=(name,body)=>{sql('begin;'+base+'end $$;'+fixture+`do $$ declare r jsonb; s0 text; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};

sc('due lists the intent once an hour',`
 r:=public.t154_refund_commission_due(1);
 perform pg_temp.assert_true(jsonb_array_length(r)=1 and r->0->>'intentId'='${I}' and r->0->>'paymentId'='39440455' and r->0->>'paymentTransactionId'='41408712','due');
 perform pg_temp.assert_true(jsonb_array_length(public.t154_refund_commission_due(1))=0,'claimed for an hour');`);

sc('exact sub-kuruş values stored once; ledger untouched; summary; replay adds nothing',`
 s0:=md5(concat_ws('|',(select count(*) from finance_transactions),(select count(*) from finance_ledger_entries),(select count(*) from t154_marketplace_adjustments)));
 r:=public.t154_record_refund_commissions('${I}',pg_temp.rep());
 perform pg_temp.assert_true((r->>'recorded')::int=2 and (r->>'existing')::int=0,'recorded');
 perform pg_temp.assert_true((select rate_raw='17.4499999977664' and rate=17.4499999977664 and not fixed_fee_refunded and settlement_state='reported'
   and evidence_level='provider_report_unsigned' from t100_private.g13_refund_commission where refund_operation_id='hp-refund-aaaaaaaa'),'exact');
 perform pg_temp.assert_true(not exists(select from t100_private.g13_refund_commission where refund_operation_id like 'conv-%'),'stored under our operation id');
 r:=public.t154_refund_commission_summary('${I}');
 perform pg_temp.assert_true(r->>'reportedReturnedRate'='92.3105000000000' and (r->>'netRateCost')::numeric=0 and (r->>'netCost')::numeric=0.25
   and r->>'fixedFeeRefunded'='false','summary');
 perform pg_temp.assert_true(s0=md5(concat_ws('|',(select count(*) from finance_transactions),(select count(*) from finance_ledger_entries),(select count(*) from t154_marketplace_adjustments))),'no accounting row');
 s0:=pg_temp.snap();
 r:=public.t154_record_refund_commissions('${I}',pg_temp.rep());
 perform pg_temp.assert_true((r->>'recorded')::int=0 and (r->>'existing')::int=2 and pg_temp.snap()=s0,'replay');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep('17.44')),'T154 refund commission changed');
 perform pg_temp.assert_true(jsonb_array_length(public.t154_refund_commission_due(1))=0,'not due after recording');`);

sc('refusals: over the deduction, fixed-fee refund, unmatched refund, wrong amount, bad decimal, unsettled refund',`
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep('17.45','74.8605000022336')),'T154 refunded commission exceeds the deduction');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep(b_fixed:='0.25')),'T154 fixed fee refund reported');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep(b_op:='hp-refund-xxxxxxxx')),'T154 refund commission unmatched');
 -- Our operation id is not what iyzico echoes; only the conversation id matches.
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep(b_op:='hp-refund-bbbbbbbb')),'T154 refund commission unmatched');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep(b_minor:='214400')),'T154 refund commission unmatched');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep('-1')),'T154 refund commission row');
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep('1e2')),'T154 refund commission row');
 set local session_replication_role=replica;
 update finance_iyzico_operations set state='unknown',signature_verified=false where operation_id='hp-refund-bbbbbbbb';
 set local session_replication_role=origin;
 perform pg_temp.expect_error(format('select public.t154_record_refund_commissions(%L,%L)','${I}',pg_temp.rep()),'T154 refund commission unmatched');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'nothing stored');`);

sc('privileges: client roles cannot call, service_role cannot read the store',`
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public.t154_record_refund_commissions(uuid,jsonb)','execute'),'auth');
 perform pg_temp.assert_true(not has_function_privilege('anon','public.t154_refund_commission_due(integer)','execute'),'anon');
 perform pg_temp.assert_true(has_function_privilege('service_role','public.t154_record_refund_commissions(uuid,jsonb)','execute'),'service');
 perform pg_temp.assert_true(not has_table_privilege('service_role','t100_private.g13_refund_commission','select'),'store private');`);
console.log('ALL PASS');
