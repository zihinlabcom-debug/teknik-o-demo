// T154 G10 (founder decision 18.12.2026) — one order: a direct full refund, or one successful partial refund followed
// only by the whole remaining amount. Second partial refunds and refunds after a full refund are refused before any
// decision, reservation, share update or provider call. Reuses the G7/G8 transaction fixture and the real RPCs.
// Every scenario rolls back except the final concurrency race, which runs on its own committed fixture.
// Never targets a hosted database.
import {readFileSync} from 'node:fs';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const args=['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'];
const sql=input=>execFileSync('docker',args,{input,stdio:['pipe','pipe','inherit']}).toString().trim();
const race=async(...queries)=>Promise.allSettled(queries.map(q=>promisify(execFile)('docker',[...args,'-c',q])));
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201',customer='15450000-0000-4000-8000-000000000001';
assert.equal(sql('select count(*) from finance_payment_intents'),'0');
assert.equal(sql("select to_regprocedure('public.t154_refund_balance(uuid,uuid)') is not null"),'t','single-partial migration installed');
const helpers=`
create function pg_temp.c1() returns uuid language sql as $f$ select id from service_complaints where idempotency_key='r2-test-complaint'$f$;
create function pg_temp.c2() returns uuid language plpgsql as $f$ declare cm public.service_complaints; begin
 select * into cm from public.service_complaints where idempotency_key='r2-test-complaint-2';
 if found then return cm.id; end if;
 select * into strict cm from public.service_complaints where idempotency_key='r2-test-complaint';
 cm.id:=gen_random_uuid(); cm.idempotency_key:='r2-test-complaint-2'; cm.status:='resolved';
 perform set_config('session_replication_role','replica',true);
 insert into public.service_complaints select cm.*;
 perform set_config('session_replication_role','origin',true);
 return cm.id; end $f$;
create function pg_temp.dec(p_c uuid,p_n bigint,p_prior bigint,p_full boolean) returns uuid language sql as $f$
 select public.t154_decide_reviewed('${admin}',p_c,'${id}',p_n,'Synthetic refund',p_prior,p_full)$f$;
create function pg_temp.st(s text,d uuid,i jsonb default '{}') returns jsonb language sql as $f$ select public.t154_review_step(s,d,'${admin}',i)$f$;
create function pg_temp.proof(op text,amount text,outcome text default 'succeeded',signed boolean default true) returns jsonb language sql as $f$
 select jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1','provider','iyzico',
  'operation','refund','signatureVerified',signed,'outcome',outcome,'money',jsonb_build_object('amount',amount,'currency','TRY'))$f$;
create function pg_temp.book(d uuid,op text,remaining bigint) returns jsonb language sql as $f$
 select pg_temp.st('book',d,jsonb_build_object('operation',op,'item','ptx-r1','deduction',0,'transfer','not_approved','reference','signed-item-'||op,'remaining',remaining))$f$;
-- Runs one decision through the G10 write-ahead path to a signed, booked refund.
create function pg_temp.run(d uuid,amount text,share bigint,remaining bigint,is_full boolean) returns void language plpgsql as $f$
declare v jsonb; cl jsonb; op text; begin
 v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId'; cl:=pg_temp.st('claim',d);
 if not is_full then perform pg_temp.st('mark',d,jsonb_build_object('stage','share_confirmed','share',share::text)); end if;
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('apply',d,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op,amount)));
 if is_full then perform pg_temp.st('mark',d,jsonb_build_object('stage','observed','providerState','historical_share_open','share',share::text)); end if;
 perform pg_temp.book(d,op,remaining);
end $f$;
create function pg_temp.bal() returns jsonb language sql as $f$ select public.t154_refund_balance('${admin}','${id}')$f$;
create function pg_temp.counts() returns text language sql as $f$
 select (select count(*) from t154_refund_decisions)||'/'||(select count(*) from finance_iyzico_operations where operation='refund')||'/'||
  (select count(*) from t100_private.g10_refund_progress)||'/'||(select count(*) from t154_marketplace_adjustments)||'/'||
  (select count(*) from finance_marketplace_operations where operation='item_update')$f$;
`;
const setup=base+'end $$;'+fixture+'set local session_replication_role=origin; end $$;'+helpers;
const scenario=(name,body)=>{sql(setup+`do $$ declare d uuid; d2 uuid; v jsonb; cl jsonb; op text; b jsonb; n0 text; asg uuid; begin
 ${body}
end $$; rollback;`);console.log(name+' PASS');};

