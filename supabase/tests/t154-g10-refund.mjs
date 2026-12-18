// T154 G10 F02/F03/F04/F05 — reviewed refund write-ahead progress, safe resume, ambiguity, signed decline,
// full-refund close, G9 repair hold and automatic TEST scope. Reuses the G7/G8 transaction fixture and the real
// step RPCs. Every scenario rolls back. Never targets a hosted database.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201',customer='15450000-0000-4000-8000-000000000001';
assert.equal(sql('select count(*) from finance_payment_intents').trim(),'0');
const helpers=`
create function pg_temp.dec(p_n bigint,p_prior bigint,p_full boolean) returns uuid language sql as $f$
 select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',p_n,'Synthetic refund',p_prior,p_full)$f$;
create function pg_temp.st(s text,d uuid,i jsonb default '{}') returns jsonb language sql as $f$ select public.t154_review_step(s,d,'${admin}',i)$f$;
create function pg_temp.age(d uuid) returns void language sql as $f$
 update t100_private.g10_refund_progress set updated_at=clock_timestamp()-interval '3 minutes' where decision_id=d$f$;
create function pg_temp.proof(op text,amount text,outcome text default 'succeeded',signed boolean default true) returns jsonb language sql as $f$
 select jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1','provider','iyzico',
  'operation','refund','signatureVerified',signed,'outcome',outcome,'money',jsonb_build_object('amount',amount,'currency','TRY'))$f$;
create function pg_temp.stage(d uuid) returns text language sql as $f$ select stage from t100_private.g10_refund_progress where decision_id=d$f$;
create function pg_temp.book(d uuid,op text,remaining bigint) returns jsonb language sql as $f$
 select pg_temp.st('book',d,jsonb_build_object('operation',op,'item','ptx-r1','deduction',0,'transfer','not_approved','reference','signed-item-'||op,'remaining',remaining))$f$;
`;
const setup=(pre='',mid='')=>pre+base+'end $$;'+mid+fixture+'set local session_replication_role=origin; end $$;'+helpers;
const scenario=(name,body,pre='',mid='')=>{sql(setup(pre,mid)+`do $$ declare d uuid; d2 uuid; v jsonb; cl jsonb; op text; op2 text; r jsonb; tok text; asg uuid; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};

scenario('F02 write-ahead partial, single dispatch; second partial refused (founder decision 18.12.2026, case 10)',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 perform pg_temp.assert_true(pg_temp.stage(d)='opened','opened');
 cl:=pg_temp.st('claim',d); tok:=cl->>'claimToken';
 perform pg_temp.assert_true(pg_temp.stage(d)='claimed','claimed');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L,%L)','mark',d,'{"stage":"provider_answered"}'),'G10 answer stage');
 perform pg_temp.st('mark',d,'{"stage":"share_updating","before":"7000"}');
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L,%L)','mark',d,'{"stage":"dispatching"}'),'G10 dispatch refused');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L,%L)','mark',d,'{"stage":"share_confirmed","share":"5000"}'),'G10 share stage');
 perform pg_temp.age(d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='ambiguous','dispatched is ambiguous');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','resume',d),'G10 resume unavailable');
 perform pg_temp.st('apply',d,jsonb_build_object('token',tok,'proof',pg_temp.proof(op,'20.00')));
 perform pg_temp.assert_true(pg_temp.stage(d)='applied','applied');
 perform pg_temp.age(d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='book','succeeded without booking is book mode');
 perform pg_temp.book(d,op,5000);
 perform pg_temp.assert_true(pg_temp.stage(d)='booked','booked');
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'closed');
 perform pg_temp.assert_true(not exists(select from public.t154_refund_recovery where decision_id=d),'not listed');
 perform pg_temp.assert_true((select technician_minor=2000 and platform_minor=0 from t154_marketplace_adjustments where decision_id=d),'commission kept');
 perform pg_temp.expect_error($q$select pg_temp.dec(3000,2000,false)$q$,'T154 second partial refund not allowed');
 perform pg_temp.assert_true((select count(*)=1 from t154_refund_decisions where intent_id='${id}'),'no second decision');
 perform pg_temp.assert_true((select count(*)=1 from finance_iyzico_operations where intent_id='${id}' and operation='refund'),'no second reservation or provider refund');
 perform pg_temp.assert_true(pg_temp.dec(2000,0,false)=d,'same decision replays to the same identity');
 perform pg_temp.assert_true((select count(*)=1 and sum(technician_minor)=2000 from t154_marketplace_adjustments),'no double deduction');
 perform pg_temp.assert_true((select count(*) from t100_private.g10_refund_audit where decision_id=d)>=6,'audit trail');`);

scenario('F02 resume: share reduced, refund never dispatched (case 2), concurrent resume refused (case 8)',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 cl:=pg_temp.st('claim',d); tok:=cl->>'claimToken';
 perform pg_temp.st('mark',d,'{"stage":"share_updating","before":"7000"}');
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'fresh lease');
 perform pg_temp.age(d);
 r:=public.t154_review_step('next');
 perform pg_temp.assert_true(r->>'mode'='resume' and (r->>'decision')::uuid=d,'resume mode');
 r:=pg_temp.st('resume',d);
 perform pg_temp.assert_true(r->'claim'->>'claimToken'=tok and r->'instruction'->>'operationId'=op and (r->'instruction'->>'targetMinor')::int=5000,'same claim and target');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','resume',d),'G10 resume unavailable');
 perform pg_temp.assert_true((select count(*)=1 from finance_iyzico_operations where operation_id=op),'one operation');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',tok,'proof',pg_temp.proof(op,'20.00')));
 perform pg_temp.book(d,op,5000);
 perform pg_temp.assert_true(pg_temp.stage(d)='booked','booked');`);

scenario('F02 resume: opened, never claimed (case 1 / crash between steps, case 7)',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 perform pg_temp.age(d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='resume','resume without operation');
 r:=pg_temp.st('resume',d);
 perform pg_temp.assert_true(r->'claim'->>'kind'='claimed' and pg_temp.stage(d)='claimed','claimed once');
 perform pg_temp.assert_true((select state='in_flight' from finance_iyzico_operations where operation_id=op),'in flight');`);

