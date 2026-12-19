// T154 kalan işler §4: a customer's free cancel whose unsigned cancel answer is matched by both Sandbox reports closes
// once, through the same narrow path as a system cancel. Every scenario rolls back. Never targets a hosted database.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.match(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),/^none (t154-kalan:snap|t154-g1-base:tmp)$/);
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const R='15450000-0000-4000-8000-000000000110',I='15450000-0000-4000-8000-000000000210',F='15450000-0000-4000-8000-000000000410';
const fixture=(source='customer_cancel',amount='0',issueTx='5829124',finding=true)=>`
do $$ begin
 set local session_replication_role=replica;
 insert into public.service_requests(id,customer_id) values('${R}','15450000-0000-4000-8000-000000000001');
 insert into public.service_quotes(id,service_request_id,version,status,subtotal,total_amount,accepted_at) values('15450000-0000-4000-8000-000000000510','${R}',1,'accepted',1322.50,1322.50,clock_timestamp());
 insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,status,currency,amount,
  authorized_amount,provider_reference,creation_idempotency_key) values('${I}','${R}','15450000-0000-4000-8000-000000000510','15450000-0000-4000-8000-000000000001',
  'iyzico','sandbox','initial','requires_review','TRY',1322.50,1322.50,'pay-c1','t154-kalan-cancel');
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
  business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,provider_phase,signature_verified,retryable,lease_expires_at,error_code,created_at) values
 ('${I}','${R}','15450000-0000-4000-8000-000000000001','iyzico','sandbox','authorize','hp-authorize-c1','kalan:authorize:c1','conv-auth-c1',
  repeat('c',64),'succeeded',1322.50,'TRY','${R}','pay-c1','PRE_AUTH',true,false,clock_timestamp(),null,clock_timestamp()-interval '1 hour'),
 ('${I}','${R}','15450000-0000-4000-8000-000000000001','iyzico','sandbox','cancel','hp-cancel-c1','kalan:cancel:c1','conv-cancel-c1',
  repeat('d',64),'unknown',1322.50,'TRY',null,'pay-c1',null,false,false,clock_timestamp(),'unsigned_cancel_response',clock_timestamp()-interval '30 minutes');
 insert into public.t100_finalizations(id,service_request_id,source,action,amount,intent_id,state,provider_operation_id)
 values('${F}','${R}','${source}','cancel',${amount},'${I}','unknown','hp-cancel-c1');
 ${finding?'':'/*'} insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,detail) values('${R}','${I}','g13_provider_without_matching_local',
  jsonb_build_object('day',current_date,'type','CANCEL','transactionId','${issueTx}','paymentId','pay-c1','amountMinor',132250,'currency','TRY')); ${finding?'':'*/'}
 set local session_replication_role=origin;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
end $$;
create function pg_temp.ev(p_refund text default '5829124',p_minor text default '132250',p_conv text default 'conv-cancel-c1') returns jsonb language sql as $f$
 select jsonb_build_object('requestId','${R}','currency','TRY','evidenceLevel','provider_report_dual_unsigned','paymentId','pay-c1',
  'conversationId',p_conv,'refundId',p_refund,'amountMinor',p_minor,'pages','2','transactionDate',(clock_timestamp() at time zone 'Europe/Istanbul')::date::text)$f$;
create function pg_temp.snap() returns text language sql as $f$ select md5(concat_ws('|',(select count(*) from finance_transactions),
 (select status from finance_payment_intents where id='${I}'),(select state from finance_iyzico_operations where operation_id='hp-cancel-c1'),
 (select state from t100_finalizations where id='${F}'),(select string_agg(status,',') from finance_reconciliation_issues where intent_id='${I}')))$f$;
`;
const sc=(name,body,...f)=>{sql('begin;'+base+'end $$;'+fixture(...f)+`do $$ declare r jsonb; s0 text; t text; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};

sc('customer free cancel is claimed and scoped like a system cancel',`
 r:=public.t154_claim_unknown_cancels(1);
 perform pg_temp.assert_true(jsonb_array_length(r)=1 and r->0->>'id'='${F}' and r->0->>'operationId'='hp-cancel-c1','claimed');
 r:=public.t154_cancel_report_scope('${F}');
 perform pg_temp.assert_true(r->>'paymentId'='pay-c1' and r->>'conversationId'='conv-cancel-c1' and (r->>'amountMinor')::bigint=132250
   and r->>'authorizationConversationId'='conv-auth-c1','scope');`);

sc('matched dual report closes once: void, finalization, both findings; replay adds nothing',`
 t:=public.t154_close_reported_cancel('${F}',pg_temp.ev());
 perform pg_temp.assert_true(t='verified','verified');
 perform pg_temp.assert_true((select state='report_verified' and not signature_verified from finance_iyzico_operations where operation_id='hp-cancel-c1'),'unsigned report state');
 perform pg_temp.assert_true((select status='voided' from finance_payment_intents where id='${I}'),'voided');
 perform pg_temp.assert_true((select count(*)=1 from finance_transactions where intent_id='${I}' and operation='void' and amount=1322.50),'one void');
 perform pg_temp.assert_true((select state='verified' from t100_finalizations where id='${F}'),'finalized');
 perform pg_temp.assert_true((select status='resolved' and detail->>'resolvedBy'='t154_cancel_report' and detail->>'refundId'='5829124'
   from finance_reconciliation_issues where intent_id='${I}' and code='g13_provider_without_matching_local'),'finding resolved');
 perform pg_temp.assert_true((select status='cancelled' from service_requests where id='${R}'),'request cancelled');
 s0:=pg_temp.snap();
 perform pg_temp.assert_true(public.t154_close_reported_cancel('${F}',pg_temp.ev())='verified','replay');
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev('5829999')),'report replay mismatch');
 perform pg_temp.assert_true(pg_temp.snap()=s0 and (select count(*)=1 from finance_transactions where intent_id='${I}'),'no second movement');
 perform pg_temp.assert_true(jsonb_array_length(public.t154_claim_unknown_cancels(1))=0,'not claimed again');`);

sc('contradicting reports keep the lock',`
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev('5829124','132200')),'amount or date mismatch');
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev('5829124','132250','conv-other')),'report identity mismatch');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'unchanged');`);

sc('a finding for another provider row stays open',`
 perform pg_temp.assert_true(public.t154_close_reported_cancel('${F}',pg_temp.ev())='verified','closed');
 perform pg_temp.assert_true((select status='open' from finance_reconciliation_issues where intent_id='${I}' and code='g13_provider_without_matching_local'),'other row still open');`,
 'customer_cancel','0','5820000');

sc('a fee-bearing customer cancel is not this path',`
 perform pg_temp.assert_true(jsonb_array_length(public.t154_claim_unknown_cancels(1))=0,'not claimed');
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev()),'T154 cancel scope');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'unchanged');`,'customer_cancel','150');

sc('a job in progress refuses the close',`
 set local session_replication_role=replica;
 insert into service_jobs(id,service_request_id,technician_id,status,created_at) values(gen_random_uuid(),'${R}','15450000-0000-4000-8000-000000000002','in_progress',clock_timestamp());
 set local session_replication_role=origin;
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev()),'cancel operation mismatch');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'unchanged');`);
sc('an old customer cancel without a daily CANCEL finding is never probed or closed',`
 perform pg_temp.assert_true(jsonb_array_length(public.t154_claim_unknown_cancels(1))=0,'not claimed');
 s0:=pg_temp.snap();
 perform pg_temp.expect_error(format('select public.t154_cancel_report_scope(%L)','${F}'),'T154 cancel report scope mismatch');
 perform pg_temp.expect_error(format('select public.t154_close_reported_cancel(%L,%L)','${F}',pg_temp.ev()),'');
 perform pg_temp.assert_true(pg_temp.snap()=s0,'unchanged');`,'customer_cancel','0','5829124',false);
console.log('ALL PASS');
