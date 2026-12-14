// Last step on the isolated --race clone. Real SQL + client + adapter, synthetic transport.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {reviewedRefundWorker} from '../../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-worker.ts';
import {computeIyzicoResponseSignature} from '../../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';
const c='hizmetpey-t151-r2codex';
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
function sql(input){
 return execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
}
const intent='15450000-0000-4000-8000-000000000201';
const actor={role:'admin',id:'15450000-0000-4000-8000-0000000000a1'};
const complaint=randomUUID();
assert.equal(sql("select count(*) from t154_marketplace_adjustments where settlement_reference='verified-transfer'"),'1');
const decision=sql(`begin;
update public.service_complaints set status='resolved',resolved_at=clock_timestamp() where id=(select complaint_id from t154_refund_decisions where intent_id='${intent}' limit 1);
insert into public.service_complaints(id,service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
 values('${complaint}','15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000301','15450000-0000-4000-8000-000000000001','customer','Synthetic refund evidence','under_review','r3-end-to-end');
select public.t154_decide_refund('${actor.id}','${complaint}','${intent}',8000,'Synthetic refund decision');commit;`);
assert.match(decision,/^[a-f0-9-]{36}$/);
let calls=0;
const db={async query(text,args){
 // Test-only psql bridge. Only synthetic constants enter this process.
 const query=text.replace(/\$(\d+)/g,(_,n)=>args[n-1]==null?'null':"'"+String(args[n-1]).replaceAll("'","''")+"'");
 const row=sql('select row_to_json(r) from ('+query+') r;');
 return {rows:[JSON.parse(row)]};
}};
const config={baseUrl:'https://sandbox-api.iyzipay.com',secretKey:randomUUID(),apiKey:randomUUID(),timeoutMs:5000,maxResponseBytes:64000};
const transport={async post(path,request){
 calls++;
 assert.equal(path,'/payment/refund');
 assert.equal(request.paymentTransactionId,'ptx-r1');
 assert.equal(request.price,'80.00');
 const body={...request,status:'success',paymentId:'pay-r1'};
 body.signature=computeIyzicoResponseSignature('refund',body,config.secretKey);
 return {body,httpStatus:200,trust:'pinned_https_sandbox'};
}};
const run=reviewedRefundWorker(db,config,transport,async(paymentTransactionId,operationId)=>({
 verified:true,paymentTransactionId,operationId,transfer:'transferred',sellerDeductionMinor:0,reference:'r3-settlement'
}));
const result=await run(actor,decision,'127.0.0.1');
assert.equal(result.state,'booked');
assert.equal((await run(actor,decision,'127.0.0.1')).state,'review');
assert.equal(calls,1);
assert.equal(sql("select sum(technician_minor)||':'||sum(platform_minor) from t154_marketplace_adjustments where kind='refund'"),'0:10000');
assert.equal(sql("select refunded_amount from finance_payment_intents where id='"+intent+"'"),'100.00');
console.log('R3 decision -> SQL claim -> client -> signed local transport -> apply -> platform expense, replay safe PASS');
