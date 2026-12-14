// After --race in the same disposable networkless instance. No provider connection.
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const c='hizmetpey-t151-r2codex';
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=async q=>(await promisify(execFile)('docker',['exec',c,'psql','-AtqX','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres','-c',q])).stdout.trim();
const id=await sql("select id from finance_payment_intents where creation_idempotency_key='second-race-key'");
assert.match(id,/^[a-f0-9-]{36}$/);
await sql(`begin; set local session_replication_role=replica;
update finance_payout_assignments set state='verified',approved_at=null,approve_operation_id=null where approve_operation_id='second-race-approved';
insert into service_complaints(id,service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
select '15450000-0000-4000-8000-000000000888',service_request_id,gen_random_uuid(),customer_id,'customer','Synthetic concurrent complaint','under_review','r2-concurrent'
from finance_payment_intents where id='${id}' on conflict(id) do nothing; commit;`);
const decision=sql(`begin; set local application_name='r2-decision';
select t154_decide_refund('15450000-0000-4000-8000-0000000000a1','15450000-0000-4000-8000-000000000888','${id}',1000,'Synthetic review outcome');select pg_sleep(3);commit;`);
const started=await Promise.race([decision.then(()=>false), (async()=>{
 for(let n=0;n<12;n++)if(await sql("select count(*) from pg_stat_activity where application_name='r2-decision' and wait_event='PgSleep'")==='1')return true;
 return false;
})()]);
assert.ok(started);
await assert.rejects(sql(`do $$ declare o public.finance_marketplace_operations;
begin
 select * into strict o from finance_marketplace_operations where operation='item_approve' limit 1;
 o.intent_id:='${id}';o.operation_id:='approval-refund-race';o.state:='in_flight';
 select a.id,a.item_id into strict o.assignment_id,o.item_id from finance_payout_assignments a where a.item_id in
 (select id from finance_payment_items where intent_id=o.intent_id);
 insert into finance_marketplace_operations select o.*;
end $$`),/refund pending/);
await decision;
assert.equal(await sql("select (allocation->>'technicianMinor')||':'||(allocation->>'platformMinor') from t154_refund_decisions where intent_id='"+id+"'"),'3000:0');
assert.equal(await sql("select count(*) from finance_marketplace_operations where operation_id='approval-refund-race'"),'0');
console.log('Concurrent refund decision blocks approval insert PASS');
