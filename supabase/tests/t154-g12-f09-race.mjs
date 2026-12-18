// T154 G12 F09 §7.4/§7.5: real two-session races on a disposable, network-less replica.
//  R1 customer cancel vs technician accept on the same broadcasting dispatch -> exactly one consistent outcome
//  R2 the distribution scheduler run twice at the same time -> no duplicate round, dispatch or candidate offer
// Usage: node supabase/tests/t154-g12-f09-race.mjs hizmetpey-t151-g7-08N
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile,execFileSync,spawn} from 'node:child_process';
import {promisify} from 'node:util';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const args=['exec','-i',c,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres','-v','t154_disposable=network-none-replica'];
const run=promisify(execFile);
const q=async sql=>(await run('docker',[...args,'-c',sql],{maxBuffer:1<<20})).stdout.trim();
const outcome=async sql=>{try{return {ok:true,value:await q(sql)};}catch(e){return {ok:false,error:String(e.stderr||e.message)};}};
const hold=sql=>new Promise((resolve,reject)=>{
 const ch=spawn('docker',[...args,'-c',`begin; ${sql}; select 'LOCKED'; select pg_sleep(2); commit;`]);
 let out='',err='',ready=false;
 ch.stdout.on('data',d=>{out+=d;if(!ready&&out.includes('LOCKED')){ready=true;resolve(ch);}});
 ch.stderr.on('data',d=>{err+=d;});
 ch.on('exit',code=>{if(!ready)reject(new Error(`lock session ${code}: ${err}`));});
});
const done=ch=>new Promise(r=>ch.exitCode!==null?r(ch.exitCode):ch.on('exit',r));

// Committed synthetic request with a broadcasting dispatch (PRE_AUTH evidence row, released by the product function).
async function request(label){
 const [cu,t1,t2,a]=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
 await q(`insert into auth.users(id) values('${cu}'),('${t1}'),('${t2}');
 insert into public.users(id,name,role,is_active,is_test) values('${cu}','G12 F09 customer','customer',true,true),('${t1}','G12 F09 tech 1','technician',true,true),('${t2}','G12 F09 tech 2','technician',true,true) on conflict(id) do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
 insert into public.customer_profiles(user_id) values('${cu}') on conflict(user_id) do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available) values('${t1}','approved',true),('${t2}','approved',true) on conflict(user_id) do update set approval_status='approved',is_available=true;
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select '${a}','${cu}','Adres 1','G12 isolated',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
 insert into public.technician_service_categories(technician_id,category_id,approval_status) select t,id,'approved' from public.service_categories,unnest(array['${t1}','${t2}']::uuid[]) t where code='painting';
 insert into public.technician_service_areas(technician_id,city_id) select t,(select id from public.cities order by id limit 1) from unnest(array['${t1}','${t2}']::uuid[]) t;`);
 const created=JSON.parse(await q(`select public.create_iyzico_payment_pending_service_request_v3('${cu}','painting','${a}','G12 F09 ${label}','G12 F09 race',
  'g12:local','g12:${label}:${randomUUID()}','{"schemaVersion":"1","category":"painting"}','immediate',null,'TRY',2000,0,2000,'{}','g12:${label}:${randomUUID()}:intent')`));
 const op='g12-f09-auth-'+randomUUID().replaceAll('-','');
 await q(`insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,operation,operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,lease_expires_at)
  values('${created.paymentIntentId}','${created.id}','${cu}','authorize','${op}','${op}','${op}',repeat('a',64),'succeeded',2000,'TRY','${created.id}','g12-pay-${created.id}','g12-item-${created.id}','PRE_AUTH',true,now());
  select public.finance_apply_iyzico_operation('${created.paymentIntentId}','${op}');select public.finance_release_iyzico_sandbox_request('${created.id}','${op}');`);
 const dispatch=await q(`select id from public.service_dispatches where service_request_id='${created.id}' and status='broadcasting' limit 1`);
 const offered=(await q(`select technician_id from public.service_dispatch_candidates where dispatch_id='${dispatch}' and status='offered' order by offered_at,id limit 1`));
 return {cu,req:created.id,intent:created.paymentIntentId,dispatch,tech:offered};
}

// R1: both sides wait on the request row, then race.
const r1=await request('r1');
assert.ok(r1.dispatch&&r1.tech,'R1 setup: broadcasting dispatch with an offered technician');
const pol=JSON.parse(await q(`select public.t100_cancellation_policy('${r1.req}','${r1.cu}')`));
assert.equal(pol.action,'cancel','R1 setup: free cancel available before acceptance');
const lock=await hold(`select id from public.service_requests where id='${r1.req}' for update`);
const [cancel,accept]=await Promise.all([
 outcome(`select public.t100_customer_cancel('${r1.req}','${r1.cu}','${pol.version}','G12 F09 race: musteri iptali')`),
 outcome(`select public.accept_service_dispatch('${r1.dispatch}','${r1.tech}','g12-f09-accept-${r1.req}')`)]);
assert.equal(await done(lock),0);
const st=JSON.parse(await q(`select json_build_object('req',(select status from public.service_requests where id='${r1.req}'),
 'jobs',(select count(*) from public.service_jobs where service_request_id='${r1.req}'),
 'active_jobs',(select count(*) from public.service_jobs where service_request_id='${r1.req}' and status in('assigned','in_progress')),
 'cancellations',(select count(*) from public.t100_cancellations where service_request_id='${r1.req}'),
 'finalizations',(select count(*) from public.t100_finalizations where service_request_id='${r1.req}'),
 'dispatch',(select status from public.service_dispatches where id='${r1.dispatch}'),
 'provider_ops',(select count(*) from public.finance_iyzico_operations where service_request_id='${r1.req}' and operation<>'authorize'),
 'ledger',(select count(*) from public.finance_ledger_entries where service_request_id='${r1.req}'))`));
const r1Line=`cancel=${cancel.ok?'ok':'refused:'+cancel.error.split('\n')[0]} accept=${accept.ok?'ok':'refused:'+accept.error.split('\n')[0]} ${JSON.stringify(st)}`;
// Exactly one consistent outcome; never a cancellation next to a live job, never two finalizations, no money moved here.
assert.ok(cancel.ok||accept.ok,'R1 at least one side succeeds');
assert.ok(st.finalizations<=1&&st.cancellations<=1,'R1 no duplicate finalization/cancellation');
assert.ok(!(st.cancellations===1&&st.active_jobs>0&&st.dispatch==='accepted'&&st.finalizations===1&&!accept.ok),'R1 coherent');
if(st.cancellations===1)assert.equal(st.active_jobs,0,'R1 cancelled request keeps no live job');
if(st.active_jobs===1)assert.equal(st.cancellations,0,'R1 accepted job has no cancellation');
assert.equal(st.provider_ops,0,'R1 DB race issues no provider operation');
assert.equal(st.ledger,0,'R1 no ledger entry');
console.log('R1 cancel vs accept:',r1Line);

// R1b: the accept is queued first, the cancel 300 ms later, both behind the same row lock.
const r1b=await request('r1b');
const pol2=JSON.parse(await q(`select public.t100_cancellation_policy('${r1b.req}','${r1b.cu}')`));
const lock2=await hold(`select id from public.service_requests where id='${r1b.req}' for update`);
const accP=outcome(`select public.accept_service_dispatch('${r1b.dispatch}','${r1b.tech}','g12-f09-accept-${r1b.req}')`);
await new Promise(r=>setTimeout(r,300));
const canP=outcome(`select public.t100_customer_cancel('${r1b.req}','${r1b.cu}','${pol2.version}','G12 F09 race: musteri iptali')`);
const [acc2,can2]=await Promise.all([accP,canP]);
assert.equal(await done(lock2),0);
const st2=JSON.parse(await q(`select json_build_object('active_jobs',(select count(*) from public.service_jobs where service_request_id='${r1b.req}' and status in('assigned','in_progress')),
 'cancellations',(select count(*) from public.t100_cancellations where service_request_id='${r1b.req}'),
 'finalizations',(select count(*) from public.t100_finalizations where service_request_id='${r1b.req}'),
 'provider_ops',(select count(*) from public.finance_iyzico_operations where service_request_id='${r1b.req}' and operation<>'authorize'))`));
console.log('R1b accept-first:',`accept=${acc2.ok?'ok':'refused:'+acc2.error.split('\\n')[0]} cancel=${can2.ok?'ok':'refused:'+can2.error.split('\\n')[0]}`,JSON.stringify(st2));
assert.ok(acc2.ok||can2.ok,'R1b one side succeeds');
assert.ok(st2.finalizations<=1&&st2.cancellations<=1,'R1b no duplicate');
if(st2.cancellations===1&&st2.active_jobs>0){
 // cancellation after acceptance is a policy-driven cancel of the job, never a second finalization
 assert.equal(st2.finalizations,1,'R1b cancel after accept is one finalization');}
assert.equal(st2.provider_ops,0,'R1b no provider operation');

// R2: the scheduler twice at once on an expired round.
const r2=await request('r2');
await q(`update public.service_distribution_cycles set next_round_at=now()-interval '1 minute' where service_request_id='${r2.req}';`);
await q(`update public.service_dispatches set expires_at=now()-interval '1 minute' where id='${r2.dispatch}';
 update public.service_dispatch_candidates set expires_at=now()-interval '1 minute' where dispatch_id='${r2.dispatch}' and expires_at is not null`).catch(()=>q(`update public.service_dispatches set expires_at=now()-interval '1 minute' where id='${r2.dispatch}'`));
const snap=async()=>JSON.parse(await q(`select json_build_object('dispatches',(select count(*) from public.service_dispatches where service_request_id='${r2.req}'),
 'broadcasting',(select count(*) from public.service_dispatches where service_request_id='${r2.req}' and status='broadcasting'),
 'offers',(select count(*) from public.service_dispatch_candidates c join public.service_dispatches d on d.id=c.dispatch_id where d.service_request_id='${r2.req}'),
 'dup_offers',(select count(*) from (select c.technician_id,c.dispatch_id from public.service_dispatch_candidates c join public.service_dispatches d on d.id=c.dispatch_id where d.service_request_id='${r2.req}' group by 1,2 having count(*)>1) x),
 'round',(select coalesce(max(current_round),0) from public.service_distribution_cycles where service_request_id='${r2.req}'),
 'cycles',(select count(*) from public.service_distribution_cycles where service_request_id='${r2.req}'))`));
const before=await snap();
const runs=await Promise.all([outcome('select public.run_service_distribution_automation()'),outcome('select public.run_service_distribution_automation()')]);
const after=await snap();
const again=await outcome('select public.run_service_distribution_automation()');
const after2=await snap();
console.log('R2 scheduler x2:',JSON.stringify({before,runs:runs.map(r=>r.ok?'ok':'err:'+r.error.slice(0,80)),after,third:again.ok,after2}));
assert.ok(runs.every(r=>r.ok)||runs.filter(r=>r.ok).length===1&&/lock|serializ|already/i.test(runs.find(r=>!r.ok).error),'R2 runs complete or one yields');
assert.equal(after.dup_offers,0,'R2 no duplicate candidate offer');
assert.ok(after.broadcasting<=1,'R2 at most one live dispatch');
assert.ok(after.cycles<=1,'R2 one cycle per request');
assert.ok(after.round-before.round<=1,'R2 the round advanced at most once');
assert.deepEqual(after2.dispatches,after.dispatches,'R2 an immediate re-run creates no new dispatch');
console.log('G12 F09 races: cancel-vs-accept single outcome, scheduler re-run idempotent PASS');