scenario('F03 ambiguous: never re-sent, bounded re-query, admin recheck only',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('mark',d,'{"stage":"provider_answered","outcome":"unknown","reason":"provider_http_error"}');
 perform pg_temp.age(d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='ambiguous','ambiguous');
 v:=pg_temp.st('observe2',d);
 perform pg_temp.assert_true(v->>'operationId'=op,'instruction');
 perform pg_temp.assert_true((select checks=1 and next_check_at>clock_timestamp() from t100_private.g10_refund_progress where decision_id=d),'backoff');
 perform pg_temp.st('mark',d,'{"stage":"observed","providerState":"share_target"}');
 perform pg_temp.age(d);
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'waits for backoff');
 perform pg_temp.assert_true((select customer_refunded='unknown' and safe_action='recheck_only' and lock_reason='provider_http_error'
   and previous_share_minor=7000 and target_share_minor=5000 and provider_operation_state='in_flight' and checks=1 from public.t154_refund_recovery where decision_id=d),'admin row');
 perform pg_temp.expect_error(format('select public.t154_refund_recovery_recheck(%L,%L)','${customer}',d),'T154 forbidden');
 perform public.t154_refund_recovery_recheck('${admin}',d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='ambiguous','recheck scheduled');
 perform pg_temp.assert_true((select state='in_flight' from finance_iyzico_operations where operation_id=op),'lock kept');
 perform pg_temp.expect_error($q$select pg_temp.dec(1000,0,false)$q$,'T154');
 update t100_private.g10_refund_progress set checks=12 where decision_id=d;
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'bounded');
 perform pg_temp.assert_true(has_function_privilege('authenticated','public.t154_refund_recovery_recheck(uuid,uuid)','execute') is false,'no client role');`);

scenario('F02/F03 signed decline: reservation closed, reduced share must be restored before a new decision (case 5)',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 cl:=pg_temp.st('claim',d); tok:=cl->>'claimToken';
 perform pg_temp.st('mark',d,'{"stage":"share_updating","before":"7000"}');
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L,%L)','decline',d,jsonb_build_object('token',tok,'proof',pg_temp.proof(op,'20.00','declined',false))),'G10 decline proof');
 perform pg_temp.st('decline',d,jsonb_build_object('token',tok,'proof',pg_temp.proof(op,'20.00','declined')));
 perform pg_temp.assert_true((select state='declined' from finance_iyzico_operations where operation_id=op),'declined op');
 perform pg_temp.assert_true((select stage='declined' and not share_restored and lock_reason='declined_share_reduced' from t100_private.g10_refund_progress where decision_id=d),'restore pending');
 perform pg_temp.assert_true((select safe_action='restore_share_review' and customer_refunded='no' from public.t154_refund_recovery where decision_id=d),'admin sees restore');
 perform pg_temp.assert_true(exists(select from t154_refund_decisions r where r.intent_id='${id}' and r.amount_minor>0
   and not exists(select from t154_marketplace_adjustments j where j.decision_id=r.id)
   and not exists(select from t100_private.g10_refund_progress g where g.decision_id=r.id and g.stage='declined' and g.share_restored)),'still holds');
 perform pg_temp.st('mark',d,'{"stage":"restored","share":"7000"}');
 perform pg_temp.assert_true(not exists(select from public.t154_refund_recovery where decision_id=d),'closed');
 perform pg_temp.assert_true((select refunded_amount=0 from finance_payment_intents where id='${id}'),'no customer money moved');
 perform pg_temp.assert_true(not exists(select from t154_refund_decisions r where r.intent_id='${id}' and r.amount_minor>0
   and not exists(select from t154_marketplace_adjustments j where j.decision_id=r.id)
   and not exists(select from t100_private.g10_refund_progress g where g.decision_id=r.id and g.stage='declined' and g.share_restored)),'hold released');
 perform pg_temp.assert_true(pg_temp.dec(2000,0,false)=d,'same decision identity stays closed');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','open',d),'T154');`);