scenario('TEST 1-5: one partial, second partial refused with zero side effects, remaining full allowed, nothing after full, replay',`
 b:=pg_temp.bal();
 perform pg_temp.assert_true((b->>'capturedMinor')::int=10000 and (b->>'remainingMinor')::int=10000 and not (b->>'partialUsed')::boolean,'balance before');
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 perform pg_temp.run(d,'20.00',5000,5000,false);
 b:=pg_temp.bal();
 perform pg_temp.assert_true((b->>'priorMinor')::int=2000 and (b->>'remainingMinor')::int=8000 and (b->>'partialUsed')::boolean and not (b->>'pending')::boolean,'balance after partial');
 n0:=pg_temp.counts();
 -- TEST 2: a second partial on another complaint of the same order, at the correct and at a stale balance
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,3000,2000,false)',pg_temp.c2()),'T154 second partial refund not allowed');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,3000,0,false)',pg_temp.c2()),'T154 second partial refund not allowed');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,8001,2000,true)',pg_temp.c2()),'T154 refund exceeds remaining');
 perform pg_temp.assert_true(pg_temp.counts()=n0,'no decision, reservation, progress, journal or provider update: '||pg_temp.counts());
 -- TEST 5: the same successful decision replays to its identity, nothing new
 perform pg_temp.assert_true(pg_temp.dec(pg_temp.c1(),2000,0,false)=d,'replay');
 perform pg_temp.assert_true(pg_temp.counts()=n0,'replay adds nothing');
 -- TEST 3: the whole remaining amount stays allowed
 d2:=pg_temp.dec(pg_temp.c2(),8000,2000,true);
 perform pg_temp.run(d2,'80.00',5000,0,true);
 perform pg_temp.assert_true((select sum(total_minor)=10000 and sum(technician_minor)=7000 and sum(platform_minor)=3000 from t154_marketplace_adjustments),'500+2145 pattern closes both shares');
 perform pg_temp.assert_true((select refunded_amount=captured_amount from finance_payment_intents where id='${id}'),'exactly captured');
 -- TEST 4: nothing after a full refund
 b:=pg_temp.bal();
 perform pg_temp.assert_true((b->>'fullyRefunded')::boolean and (b->>'remainingMinor')::int=0,'balance after full');
 n0:=pg_temp.counts();
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,100,10000,false)',pg_temp.c1()),'T154 payment fully refunded');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,100,10000,true)',pg_temp.c2()),'T154 payment fully refunded');
 perform pg_temp.assert_true(pg_temp.counts()=n0,'nothing after full');
 perform pg_temp.assert_true(pg_temp.dec(pg_temp.c2(),8000,2000,true)=d2,'full replay');`);

scenario('TEST 1/3: direct full refund stays allowed and closes the order',`
 d:=pg_temp.dec(pg_temp.c1(),10000,0,true);
 perform pg_temp.run(d,'100.00',7000,0,true);
 perform pg_temp.assert_true((pg_temp.bal()->>'fullyRefunded')::boolean,'closed');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,100,10000,false)',pg_temp.c2()),'T154 payment fully refunded');`);

