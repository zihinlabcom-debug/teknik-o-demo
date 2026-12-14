import {execFileSync} from 'node:child_process';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const target='hizmetpey-t151-r2codex';
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',target],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- ---- S6:');
assert.equal(base.length,2);
const checks=`
do $$
declare
 i uuid:='15450000-0000-4000-8000-000000000201';
 admin_id uuid:='15450000-0000-4000-8000-0000000000a1';
 customer uuid:='15450000-0000-4000-8000-000000000001';
 req uuid:='15450000-0000-4000-8000-000000000101';
 claim jsonb; proof jsonb; complaint uuid:=gen_random_uuid(); d uuid; j uuid; a uuid; tech uuid;
begin
 set local session_replication_role=replica;
 insert into auth.users(id) values(admin_id);
 insert into public.service_quotes(id,service_request_id,version,status,subtotal,total_amount,accepted_at)
 select quote_id,service_request_id,1,'accepted',amount,amount,clock_timestamp() from public.finance_payment_intents where id=i;
 insert into public.users(id,name,role,is_active,is_test) values(admin_id,'Synthetic admin','admin',true,true);
 insert into public.service_complaints(id,service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
 values(complaint,req,'15450000-0000-4000-8000-000000000301',customer,'customer','Synthetic refund complaint','under_review','r2-test-complaint');
 set local session_replication_role=origin;
 begin
  set local session_replication_role=replica;
  update public.t100_finalizations set action='cancel',source='customer_cancel' where intent_id=i;
  set local session_replication_role=origin;
  perform t100_private.t154_cancel_cost(i,null,null);
  perform pg_temp.assert_true(exists(select from public.finance_reconciliation_issues where intent_id=i and code='e13_cancel_cost_unverified' and status='open'),'missing cost flagged');
  perform pg_temp.assert_true(not exists(select from public.t154_marketplace_adjustments where kind='provider_cost'),'no estimate');
  perform t100_private.t154_import_day(current_date,'[{"paymentId":"pay-r1","operation":"capture","amountMinor":10000,"feeMinor":240,"reference":"verified-cost-r1"}]','[]');
  perform t100_private.t154_import_day(current_date,'[{"paymentId":"pay-r1","operation":"capture","amountMinor":10000,"feeMinor":240,"reference":"verified-cost-r1"}]','[]');
  perform pg_temp.assert_true((select count(*)=2 and sum(technician_minor)=0 and sum(case when kind='cancel_fee' then total_minor else -total_minor end)=9760 from public.t154_marketplace_adjustments),'B08 net and repeat import');
  raise exception sqlstate 'Z1540';
 exception when sqlstate 'Z1540' then null; end;
 perform pg_temp.expect_error(format('select public.t154_decide_refund(%L,%L,%L,2000,%L)',customer,complaint,i,'Synthetic decision'),'forbidden');
 d:=public.t154_decide_refund(admin_id,complaint,i,2000,'Synthetic decision');
 perform pg_temp.assert_true(t100_private.t154_refund_instruction(admin_id,d)->>'refundKey'=d::text,'manual instruction');
 perform pg_temp.assert_true(public.t154_decide_refund(admin_id,complaint,i,2000,'Synthetic decision')=d,'duplicate');
 perform pg_temp.expect_error(format('select t100_private.t154_book_refund(%L,%L,%L,0,%L,null)',d,t100_private.t154_refund_key(i,d),'transferred',0,'verified-transfer',null),'not verified');
 perform pg_temp.assert_true(not exists(select from public.t154_marketplace_adjustments),'no premature booking');
 claim:=t100_private.t154_claim_reviewed(admin_id,d);
 perform pg_temp.assert_true(claim->>'kind'='claimed','new reserved operation');
 proof:=jsonb_build_object('provider','iyzico','operation','refund','operationId',t100_private.t154_refund_key(i,d),
  'signatureVerified',true,'outcome','succeeded','paymentId','pay-r1','paymentTransactionId','ptx-r1',
  'money',jsonb_build_object('currency','TRY','amount','20.00'));
 perform pg_temp.expect_error(format('select t100_private.t154_apply_reviewed(%L,%L,%L,%L)',d,claim->>'claimToken',t100_private.t154_refund_key(i,d),proof-'signatureVerified'),'proof mismatch');
 perform t100_private.t154_apply_reviewed(d,(claim->>'claimToken')::uuid,t100_private.t154_refund_key(i,d),proof);
 perform pg_temp.expect_error(format('select t100_private.t154_book_refund(%L,%L,%L,0,%L,null)',d,t100_private.t154_refund_key(i,d),'unknown',0,'verified-unknown',null),'unresolved');
 begin
  j:=t100_private.t154_book_refund(d,t100_private.t154_refund_key(i,d),'confirmed_unpaid',0,'unpaid-evidence',5000);
  perform pg_temp.assert_true((select platform_minor=0 and technician_minor=2000 from public.t154_marketplace_adjustments where id=j),'approved but not transferred');
  raise exception sqlstate 'Z1540';
 exception when sqlstate 'Z1540' then null; end;
 perform pg_temp.expect_error(format('select t100_private.t154_book_refund(%L,%L,%L,null,%L,null)',d,t100_private.t154_refund_key(i,d),'transferred','proof-unknown'),'deduction unresolved');
 perform pg_temp.expect_error(format('select t100_private.t154_book_refund(%L,%L,%L,100,%L,null)',d,t100_private.t154_refund_key(i,d),'transferred','proof-deduction'),'deduction unresolved');
 j:=t100_private.t154_book_refund(d,t100_private.t154_refund_key(i,d),'transferred',0,'verified-transfer',null);
 perform pg_temp.assert_true(t100_private.t154_book_refund(d,t100_private.t154_refund_key(i,d),'transferred',0,'verified-transfer',null)=j,'idempotent refund');
 select technician_id into tech from public.t154_marketplace_adjustments where id=j and platform_minor=2000 and technician_minor=0;
 perform pg_temp.assert_true(tech is not null,'platform bears full refund expense');
 perform pg_temp.expect_error(format('delete from public.t154_marketplace_adjustments where id=%L',j),'immutable');
 set local session_replication_role=replica;
 update public.finance_payout_assignments set technician_id=tech,state='approved',approved_at=clock_timestamp()+interval '2 days',block_code=null,
 verified_evidence_operation_id='r2-test-verified',verified_at=clock_timestamp(),approve_operation_id='r2-test-approved',lease_token=null,lease_expires_at=null where id=(select (v->>'assignmentId')::uuid from t154_lease where k='r2') returning id into a;
 set local session_replication_role=origin;
 perform pg_temp.assert_true((select technician_minor=4000 and submerchant_price_minor=4000 from public.finance_payout_assignments where id=a),'next entitlement unchanged');
 perform pg_temp.assert_true((select count(*)=1 from public.t154_marketplace_adjustments),'no second movement');
 perform pg_temp.assert_true(exists(select from public.t154_adjustment_lines where id=j and account='platform_refund_expense' and amount_minor=2000),'expense debit');
 perform pg_temp.assert_true(not exists(select id from public.t154_adjustment_lines group by id having sum(case direction when 'credit' then amount_minor else -amount_minor end)<>0),'journal balanced');
end $$;
rollback;`;
execFileSync('docker',['exec','-i',target,'psql','-X','-q','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica','-U','supabase_admin','-d','postgres'],{input:base[0]+checks,stdio:['pipe','ignore','inherit']});
console.log('R3 journal PASS');
for(const paid of [false,true]){
 const prefix=checks.split(" perform pg_temp.expect_error(format('select t100_private.t154_book_refund(%L,%L,%L,0,%L,null)',d,t100_private.t154_refund_key(i,d),'unknown'")[0];
 assert.ok(prefix.length<checks.length);
 const full=prefix.replaceAll('2000,','10000,').replace("'amount','20.00'","'amount','100.00'");
 const assertion=` j:=t100_private.t154_book_refund(d,t100_private.t154_refund_key(i,d),'${paid?'transferred':'confirmed_unpaid'}',0,'full-evidence',0);
 perform pg_temp.assert_true((select technician_minor=${paid?0:7000} and platform_minor=${paid?10000:3000} from public.t154_marketplace_adjustments where id=j),'full share');
 perform pg_temp.assert_true((select sum(case direction when 'debit' then amount_minor else -amount_minor end)=0 from public.t154_adjustment_lines where id=j),'balanced');
 end $$; rollback;`;
 execFileSync('docker',['exec','-i',target,'psql','-X','-q','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica','-U','supabase_admin','-d','postgres'],{input:base[0]+full+assertion,stdio:['pipe','ignore','inherit']});
 console.log('R3 full refund transferred='+paid+' PASS');
}