scenario('F05 direct full refund: local payout and commission closed, provider share tracked apart, no reopening',`
 d:=pg_temp.dec(10000,0,true); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId';
 perform pg_temp.assert_true((v->>'full')::boolean and (v->>'targetMinor')::int=0,'full');
 cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op,'100.00')));
 perform pg_temp.st('mark',d,'{"stage":"observed","providerState":"historical_share_open","share":"7000"}');
 perform pg_temp.book(d,op,0);
 perform pg_temp.assert_true((select state='booked' and customer_net_minor=0 and technician_minor=0 and platform_minor=0 from t154_refund_status where id=d),'closed to zero');
 perform pg_temp.assert_true((select technician_minor=7000 and platform_minor=3000 from t154_marketplace_adjustments where decision_id=d),'reversal lines');
 select assignment_id into asg from t154_refund_decisions where id=d;
 perform pg_temp.assert_true((select state='blocked' and block_code='full_refund_closed' from finance_payout_assignments where id=asg),'never reopens');
 perform pg_temp.assert_true((select provider_share_minor=7000 and local_share_minor=0 and state='open' from t100_private.g10_provider_allocation where decision_id=d),'provider allocation tracked');
 perform pg_temp.assert_true(public.t154_payout_runtime_ready(),'watch runtime ready (run with RUNTIME=1)');
 begin
  insert into t100_private.g8_scope(intent_id,evidence_reference) values('${id}','g10-watch-full-close') on conflict do nothing;
  perform pg_temp.assert_true(exists(select from finance_reconciliation_issues where intent_id='${id}' and code='full_refund_closed' and status='open'),'closing block raised');
  perform public.t154_test_watch();
  perform pg_temp.assert_true(not exists(select from t100_private.g8_watch where intent_id='${id}' and ref like 'issue/%'),'booked full close is not a stuck operation');
  update t100_private.g10_refund_progress set stage='applied' where decision_id=d;
  perform public.t154_test_watch();
  perform pg_temp.assert_true(exists(select from t100_private.g8_watch where intent_id='${id}' and ref like 'issue/%' and closed_at is null),'unbooked full close is still watched');
  update t100_private.g10_refund_progress set stage='booked' where decision_id=d;
  perform public.t154_test_watch();
  perform pg_temp.assert_true(exists(select from t100_private.g8_watch where intent_id='${id}' and ref like 'issue/%' and closed_at is null),'G11: closes only after two quiet minutes');
  update t100_private.g8_watch set last_seen=last_seen-interval '3 minutes' where intent_id='${id}' and ref like 'issue/%';
  perform public.t154_test_watch();
  perform pg_temp.assert_true(not exists(select from t100_private.g8_watch where intent_id='${id}' and ref like 'issue/%' and closed_at is null),'watch closes after booking');
 end;
 perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,pg_temp.h('synthetic-tech1-key-a5'),7000,7000,1) is not null,'no payout');
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'nothing to do');
 perform pg_temp.expect_error($q$select pg_temp.dec(1,10000,false)$q$,'T154');
 perform pg_temp.assert_true(pg_temp.book(d,op,0) is not null,'replay idempotent');
 perform pg_temp.assert_true((select count(*)=1 from t154_marketplace_adjustments where decision_id=d),'single reversal');`);

