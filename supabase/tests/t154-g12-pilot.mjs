// T154 G12 F07/F09: explicit pilot designation on a disposable network-less replica.
// A new synthetic TEST order that the G10 automatic scope enrolled can be designated; real, old, manually scoped
// or finalized orders cannot. Only a designated order passes the target-quote and dispatcher gates, and only for
// the designated feature. Rollback restores the title-only definitions; reapply gives the same definitions.
// Usage: node supabase/tests/t154-g12-pilot.mjs hizmetpey-t151-g7-08N
import {readFileSync} from 'node:fs';
import {execFile,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const psql=input=>new Promise((ok,ko)=>{const p=execFile('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin',
 '-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],(e,out,err)=>e?ko(Object.assign(e,{message:err||e.message})):ok(out.trim()));p.stdin.end(input);});
const one=async s=>(await psql(s)).split('\n').pop();
const P='12120000-0000-4000-8000-';
const id=n=>P+String(n).padStart(12,'0');
const [cust,real,tech]=[id(1),id(2),id(3)];
// r1 extra, r2 real customer, r3 two days old, r4 finalized, r5 manual scope, r6/r8 dispatch only, r7 not designated
const fixture=`
update public.finance_runtime_config set merchant_model='marketplace',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
set local session_replication_role=replica;
insert into auth.users(id) values('${cust}'),('${real}'),('${tech}');
insert into public.users(id,name,role,is_active,is_test) values('${cust}','G12 test customer','customer',true,true),
 ('${real}','G12 real customer','customer',true,false),('${tech}','G12 test technician','technician',true,true);
insert into public.service_requests(id,customer_id,issue_title,status,created_at) values
 ('${id(101)}','${cust}','Koltuk Yıkama','pending',now()),('${id(102)}','${real}','Koltuk Yıkama','pending',now()),
 ('${id(103)}','${cust}','Koltuk Yıkama','pending',now()-interval '2 days'),('${id(104)}','${cust}','Koltuk Yıkama','pending',now()),
 ('${id(105)}','${cust}','Koltuk Yıkama','pending',now()),('${id(106)}','${cust}','Koltuk Yıkama','pending',now()),
 ('${id(107)}','${cust}','Koltuk Yıkama','pending',now()),('${id(108)}','${cust}','Koltuk Yıkama','pending',now());
insert into public.finance_payment_intents(id,service_request_id,quote_id,customer_id,provider,environment,purpose,status,currency,amount,authorized_amount,creation_idempotency_key)
 select ('${P}'||lpad((200+n)::text,12,'0'))::uuid,('${P}'||lpad((100+n)::text,12,'0'))::uuid,gen_random_uuid(),case n when 2 then '${real}'::uuid else '${cust}'::uuid end,
  'iyzico','sandbox','initial','authorized','TRY',2645,2645,'g12-pilot-'||n from generate_series(1,8) n;
insert into t100_private.g8_scope(intent_id,deduction_checked,evidence_reference,enrolled_by)
 select ('${P}'||lpad((200+n)::text,12,'0'))::uuid,false,'G12-test-'||n,case n when 5 then 'manual' else 'g10_auto' end from generate_series(1,8) n where n<>2;
insert into public.t100_finalizations(service_request_id,source,action,amount,state) values('${id(104)}','customer_cancel','cancel',0,'pending');
insert into public.service_jobs(id,service_request_id,technician_id,status) values('${id(301)}','${id(101)}','${tech}','assigned'),('${id(308)}','${id(108)}','${tech}','assigned');
insert into public.service_quotes(id,service_request_id,version,status,subtotal,total_amount) values('${id(506)}','${id(106)}',1,'offered',2645,2645),('${id(507)}','${id(107)}',1,'offered',2645,2645);
insert into public.service_distribution_cycles(id,service_request_id,quote_id,status,current_round,next_round_at) values
 ('${id(406)}','${id(106)}','${id(506)}','active',3,now()-interval '1 minute'),('${id(407)}','${id(107)}','${id(507)}','active',3,now()-interval '1 minute');
set local session_replication_role=origin;
create function pg_temp.err(s text) returns text language plpgsql as $f$ begin execute s; return 'ok'; exception when others then return sqlerrm; end $f$;
create function pg_temp.d(r uuid,f text[]) returns text language sql as $f$ select pg_temp.err(format('select public.t154_designate_pilot(%L,%L,%L)',r,f,'G12 pilot test'))$f$;
`;
const defs=`select md5(pg_get_functiondef('public.t154_test_extra(uuid,uuid,numeric,text,text,jsonb)'::regprocedure))||':'||
 md5(pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure))||':'||(to_regclass('t100_private.g12_pilot') is not null)||':'||
 (to_regprocedure('public.t154_designate_pilot(uuid,text[],text)') is not null)`;

const applied=await one(defs);
assert.match(applied,/:true:true$/);

// 1. Designation scope, idempotency and conflicts.
assert.equal((await psql(`begin;${fixture}
 select concat_ws('|',
  (select public.t154_designate_pilot('${id(101)}',array['extra','dispatch'],'G12 pilot test')),
  (select public.t154_designate_pilot('${id(101)}',array['dispatch','extra'],'G12 pilot test')),
  pg_temp.d('${id(101)}',array['extra']),pg_temp.d('${id(102)}',array['extra']),pg_temp.d('${id(103)}',array['extra']),
  pg_temp.d('${id(104)}',array['extra']),pg_temp.d('${id(105)}',array['extra']),pg_temp.d('${id(107)}',array['refund']),
  pg_temp.d('${id(107)}',array[]::text[]),pg_temp.d('${id(107)}',array['extra','extra','dispatch']));
  select count(*) from t100_private.g12_pilot;rollback;`)).split('\n').slice(-2).join('|'),
 'designated|already|G12 pilot conflict|G12 pilot scope|G12 pilot scope|G12 pilot scope|G12 pilot scope|G12 pilot features|G12 pilot features|G12 pilot features|1');
console.log('designation scope, idempotency and conflict PASS');

// 2. Runtime gate.
assert.equal(await one(`begin;${fixture}
 update public.finance_runtime_config set iyzico_sandbox_enabled=false where id=1;
 select pg_temp.d('${id(101)}',array['extra']);rollback;`),'G12 pilot runtime');
console.log('runtime gate PASS');

// 3. Feature gates: the target quote only for 'extra', the dispatcher only for 'dispatch'.
const extra=j=>`pg_temp.err($q$select public.t154_test_extra('${j}','${tech}',1500,'G12 pilot gate test reason text','g12-pilot-key',
 '[]'::jsonb)$q$)`;
const gates=(await one(`begin;${fixture}
 select public.t154_designate_pilot('${id(101)}',array['extra'],'G12 pilot test');
 select public.t154_designate_pilot('${id(106)}',array['dispatch'],'G12 pilot test');
 select public.t154_designate_pilot('${id(108)}',array['dispatch'],'G12 pilot test');
 select t100_private.g8_dispatch();
 select concat_ws('|',${extra(id(301))},${extra(id(308))},
  (select status from public.service_distribution_cycles where id='${id(406)}'),
  (select status from public.service_distribution_cycles where id='${id(407)}'),
  (select count(*) from public.finance_reconciliation_issues where service_request_id='${id(106)}' and code='g8_free_cancellation_review'),
  (select count(*) from public.finance_reconciliation_issues where service_request_id='${id(107)}'));rollback;`)).split('|');
assert.notEqual(gates[0],'G8 test scope');
assert.equal(gates[1],'G8 test scope');
assert.deepEqual(gates.slice(2),['exhausted','active','1','0']);
console.log('feature gates PASS (extra passes the scope gate and stops at',JSON.stringify(gates[0]),')');

// 4. Privileges.
assert.equal(await one(`select concat_ws(':',has_function_privilege('service_role','public.t154_designate_pilot(uuid,text[],text)','execute'),
 has_function_privilege('authenticated','public.t154_designate_pilot(uuid,text[],text)','execute'),
 has_function_privilege('anon','public.t154_designate_pilot(uuid,text[],text)','execute'),
 has_table_privilege('service_role','t100_private.g12_pilot','select'),has_table_privilege('authenticated','t100_private.g12_pilot','select'))`),
 't:f:f:f:f');
console.log('privileges PASS');

// 5. Rollback restores title-only definitions; reapply is identical.
await psql(`begin;${readFileSync('supabase/hosted-test/rollback/20261223110000_t154_g12_pilot_scope.rollback.sql','utf8')}commit;`);
const rolled=await one(defs);
assert.match(rolled,/:false:false$/);
assert.equal(await one(`select (position('g12_pilot' in pg_get_functiondef('public.t154_test_extra(uuid,uuid,numeric,text,text,jsonb)'::regprocedure))
 +position('g12_pilot' in pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure)))::text`),'0');
await psql(`begin;${readFileSync('supabase/migrations/20261223110000_t154_g12_pilot_scope.sql','utf8')}commit;`);
assert.equal(await one(defs),applied);
console.log('applied',applied.split(':').slice(0,2).join(':'),'rollback',rolled.split(':').slice(0,2).join(':'),'reapply identical PASS');
