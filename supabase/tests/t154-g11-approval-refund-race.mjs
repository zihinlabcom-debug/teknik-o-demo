// T154 G11 2.3: payout approval that starts first vs a refund decision, in two real sessions on the throwaway
// --race clone (run through run-t154-race-chain.sh after t154-r2-journal --race). No provider connection.
// The approval side is the real pending-guard trigger on an item_approve insert (it locks the payment row); the refund
// side is the real admin decision function t154_decide_reviewed (it locks the same row).
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const c='hizmetpey-t151-r2codex';
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=async q=>(await promisify(execFile)('docker',['exec',c,'psql','-AtqX','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres','-c',q])).stdout.trim();
const admin='15450000-0000-4000-8000-0000000000a1';

// A fresh copy of the committed race fixture: own payment, item, verified assignment and an open customer complaint.
async function copy(key){
 await sql(`do $$
 declare pa public.finance_payout_assignments; it public.finance_payment_items; pi public.finance_payment_intents;
 begin
  select * into strict pa from public.finance_payout_assignments where approve_operation_id='r2-test-approved';
  select * into strict it from public.finance_payment_items where id=pa.item_id;
  select * into strict pi from public.finance_payment_intents where id=it.intent_id;
  set local session_replication_role=replica;
  pi.id:=gen_random_uuid();pi.service_request_id:=gen_random_uuid();pi.creation_idempotency_key:='${key}';pi.additional_cost_id:=gen_random_uuid();
  pi.status:='captured';pi.refunded_amount:=0;
  insert into public.finance_payment_intents select pi.*;
  it.id:=gen_random_uuid();it.intent_id:=pi.id;it.service_request_id:=pi.service_request_id;it.payment_transaction_id:='ptx-${key}';
  insert into public.finance_payment_items select it.*;
  pa.id:=gen_random_uuid();pa.item_id:=it.id;pa.job_id:=gen_random_uuid();pa.finalization_id:=gen_random_uuid();
  pa.approve_operation_id:=null;pa.approved_at:=null;pa.state:='verified';
  insert into public.finance_payout_assignments select pa.*;
  insert into public.service_complaints(id,service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
  values(gen_random_uuid(),pi.service_request_id,pa.job_id,pi.customer_id,'customer','Synthetic complaint ${key}','under_review','g11-${key}');
 end $$`);
 const intent=await sql(`select id from finance_payment_intents where creation_idempotency_key='${key}'`);
 const complaint=await sql(`select id from service_complaints where idempotency_key='g11-${key}'`);
 return {intent,complaint};
}
// Session A: the approval claims the assignment and inserts its item_approve operation, then holds its transaction.
const approval=(intent,end)=>sql(`begin;
 set local application_name='g11-approval';
 set local session_replication_role=replica;
 update finance_payout_assignments set state='approving' where item_id in (select id from finance_payment_items where intent_id='${intent}');
 set local session_replication_role=origin;
 do $$ declare o public.finance_marketplace_operations; begin
  select * into strict o from finance_marketplace_operations where operation='item_approve' limit 1;
  o.id:=gen_random_uuid();o.intent_id:='${intent}';o.operation_id:='g11-approve-'||left(o.id::text,8);o.business_operation_key:='g11:item_approve:'||o.id;o.conversation_id:='g11-conv-'||left(o.id::text,8);o.state:='in_flight';
  o.claim_token:=gen_random_uuid();o.lease_expires_at:=clock_timestamp()+interval '1 minute';
  select a.id,a.item_id into strict o.assignment_id,o.item_id from finance_payout_assignments a where a.item_id in
  (select id from finance_payment_items where intent_id=o.intent_id);
  insert into finance_marketplace_operations select o.*;
 end $$;
 select pg_sleep(3); ${end};`);
const holding=async()=>{for(let n=0;n<40;n++){if(await sql("select count(*) from pg_stat_activity where application_name='g11-approval' and wait_event='PgSleep'")==='1')return true;await new Promise(r=>setTimeout(r,100));}return false;};
const decide=(x,minor)=>sql(`select public.t154_decide_reviewed('${admin}','${x.complaint}','${x.intent}',${minor},'G11 synthetic review outcome',0,false)`);

// 1. Approval first, committed: the refund decision waits for the lock, then is refused; nothing is recorded.
{
 const x=await copy('g11-approval-first');
 const a=approval(x.intent,'commit');
 assert.ok(await holding(),'approval holds the payment row');
 const t0=Date.now();
 await assert.rejects(decide(x,1000),/T154 financial hold/);
 assert.ok(Date.now()-t0>=1500,'the decision waited for the approval transaction');
 await a;
 assert.equal(await sql(`select count(*) from t154_refund_decisions where intent_id='${x.intent}'`),'0');
 assert.equal(await sql(`select count(*) from t154_marketplace_adjustments a join finance_payout_assignments p on p.id=a.assignment_id join finance_payment_items i on i.id=p.item_id where i.intent_id='${x.intent}'`),'0');
 console.log('Approval first: the concurrent refund decision waits, is refused, records nothing PASS');
}
// 2. Approval first but rolled back (failed before any provider effect): the waiting decision then goes through once.
{
 const x=await copy('g11-approval-rolled-back');
 const a=approval(x.intent,'rollback');
 assert.ok(await holding(),'approval holds the payment row');
 const d=await decide(x,1000);
 await a;
 assert.match(d,/^[a-f0-9-]{36}$/);
 assert.equal(await sql(`select count(*) from t154_refund_decisions where intent_id='${x.intent}'`),'1');
 assert.equal(await sql(`select count(*) from finance_marketplace_operations where intent_id='${x.intent}'`),'0');
 // and an approval attempted now is stopped by the unbooked refund
 await assert.rejects(approval(x.intent,'commit'),/T154 refund pending/);
 console.log('Approval rolled back: the waiting decision is recorded once; a later approval is held by the pending refund PASS');
}
// The open-complaint payout hold itself is covered by t154_g1_d07_d10_dispute_hold_integration.sql.
console.log('G11 approval vs refund race PASS');