scenario('F05 partial then full: 20 TL then the remaining 80 TL closes both shares without over-refund',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId'; cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op,'20.00')));
 perform pg_temp.book(d,op,5000);
 perform pg_temp.expect_error($q$select pg_temp.dec(8001,2000,true)$q$,'T154');
 d2:=pg_temp.dec(8000,2000,true); v:=pg_temp.st('open',d2,'{"writeAhead":true}'); op2:=v->>'operationId'; cl:=pg_temp.st('claim',d2);
 perform pg_temp.st('mark',d2,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d2,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op2,'80.00')));
 perform pg_temp.st('mark',d2,'{"stage":"observed","providerState":"historical_share_open","share":"5000"}');
 perform pg_temp.book(d2,op2,0);
 perform pg_temp.assert_true((select state='booked' and customer_net_minor=0 and technician_minor=0 and platform_minor=0 from t154_refund_status where id=d2),'closed');
 perform pg_temp.assert_true((select sum(technician_minor)=7000 and sum(platform_minor)=3000 and sum(total_minor)=10000 from t154_marketplace_adjustments),'totals');
 perform pg_temp.assert_true((select refunded_amount=captured_amount from finance_payment_intents where id='${id}'),'exactly captured');`);

scenario('Upgrade fence: a decision opened by a pre-G10 worker is never resumed (its refund may be unmarked)',`
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d); op:=v->>'operationId'; cl:=pg_temp.st('claim',d);
 perform pg_temp.assert_true((select not write_ahead from t100_private.g10_refund_progress where decision_id=d),'legacy worker');
 perform pg_temp.age(d);
 perform pg_temp.assert_true((public.t154_review_step('next'))->>'mode'='ambiguous','treated as ambiguous');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','resume',d),'G10 resume unavailable');
 perform pg_temp.assert_true((select customer_refunded='unknown' and safe_action='recheck_only' from public.t154_refund_recovery where decision_id=d),'admin row');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','observe',d),'G10 legacy observe only');`);

scenario('G9 repair hold: no automatic step, no new decision, no payout approval',`
 insert into t100_private.g10_repair_hold values('${id}','T154 G9 test: ayrı onarım planı onayı bekliyor');
 perform pg_temp.expect_error($q$select pg_temp.dec(2000,0,false)$q$,'T154 financial hold');
 delete from t100_private.g10_repair_hold;
 d:=pg_temp.dec(2000,0,false);
 insert into t100_private.g10_repair_hold values('${id}','T154 G9 test: ayrı onarım planı onayı bekliyor');
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'skipped');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L)','open',d),'G10 repair hold');
 select assignment_id into asg from t154_refund_decisions where id=d;
 perform pg_temp.assert_true(public.t154_payout_approve_gate(asg,pg_temp.h('synthetic-tech1-key-a5'),7000,7000,1)='g10_repair_hold','gate');
 perform pg_temp.assert_true((select safe_action='repair_plan_required' from public.t154_refund_recovery where decision_id=d),'listed');`);