// Optional last step on a throwaway clone: commit synthetic rows to make them
// visible to competing sessions. The container must be discarded after this test.
if(process.argv.includes('--race')){
 const args=['exec',target,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres','-c'];
 const sql=async q=>(await promisify(execFile)('docker',[...args,q])).stdout.trim();
 const setup=checks.replace('rollback;','commit;');
 execFileSync('docker',['exec','-i',target,'psql','-X','-q','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica','-U','supabase_admin','-d','postgres'],{input:base[0]+setup,stdio:['pipe','ignore','inherit']});
 const a=await sql("select id from public.finance_payout_assignments where approve_operation_id='r2-test-approved'");
 assert.match(a,/^[a-f0-9-]{36}$/);
 // Second synthetic job, same technician, different intent/item/assignment.
 await sql(`do $$
 declare pa public.finance_payout_assignments; it public.finance_payment_items; pi public.finance_payment_intents;
 begin
  select * into strict pa from public.finance_payout_assignments where approve_operation_id='r2-test-approved';
  select * into strict it from public.finance_payment_items where id=pa.item_id;
  select * into strict pi from public.finance_payment_intents where id=it.intent_id;
  set local session_replication_role=replica;
  pi.id:=gen_random_uuid();pi.service_request_id:=gen_random_uuid();pi.creation_idempotency_key:='second-race-key';pi.additional_cost_id:=gen_random_uuid();
  insert into public.finance_payment_intents select pi.*;
  it.id:=gen_random_uuid();it.intent_id:=pi.id;it.service_request_id:=pi.service_request_id;it.payment_transaction_id:='ptx-second-race';
  insert into public.finance_payment_items select it.*;
  pa.id:=gen_random_uuid();pa.item_id:=it.id;pa.job_id:=gen_random_uuid();pa.finalization_id:=gen_random_uuid();pa.approve_operation_id:='second-race-approved';
  insert into public.finance_payout_assignments select pa.*;
 end $$`);
 const b=await sql("select id from public.finance_payout_assignments where approve_operation_id='second-race-approved'");
 assert.match(b,/^[a-f0-9-]{36}$/);
 const replay=await Promise.all(Array.from({length:8},()=>sql("select t100_private.t154_book_refund(id,t100_private.t154_refund_key(intent_id,id),'transferred',0,'verified-transfer',null) from public.t154_refund_decisions")));
 assert.equal(new Set(replay).size,1);
 assert.equal(await sql("select sum(platform_minor) from public.t154_marketplace_adjustments"),'2000');
 console.log('R3 platform expense, next payout unaffected and 8 refund replays PASS');
}