scenario('TEST 7: a signed decline with the share restored does not consume the partial right',`
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 v:=pg_temp.st('open',d,'{"writeAhead":true}'); op:=v->>'operationId'; cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"share_updating","before":"7000"}');
 perform pg_temp.st('mark',d,'{"stage":"share_confirmed","share":"5000"}');
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('decline',d,jsonb_build_object('token',cl->>'claimToken','proof',pg_temp.proof(op,'20.00','declined')));
 -- Declined but the share is still reduced: the right stays consumed until the share is proven restored.
 perform pg_temp.assert_true((pg_temp.bal()->>'partialUsed')::boolean,'reduced share still consumes');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,1500,0,false)',pg_temp.c2()),'T154 second partial refund not allowed');
 perform pg_temp.st('mark',d,'{"stage":"restored","share":"7000"}');
 perform pg_temp.assert_true((select stage='declined' and share_restored from t100_private.g10_refund_progress where decision_id=d),'declined, no financial effect');
 perform pg_temp.assert_true(not (pg_temp.bal()->>'partialUsed')::boolean,'right not consumed');
 d2:=pg_temp.dec(pg_temp.c2(),1500,0,false);
 perform pg_temp.assert_true(d2 is not null and d2<>d,'a new partial is allowed');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,1000,0,false)',pg_temp.c1()),'T154');`);

scenario('TEST 7: an ambiguous partial keeps the order locked; no new partial, no full until it is resolved',`
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 v:=pg_temp.st('open',d,'{"writeAhead":true}'); cl:=pg_temp.st('claim',d);
 perform pg_temp.st('mark',d,'{"stage":"dispatching"}');
 perform pg_temp.st('mark',d,'{"stage":"provider_answered","outcome":"unknown","reason":"provider_http_error"}');
 b:=pg_temp.bal();
 perform pg_temp.assert_true((b->>'partialUsed')::boolean and (b->>'pending')::boolean,'pending');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,1000,0,false)',pg_temp.c2()),'T154 second partial refund not allowed');
 perform pg_temp.expect_error(format('select pg_temp.dec(%L,10000,0,true)',pg_temp.c2()),'T154 financial hold');
 perform pg_temp.assert_true((select count(*)=1 from finance_iyzico_operations where operation='refund'),'never re-sent');`);

scenario('Order level: a partial on another payment of the same order consumes the right',`
 declare pi public.finance_payment_intents; begin
  select * into strict pi from public.finance_payment_intents where id='${id}';
  perform set_config('session_replication_role','replica',true);
  pi.id:=gen_random_uuid(); pi.creation_idempotency_key:='g10-single-partial-extra'; pi.purpose:='additional'; pi.additional_cost_id:=gen_random_uuid(); pi.approval_version:=1;
  insert into public.finance_payment_intents select pi.*;
  insert into public.t154_refund_decisions(complaint_id,intent_id,assignment_id,admin_id,amount_minor,prior_minor,allocation,reason,g7_full)
  select gen_random_uuid(),pi.id,assignment_id,admin_id,1000,0,'{"decision":"deduct_technician"}','Extra payment partial',false
  from (select pa.id assignment_id,'${admin}'::uuid admin_id from public.finance_payout_assignments pa join public.finance_payment_items it on it.id=pa.item_id where it.intent_id='${id}' limit 1) s;
  perform set_config('session_replication_role','origin',true);
  perform pg_temp.assert_true((pg_temp.bal()->>'partialUsed')::boolean,'order-level');
  perform pg_temp.expect_error(format('select pg_temp.dec(%L,2000,0,false)',pg_temp.c1()),'T154 second partial refund not allowed');
  perform pg_temp.expect_error(format('select pg_temp.dec(%L,10000,0,true)',pg_temp.c1()),'T154 financial hold');
 end;`);

