// T154 G11 2.1/2.2: real process faults around a reviewed partial refund, on a disposable network-less replica.
// Unlike t154-g10-refund.mjs (one rolled-back transaction per scenario) every step here is committed and the faults
// are real: a server process is terminated in the middle of a write (pg_terminate_backend) and the database server
// itself is restarted (docker restart). The provider is never contacted; the refund "answer" is the signed proof the
// real application would hand to the step RPC. Usage: node supabase/tests/t154-g11-crash.mjs hizmetpey-t151-g7-08N
import {readFileSync} from 'node:fs';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const psql=(input,app='g11')=>new Promise((ok,ko)=>{const p=execFile('docker',['exec','-i','-e','PGAPPNAME='+app,c,'psql','-X','-qAt','-U','supabase_admin',
 '-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],(e,out,err)=>e?ko(Object.assign(e,{stderr:err})):ok(out.trim()));p.stdin.end(input);});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const fixture=readFileSync('supabase/tests/t154-r2-journal.mjs','utf8').split('const checks=`')[1].split('set local session_replication_role=origin;')[0];
const admin='15450000-0000-4000-8000-0000000000a1',id='15450000-0000-4000-8000-000000000201';
const helpers=`
create function pg_temp.st(s text,d uuid,i jsonb default '{}') returns jsonb language sql as $f$ select public.t154_review_step(s,d,'${admin}',i)$f$;
create function pg_temp.age(d uuid) returns void language sql as $f$
 update t100_private.g10_refund_progress set updated_at=clock_timestamp()-interval '3 minutes' where decision_id=d$f$;
create function pg_temp.proof(op text,amount text) returns jsonb language sql as $f$
 select jsonb_build_object('operationId',op,'conversationId',op,'paymentId','pay-r1','paymentTransactionId','ptx-r1','provider','iyzico',
  'operation','refund','signatureVerified',true,'outcome','succeeded','money',jsonb_build_object('amount',amount,'currency','TRY'))$f$;
create function pg_temp.book(d uuid,op text,remaining bigint) returns jsonb language sql as $f$
 select pg_temp.st('book',d,jsonb_build_object('operation',op,'item','ptx-r1','deduction',0,'transfer','not_approved','reference','signed-item-'||op,'remaining',remaining))$f$;
`;
const q=s=>psql(helpers+s);
const one=async s=>(await q(s)).split('\n').pop();
const killWhileWriting=async(body,app)=>{
 // the write runs, then the session holds its open transaction; the server process is terminated before commit
 const victim=psql(helpers+`begin; ${body}; select pg_sleep(30); commit;`,app).then(()=>'committed',e=>String(e.stderr||e.message));
 let held=false;
 for(let n=0;n<100&&!held;n++){held=(await one(`select count(*) from pg_stat_activity where application_name='${app}' and wait_event='PgSleep'`))==='1';if(!held)await new Promise(r=>setTimeout(r,100));}
 assert.ok(held,app+' reached its uncommitted write');
 assert.equal(await one(`select count(*) from (select pg_terminate_backend(pid) t from pg_stat_activity where application_name='${app}') x where t`),'1');
 const outcome=await victim;
 assert.notEqual(outcome,'committed');
 assert.match(outcome,/terminat|server closed|connection/i);
};
const restart=async()=>{
 execFileSync('docker',['restart','-t','5',c]);
 for(let n=0;n<60;n++){try{if((await psql('select 1'))==='1')return;}catch{}await new Promise(r=>setTimeout(r,1000));}
 throw Error('database did not come back');
};
const books=()=>one(`select (select count(*) from t154_marketplace_adjustments)||':'||(select count(*) from finance_marketplace_ledger_entries)||':'||
 (select count(*) from t154_adjustment_lines)||':'||(select count(*) from finance_ledger_entries)`);
const stage=d=>one(`select stage from t100_private.g10_refund_progress where decision_id='${d}'`);
const counts=d=>one(`select (select count(*) from t154_marketplace_adjustments where decision_id='${d}')||':'||
 (select count(*) from finance_iyzico_operations where intent_id='${id}' and operation='refund')||':'||
 (select count(*) from finance_iyzico_operations where intent_id='${id}' and operation='refund' and state='succeeded')`);

assert.equal(await one('select count(*) from finance_payment_intents'),'0');
// committed fixture (the A5 base plus the R2 transaction fixture), then a reviewed 20 TL partial decision
await psql(base+'end $$;'+fixture+'set local session_replication_role=origin; end $$; commit;');
const d=await one(`select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',2000,'Synthetic refund',0,false)`);
const op=await one(`select pg_temp.st('open','${d}','{"writeAhead":true}')->>'operationId'`);
const tok=await one(`select pg_temp.st('claim','${d}')->>'claimToken'`);
assert.equal(await stage(d),'claimed');

// 1. Crash after the share update was recorded and before the refund was dispatched (worker killed mid-mark)
await q(`select pg_temp.st('mark','${d}','{"stage":"share_updating","before":"7000"}'); select pg_temp.st('mark','${d}','{"stage":"share_confirmed","share":"5000"}')`);
await killWhileWriting(`select pg_temp.st('mark','${d}','{"stage":"dispatching"}')`,'g11-kill-dispatch');
assert.equal(await stage(d),'share_confirmed','the uncommitted dispatch mark is gone');
await restart();
await q(`select pg_temp.age('${d}')`);
assert.equal(await one(`select public.t154_review_step('next')->>'mode'`),'resume','never dispatched: safe resume, the share is not reduced again');
assert.equal(await counts(d),'0:1:0','no adjustment, one reservation, nothing succeeded');
console.log('Crash after share update, before dispatch + server restart: resume only, no second deduction PASS');

// 2. Crash after the refund was sent and before its result was recorded (response lost): never re-sent
await q(`select pg_temp.st('mark','${d}','{"stage":"dispatching"}')`);
await killWhileWriting(`select pg_temp.st('apply','${d}',jsonb_build_object('token','${tok}','proof',pg_temp.proof('${op}','20.00')))`,'g11-kill-apply');
assert.equal(await stage(d),'dispatching','the lost answer was not recorded');
await restart();
await q(`select pg_temp.age('${d}')`);
assert.equal(await one(`select public.t154_review_step('next')->>'mode'`),'ambiguous','dispatched without an answer is ambiguous');
await assert.rejects(q(`select pg_temp.st('resume','${d}')`),/G10 resume unavailable/);
await assert.rejects(q(`select pg_temp.st('mark','${d}','{"stage":"dispatching"}')`),/G10 dispatch refused/);
assert.equal(await one(`select state from finance_iyzico_operations where operation_id='${op}'`),'in_flight','financial lock kept');
await assert.rejects(q(`select public.t154_decide_reviewed('${admin}',(select id from service_complaints where idempotency_key='r2-test-complaint'),'${id}',3000,'Another',0,false)`),/T154/);
console.log('Crash after dispatch, before the answer was recorded + restart: ambiguous, never re-sent, lock kept PASS');

// 3. The signed answer arrives late (delayed response): recorded once, a replay changes nothing
await q(`select pg_temp.st('apply','${d}',jsonb_build_object('token','${tok}','proof',pg_temp.proof('${op}','20.00')))`);
assert.equal(await stage(d),'applied');
await q(`select pg_temp.st('apply','${d}',jsonb_build_object('token','${tok}','proof',pg_temp.proof('${op}','20.00')))`).catch(()=>undefined);
assert.equal(await counts(d),'0:1:1','one succeeded refund');

// 4. Crash during the ledger booking: the whole journal is atomic; after a restart it is booked exactly once
const before=await books();
await killWhileWriting(`select pg_temp.book('${d}','${op}',5000)`,'g11-kill-book');
assert.equal(await stage(d),'applied');
assert.equal(await books(),before,'no partial journal line from the killed booking');
await restart();
await q(`select pg_temp.age('${d}')`);
assert.equal(await one(`select public.t154_review_step('next')->>'mode'`),'book','an applied refund is resumed as a booking');
const j1=await one(`select pg_temp.book('${d}','${op}',5000)`);
const j2=await one(`select pg_temp.book('${d}','${op}',5000)`);
assert.equal(j1,j2,'booking replay returns the same journal');
assert.equal(await stage(d),'booked');
assert.equal(await counts(d),'1:1:1','exactly one deduction, one refund');
assert.equal(await one(`select technician_minor||':'||platform_minor from t154_marketplace_adjustments where decision_id='${d}'`),'2000:0','commission kept, one deduction');
assert.notEqual(await books(),before,'the booking wrote its journal');
const after=await books();
await q(`select pg_temp.book('${d}','${op}',5000)`);
assert.equal(await books(),after,'a third replay writes nothing');
assert.equal(await one(`select public.t154_review_step('next')`),'','nothing left to do');
console.log('Crash during ledger booking + restart: atomic, booked exactly once, replay safe PASS');
console.log('G11 crash and response-loss PASS');
