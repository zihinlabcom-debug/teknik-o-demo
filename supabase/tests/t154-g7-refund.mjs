// Fresh networkless replica only, with the G7 migration already installed.
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-[a-z0-9-]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const args=['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'];
const sql=q=>execFileSync('docker',args,{input:q,encoding:'utf8',stdio:['pipe','pipe','inherit']}).trim();
const race=async(...queries)=>Promise.allSettled(queries.map(q=>promisify(execFile)('docker',[...args,'-c',q])));
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const user='15450000-0000-4000-8000-000000000001',admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201';
const setup=base+'end $$;'+fixture+'set local session_replication_role=origin; end $$;';
const decide=(n,prior=0,full=false,actor=admin)=>`select public.t154_decide_reviewed('${actor}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',${n},'Synthetic refund',${prior},${full})`;
const step=(action,d,input={})=>`select public.t154_review_step('${action}','${d}','${admin}','${JSON.stringify(input)}')`;

assert.equal(sql('select count(*) from finance_payment_intents'),'0');
const probe=setup+`
do $$
declare d uuid; v jsonb; cl jsonb; j jsonb; op text; n int; prior int:=0; target int; ok boolean;
begin
 foreach n in array array[2000,8000] loop
 if prior=2000 then
  -- Founder decision 18.12.2026: after one partial refund only the whole remaining amount may be refunded.
  perform pg_temp.expect_error($q$${decide(5001,2000)}$q$,'second partial refund not allowed');
  perform pg_temp.expect_error($q$${decide(8000,2000)}$q$,'second partial refund not allowed');
  perform pg_temp.expect_error($q$${decide(8001,2000,true)}$q$,'exceeds remaining');
 end if;
 select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',n,'Synthetic refund',prior,n=8000) into d;
 perform pg_temp.expect_error(format('select public.t154_decide_reviewed(%L,%L,%L,1,%L,%s,false)','${admin}',(select complaint_id from public.t154_refund_decisions where id=d),'${id}','Another decision',prior),'decision exists');
 v:=public.t154_review_step('open',d,'${admin}');
 op:=v->>'operationId';
 cl:=public.t154_review_step('claim',d,'${admin}');
 perform pg_temp.assert_true(cl->>'kind'='claimed','claim');
 perform public.t154_review_step('apply',d,'${admin}',jsonb_build_object('token',cl->>'claimToken','proof',
 jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1',
 'provider','iyzico','operation','refund','signatureVerified',true,'outcome','succeeded','money',jsonb_build_object('amount',(n/100.0)::numeric(10,2)::text,'currency','TRY'))));
 target:=case when prior=0 then 5000 else 0 end;
 perform pg_temp.assert_true((select state='allocation_review' from public.t154_refund_status where id=d),'interrupted journal');
 j:=jsonb_build_object('operation',op,'item','ptx-r1','deduction',0,'transfer','not_approved','reference','signed-item-'||op,'remaining',target);
 perform pg_temp.assert_true(public.t154_review_step('book',d,'${admin}',j)=public.t154_review_step('book',d,'${admin}',j),'replay');
 prior:=prior+n;
 perform pg_temp.assert_true((select state='booked' and customer_net_minor=10000-prior and technician_minor=target and platform_minor=10000-prior-target from t154_refund_status where id=d),'net');
 perform pg_temp.assert_true(not exists(select from public.t154_adjustment_lines),'no artificial reversal');
 end loop;
end $$;rollback;`;
sql(probe); console.log('partial/full net PASS');
// A second partial refund (any amount, including the old exact-limit case) is refused before any reservation.
for(const next of [5000,2500]){
 const q=probe.replace('[2000,8000]','[2000,'+next+']').replace('n=8000','false').replace('5000 else 0','5000 else '+(5000-next));
 assert.throws(()=>execFileSync('docker',args,{input:q,encoding:'utf8',stdio:['pipe','pipe','pipe']}),e=>/second partial refund not allowed/.test(e.stderr));
}
sql(probe.replace('[2000,8000]','[10000]').replace('n=8000','true').replace('5000 else 0','0 else 0'));
console.log('partial then second partial refused, direct full PASS');
sql(setup+'commit;');
for(const q of [decide(0),decide(-1),decide(10001),decide(7001),decide(2000,0,false,user)]){
 const [r]=await race(q);assert.equal(r.status,'rejected');assert.match(r.reason.stderr,/invalid decision|forbidden|exceeds captured|exceeds remaining|partial limit/);
}
const winners=await race(decide(2000),decide(3000),decide(10000,0,true));
assert.equal(winners.filter(x=>x.status==='fulfilled').length,1);
const [d,n]=sql("select id,amount_minor from t154_refund_decisions").split('|');
assert.equal(sql(decide(+n,0,n==='10000')),d);
for(const action of ['open','claim']){
 const results=await race(step(action,d),step(action,d));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
}
assert.equal(sql("select count(*) from finance_iyzico_operations where operation='refund' and state='in_flight'"),'1');
assert.equal(sql("select count(*) from t154_marketplace_adjustments"),'0');
assert.equal(sql("select state from t154_refund_status"),'provider_review');
assert.equal(sql("select public.t154_review_step('next') is null"),'t');
assert.equal((await race(step('claim',d)))[0].status,'rejected');
assert.equal((await race(decide(1)))[0].status,'rejected');
console.log('authorization, bounds, races, restart fence PASS');