scenario('Execution fence: a second partial recorded before the rule is never reserved, resumed or dispatched (O1 / 39b405b1 case)',`
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 perform pg_temp.run(d,'20.00',5000,5000,false);
 perform set_config('session_replication_role','replica',true);
 insert into public.t154_refund_decisions(complaint_id,intent_id,assignment_id,admin_id,amount_minor,prior_minor,allocation,reason,g7_full,created_at)
 select pg_temp.c2(),intent_id,assignment_id,admin_id,1000,2000,allocation,'Pre-rule second partial',false,clock_timestamp()+interval '1 second'
 from public.t154_refund_decisions where id=d returning id into d2;
 perform set_config('session_replication_role','origin',true);
 n0:=pg_temp.counts();
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'never picked up');
 perform pg_temp.expect_error(format('select pg_temp.st(%L,%L,%L)','open',d2,'{"writeAhead":true}'),'G10 second partial refused');
 perform pg_temp.assert_true(pg_temp.counts()=n0,'no reservation or provider call');
 -- Like O1 / 39b405b1: write-ahead progress stopped before dispatch. The admin list must not promise a resume.
 insert into t100_private.g10_refund_progress(decision_id,stage,write_ahead,checks) values(d2,'share_updating',true,3);
 perform pg_temp.assert_true(public.t154_review_step('next') is null,'still never picked up');
 perform pg_temp.assert_true((select safe_action='second_partial_blocked' and customer_refunded='no' from public.t154_refund_recovery where decision_id=d2),'labelled blocked');
 perform pg_temp.assert_true((select safe_action='none' from public.t154_refund_recovery where decision_id=d) is not true,'first partial not listed');`);

scenario('Recovery label: a never-dispatched refund that used its 12 automatic checks is admin review, not automatic resume',`
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 v:=pg_temp.st('open',d,'{"writeAhead":true}'); cl:=pg_temp.st('claim',d);
 perform pg_temp.assert_true((select safe_action='automatic_resume' from public.t154_refund_recovery where decision_id=d),'resumable');
 update t100_private.g10_refund_progress set checks=12 where decision_id=d;
 perform pg_temp.assert_true((select safe_action='retry_limit_review' from public.t154_refund_recovery where decision_id=d),'limit reached');`);

scenario('Balance is admin-only and server-side',`
 perform pg_temp.expect_error(format('select public.t154_refund_balance(%L,%L)','${customer}','${id}'),'T154 forbidden');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','public.t154_refund_balance(uuid,uuid)','execute'),'no client role');
 perform pg_temp.assert_true(not has_function_privilege('authenticated','t100_private.g10_partial_used(uuid,timestamptz,uuid)','execute'),'helper private to clients');
 perform pg_temp.assert_true(not has_function_privilege('anon','t100_private.t154_refund_key(uuid,uuid)','execute'),'key private to clients');`);

// Found in Sandbox TEST 6: the admin screen reads the recovery view as service_role; function EXECUTE inside a view is
// checked against the querying role, so the view must be readable by service_role.
scenario('Recovery view is readable by service_role (admin screen)',`
 d:=pg_temp.dec(pg_temp.c1(),2000,0,false);
 execute 'set local role service_role';
 perform pg_temp.assert_true((select count(*)>=1 from public.t154_refund_recovery where decision_id=d),'service_role reads the recovery list');
 execute 'reset role';`);

// TEST 6: two different partial refunds for the same order at the same time. Only one may pass.
sql(setup+"select pg_temp.c2(); commit;");
const dec=(complaint,n)=>`select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='${complaint}'),'${id}',${n},'Concurrent partial',0,false)`;
const results=await race(dec('r2-test-complaint',2000),dec('r2-test-complaint-2',3000));
assert.equal(results.filter(x=>x.status==='fulfilled').length,1,'exactly one partial decision');
const loser=results.find(x=>x.status==='rejected');
assert.match(loser.reason.stderr,/second partial refund not allowed/);
assert.equal(sql("select count(*) from t154_refund_decisions"),'1');
assert.equal(sql("select count(*) from finance_iyzico_operations where operation='refund'"),'0');
console.log('TEST 6: concurrent partials on one order, exactly one decision PASS');
console.log('G10 single partial refund policy PASS');