scenario('F04 automatic scope: a new eligible TEST order is enrolled; non-TEST/inactive customers and old rows are not',`
 declare pi public.finance_payment_intents; sr public.service_requests; n0 int:=(select count(*) from t100_private.g8_scope); begin
  select * into strict pi from public.finance_payment_intents where id='${id}';
  select * into strict sr from public.service_requests where id=pi.service_request_id;
  perform set_config('session_replication_role','replica',true);
  sr.id:=gen_random_uuid(); insert into public.service_requests select sr.*;
  pi.id:=gen_random_uuid(); pi.service_request_id:=sr.id; pi.creation_idempotency_key:='g10-auto-1'; insert into public.finance_payment_intents select pi.*;
  perform pg_temp.assert_true((select enrolled_by='g10_auto' and not deduction_checked and evidence_reference like 'G10-auto:%' from t100_private.g8_scope where intent_id=pi.id),'enrolled, money off');
  update public.users set is_test=false where id='${customer}';
  sr.id:=gen_random_uuid(); insert into public.service_requests select sr.*;
  pi.id:=gen_random_uuid(); pi.service_request_id:=sr.id; pi.creation_idempotency_key:='g10-auto-2'; insert into public.finance_payment_intents select pi.*;
  perform pg_temp.assert_true(not exists(select from t100_private.g8_scope where intent_id=pi.id),'non-TEST customer');
  update public.users set is_test=true,is_active=false where id='${customer}';
  sr.id:=gen_random_uuid(); insert into public.service_requests select sr.*;
  pi.id:=gen_random_uuid(); pi.service_request_id:=sr.id; pi.creation_idempotency_key:='g10-auto-3'; insert into public.finance_payment_intents select pi.*;
  perform pg_temp.assert_true(not exists(select from t100_private.g8_scope where intent_id=pi.id),'inactive customer');
  update public.users set is_active=true where id='${customer}';
  update public.finance_runtime_config set gate_mode='disabled',iyzico_sandbox_enabled=false where id=1;
  sr.id:=gen_random_uuid(); insert into public.service_requests select sr.*;
  pi.id:=gen_random_uuid(); pi.service_request_id:=sr.id; pi.creation_idempotency_key:='g10-auto-4'; insert into public.finance_payment_intents select pi.*;
  perform pg_temp.assert_true(not exists(select from t100_private.g8_scope where intent_id=pi.id),'runtime not TEST');
  perform pg_temp.assert_true((select count(*)=n0+1 from t100_private.g8_scope),'only the eligible order');
 end;`,'alter table public.finance_payment_intents enable always trigger g10_auto_scope;');

scenario('F04 automatic scope: net entitlement starts only after a booked, signed deduction',`
 insert into t100_private.g8_scope(intent_id,deduction_checked,evidence_reference,enrolled_by) values('${id}',false,'G10-auto:test','g10_auto') on conflict (intent_id) do update set enrolled_by='g10_auto',deduction_checked=false;
 d:=pg_temp.dec(2000,0,false); v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId'; cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op,'20.00')));
 select assignment_id into asg from t154_refund_decisions where id=d;
 perform pg_temp.assert_true((select (t100_private.g8_effective(a)).technician_minor=7000 from finance_payout_assignments a where id=asg),'no booked proof, no net');
 perform pg_temp.book(d,op,5000);
 perform pg_temp.assert_true((select deduction_checked from t100_private.g8_scope where intent_id='${id}'),'signed booked deduction');
 perform pg_temp.assert_true((select (t100_private.g8_effective(a)).technician_minor=5000 from finance_payout_assignments a where id=asg),'net after proof');
 update t100_private.g8_scope set enrolled_by='manual',deduction_checked=false;
 perform pg_temp.assert_true((select not deduction_checked from t100_private.g8_scope where intent_id='${id}'),'manual rows unchanged by G10');`);

console.log('G10 refund recovery, full close, hold and scope PASS');
