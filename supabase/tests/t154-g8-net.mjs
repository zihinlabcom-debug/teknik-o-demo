// Reuse the G7 transaction fixture and real refund RPCs. Never target hosted DBs.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201';
const setup=base+'end $$;'+fixture+'set local session_replication_role=origin; end $$;';
const decide=(n,prior=0,full=false,actor=admin)=>`select public.t154_decide_reviewed('${actor}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',${n},'Synthetic refund',${prior},${full})`;

assert.equal(sql('select count(*) from finance_payment_intents').toString().trim(),'0');
const probe=setup+`
do $$
declare d uuid; v jsonb; cl jsonb; j jsonb; op text; n int; prior int:=0; target int; ok boolean;
begin
 foreach n in array array[2000,8000] loop
 if prior=2000 then
  -- G10 ek talimat (founder decision 18.12.2026): a second partial is refused by the single-partial rule first.
  perform pg_temp.expect_error($q$${decide(5001,2000)}$q$,'second partial refund not allowed');
  perform pg_temp.expect_error($q$${decide(8000,2000)}$q$,'second partial refund not allowed');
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
 perform pg_temp.assert_true((select (t100_private.g8_effective(a)).technician_minor=7000 from finance_payout_assignments a join t154_refund_decisions r on a.id=r.assignment_id where r.id=d),'legacy shield');
 insert into t100_private.g8_scope values('${id}',true,'synthetic-proof');
 perform pg_temp.assert_true((select (t100_private.g8_effective(a)).technician_minor=case when target>0 then target else 7000 end from finance_payout_assignments a join t154_refund_decisions r on a.id=r.assignment_id where r.id=d),'net or locked');
 delete from t100_private.g8_scope;
 perform pg_temp.assert_true(not exists(select from public.t154_adjustment_lines),'no artificial reversal');
 end loop;
end $$;rollback;`;

sql(probe);
// G10 ek talimat (founder decision 18.12.2026): after one booked partial refund a second partial (5000 or 2500) is
// refused with no decision, no movement and the net payout unchanged; only the whole remaining amount stays allowed.
for(const next of [5000,2500]){
 const tail=' end loop;\nend $$;rollback;';
 assert.ok(probe.endsWith(tail));
 sql(probe.replace('[2000,8000]','[2000]').slice(0,-tail.length)+` end loop;
 perform pg_temp.expect_error($q$${decide(next,2000)}$q$,'second partial refund not allowed');
 perform pg_temp.assert_true((select count(*)=1 from public.t154_refund_decisions),'no second decision');
 perform pg_temp.assert_true((select count(*)=1 from public.t154_marketplace_adjustments),'no second movement');
 perform pg_temp.assert_true((select technician_minor=5000 from public.t154_refund_status where id=d),'net unchanged');
end $$;rollback;`);
}
console.log('net, legacy shield, second partial refused, exhausted and full PASS');

const release=probe.replace('[2000,8000]','[2000]').replace(' delete from t100_private.g8_scope;',`
 declare asg uuid; tok uuid; tk text:=pg_temp.h('synthetic-tech1-key-a5'); m jsonb; r jsonb; reason text;
 begin
 select assignment_id into asg from t154_refund_decisions where id=d;
 select lease_token into tok from finance_payout_assignments where id=asg;
 reason:=public.t154_payout_approve_gate(asg,tk,5000,5000,1);
 if reason is distinct from 'complaint_review_hold' then raise exception 'complaint %',reason; end if;
 update service_complaints set status='resolved',resolved_at=clock_timestamp() where idempotency_key='r2-test-complaint';
 perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,7000,7000,1)='wrong_amount','no gross');
 perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,5000,5000,1)='evidence_stale','stale');
 r:=public.t154_payout_claim_retrieve('${id}',asg,tok,repeat('3',64));
 perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',tk,10000,10000,5000,5000,1::smallint,'POST_AUTH');
 reason:=public.t154_payout_approve_gate(asg,tk,5000,5000,1);
 if reason is not null then raise exception 'approval %',reason; end if;
 m:=public.t154_payout_claim_mutation(asg,tok,'item_approve',repeat('6',64),1,tk,5000,5000);
 perform pg_temp.assert_true(m->>'kind'='claimed','approval');
 perform public.t154_payout_finalize_mutation(m->>'operationId',(m->>'claimToken')::uuid,'unknown','provider_http_error');
 perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,tk,5000,5000,1) is not null,'duplicate');
 r:=public.t154_payout_claim_retrieve('${id}',asg,tok,repeat('3',64));
 perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r1',tk,10000,10000,5000,5000,2::smallint,'POST_AUTH');
 perform pg_temp.assert_true((select sum(amount_minor)=16000 from finance_marketplace_ledger_entries where assignment_id=asg and entry_group='approval'),'net journal');
 end;
`);
sql(release);
const idx=release.indexOf('-- R1: main service');
assert.ok(idx>0);
const scaled=release.slice(0,idx)+release.slice(idx).replace(/(?<![\w-])(10000|9000|7000|5000|3000|2000|16000|6999|7001|5001|8000)(?![\w-])/g,n=>String(Number(n)*100)).replace(/(?<![\w-])100\.00\b/g,'10000.00').replace('10000.00,40.00','100.00,40.00');
sql(scaled.replaceAll('10000-prior','1000000-prior'));
console.log('complaint, gross, stale, approval, unknown recovery and ledger PASS');
