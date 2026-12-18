// T154 G11 F06: finance alerts in the TEST watch, one per real problem. Network-less replica only.
// Time is simulated by moving the watch's own first_at/last_seen and the source rows' created_at back; the watch
// function itself is the real one. Two-session lock check uses two real psql sessions.
import {readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']}).toString();
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
const i='15450000-0000-4000-8000-000000000201', sr='15450000-0000-4000-8000-000000000101', cu='15450000-0000-4000-8000-000000000001';
const helpers=`end $$;
insert into t100_private.g8_scope values('${i}',false,'g11-watch-test');
create function pg_temp.tick() returns int language sql as 'select public.t154_test_watch()';
create function pg_temp.alerts(r text) returns text language sql as $f$
 select coalesce(string_agg(level||'@'||episode||case when resolved_at is null then '' else '/r' end,',' order by episode,
  array_position(array['review','finance','critical'],level)),'') from public.t154_test_inbox where watch_ref=r $f$;
create function pg_temp.age(r text,m int) returns void language sql as $f$
 update t100_private.g8_watch set first_at=first_at-make_interval(mins=>m) where ref=r $f$;
create function pg_temp.quiet(r text,m int) returns void language sql as $f$
 update t100_private.g8_watch set last_seen=last_seen-make_interval(mins=>m) where ref=r $f$;
create function pg_temp.issue(code text,ago interval) returns uuid language plpgsql as $f$ declare v uuid; begin
 insert into public.finance_reconciliation_issues(service_request_id,intent_id,code,created_at)
 values('${sr}','${i}',code,clock_timestamp()-ago) returning id into v; return v; end $f$;
create function pg_temp.pay(op text,st text,ago interval,lease interval default '0') returns uuid language plpgsql as $f$ declare v uuid; begin
 set local session_replication_role=replica;
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,provider,environment,operation,operation_id,
  business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,signature_verified,retryable,
  lease_expires_at,created_at,claim_token,job_id,payment_transaction_id)
 values('${i}','${sr}','${cu}','iyzico','sandbox',op,'g11-'||op||'-'||left(gen_random_uuid()::text,8),'g11:'||op||':'||left(gen_random_uuid()::text,8),
  'g11-conv-'||left(gen_random_uuid()::text,8),repeat('c',64),st,10.00,'TRY','basket-g11','pay-r1',false,false,
  clock_timestamp()-lease,clock_timestamp()-ago,case when st='in_flight' then gen_random_uuid() end,'15450000-0000-4000-8000-000000000301','ptx-g11') returning id into v;
 set local session_replication_role=origin; return v; end $f$;
create function pg_temp.read(item uuid,st text,ago interval) returns uuid language plpgsql as $f$ declare v uuid; begin
 set local session_replication_role=replica;
 insert into public.finance_marketplace_operations(intent_id,item_id,environment,operation,operation_id,business_operation_key,
  conversation_id,fingerprint,attempt,state,lease_expires_at,created_at,error_code,signature_verified,
  observed_payment_transaction_id,observed_transaction_status,observed_phase,observed_price_minor,observed_paid_minor)
 values('${i}',item,'sandbox','item_retrieve','g11r-'||left(gen_random_uuid()::text,8),'g11r:'||left(gen_random_uuid()::text,8),
  'g11r-conv-'||left(gen_random_uuid()::text,8),repeat('d',64),1,st,clock_timestamp(),clock_timestamp()-ago,
  case when st='unknown' then 'invalid_item_amount' end,st='succeeded',
  case when st='succeeded' then 'ptx-g11' end,case when st='succeeded' then 1 end,case when st='succeeded' then 'POST_AUTH' end,
  case when st='succeeded' then 10000 end,case when st='succeeded' then 10000 end) returning id into v;
 set local session_replication_role=origin; return v; end $f$;`;
let n=0;
const scenario=(name,body)=>{sql(base+helpers+`
do $$ declare a uuid; b uuid; c uuid; it uuid:=gen_random_uuid(); r text; m int; begin
${body}
end $$; rollback;`);console.log(name,'PASS');n++;};

scenario('Levels: review at 10, finance at 12, critical at 15 minutes, each exactly once',`
 a:=pg_temp.issue('g11_probe',interval '9 minutes 50 seconds'); r:='issue/'||a;
 perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='','none before 10 min');
 perform pg_temp.age(r,1); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','review at 10');
 perform pg_temp.tick(); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','repeated ticks add nothing');
 perform pg_temp.age(r,1); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','not finance at 11');
 perform pg_temp.age(r,1); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1','finance at 12');
 perform pg_temp.age(r,2); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1','not critical at 14');
 perform pg_temp.age(r,1); perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1,critical@1','critical at 15');
 perform pg_temp.tick(); perform pg_temp.assert_true((select count(*)=3 from public.t154_test_inbox where watch_ref=r),'exactly three');`);

scenario('Solved before a threshold: no alert, the watch closes after two quiet minutes, history kept',`
 a:=pg_temp.issue('g11_probe',interval '11 minutes'); r:='issue/'||a;
 perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','review');
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp() where id=a;
 perform pg_temp.age(r,2); perform pg_temp.tick();
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','no finance alert after it was solved, even past 12 min');
 perform pg_temp.assert_true((select closed_at is null from t100_private.g8_watch where ref=r),'grace: still open one tick later');
 perform pg_temp.quiet(r,3); perform pg_temp.tick();
 perform pg_temp.assert_true((select closed_at is not null from t100_private.g8_watch where ref=r),'closed after quiet minutes');
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1/r','alert kept and marked resolved');
 b:=pg_temp.issue('g11_probe2',interval '5 minutes');
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp() where id=b;
 perform pg_temp.tick(); perform pg_temp.assert_true(not exists(select from t100_private.g8_watch where ref='issue/'||b),'solved before first tick: never watched');`);

scenario('Repeated failed reads of one item are one watch; a later signed read closes it; a new failure is a new episode',`
 a:=pg_temp.read(it,'unknown',interval '20 minutes'); b:=pg_temp.read(it,'unknown',interval '16 minutes'); c:=pg_temp.read(it,'unknown',interval '11 minutes');
 perform pg_temp.tick();
 perform pg_temp.assert_true((select count(*)=1 from t100_private.g8_watch w join public.finance_marketplace_operations o on w.ref='market/'||o.id where o.item_id=it),'one watch for three failed reads');
 r:='market/'||a; perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1,critical@1','alerts once, from the first failure');
 perform pg_temp.read(it,'unknown',interval '1 minute'); perform pg_temp.tick();
 perform pg_temp.assert_true((select count(*)=1 from t100_private.g8_watch w join public.finance_marketplace_operations o on w.ref='market/'||o.id where o.item_id=it),'a fourth retry adds no watch');
 perform pg_temp.assert_true((select count(*)=3 from public.t154_test_inbox),'and no alert');
 perform pg_temp.read(it,'succeeded',interval '0'); perform pg_temp.tick(); perform pg_temp.quiet(r,3); perform pg_temp.tick();
 perform pg_temp.assert_true((select closed_at is not null from t100_private.g8_watch where ref=r),'signed successful read closes it');
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1/r,finance@1/r,critical@1/r','history kept');
 b:=pg_temp.read(it,'unknown',interval '0'); perform pg_temp.tick();
 perform pg_temp.assert_true(exists(select from t100_private.g8_watch where ref='market/'||b and closed_at is null),'new failure after success: new watch');
 perform pg_temp.age('market/'||b,10); perform pg_temp.tick();
 perform pg_temp.assert_true(pg_temp.alerts('market/'||b)='review@1','new episode alerts on its own clock');
 c:=pg_temp.read(gen_random_uuid(),'unknown',interval '0'); perform pg_temp.tick();
 perform pg_temp.assert_true(exists(select from t100_private.g8_watch where ref='market/'||c),'another item is not hidden');`);

scenario('An iyzico_<op>_unknown issue and its payment operation are one watch until both are resolved',`
 a:=pg_temp.pay('capture','unknown',interval '13 minutes'); b:=pg_temp.issue('iyzico_capture_unknown',interval '13 minutes'); r:='payment/'||a;
 perform pg_temp.tick();
 perform pg_temp.assert_true((select count(*)=1 from t100_private.g8_watch where ref not like 'market/%'),'one watch');
 perform pg_temp.assert_true(not exists(select from t100_private.g8_watch where ref='issue/'||b),'no separate issue watch');
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1','alerts once');
 set local session_replication_role=replica; update public.finance_iyzico_operations set state='succeeded',signature_verified=true,claim_token=null where id=a; set local session_replication_role=origin;
 perform pg_temp.quiet(r,3); perform pg_temp.tick();
 perform pg_temp.assert_true((select closed_at is null from t100_private.g8_watch where ref=r),'issue still open keeps the same watch open');
 perform pg_temp.assert_true((select count(*)=1 from t100_private.g8_watch where ref not like 'market/%'),'still one watch');
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp() where id=b;
 perform pg_temp.tick(); perform pg_temp.quiet(r,3); perform pg_temp.tick();
 perform pg_temp.assert_true((select closed_at is not null from t100_private.g8_watch where ref=r),'closed when both are resolved');`);

scenario('Different real problems are not merged: a payout mismatch and a stuck refund keep their own alerts',`
 a:=pg_temp.issue('marketplace_payout_mismatch',interval '1 minute'); b:=pg_temp.pay('refund','unknown',interval '12 minutes');
 c:=pg_temp.issue('iyzico_cancel_unknown',interval '12 minutes');
 perform pg_temp.tick();
 perform pg_temp.assert_true(pg_temp.alerts('issue/'||a)='critical@1','mismatch is urgent: critical at once');
 perform pg_temp.assert_true(pg_temp.alerts('payment/'||b)='review@1,finance@1','refund watched on its own');
 perform pg_temp.assert_true(pg_temp.alerts('issue/'||c)='review@1,finance@1','an unknown-issue without its operation keeps its own watch');`);

scenario('A problem that comes back after its watch closed is watched again as a new episode',`
 a:=pg_temp.issue('g11_probe',interval '16 minutes'); r:='issue/'||a;
 perform pg_temp.tick(); perform pg_temp.assert_true(pg_temp.alerts(r)='review@1,finance@1,critical@1','episode 1');
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp() where id=a;
 perform pg_temp.quiet(r,3); perform pg_temp.tick();
 update public.finance_reconciliation_issues set status='open',resolved_at=null where id=a;
 perform pg_temp.tick();
 perform pg_temp.assert_true((select episode=2 and closed_at is null from t100_private.g8_watch where ref=r),'reopened as episode 2');
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1/r,finance@1/r,critical@1/r','no instant alerts; episode 1 kept');
 perform pg_temp.age(r,10); perform pg_temp.tick();
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1/r,finance@1/r,critical@1/r,review@2','episode 2 on its own clock');`);

scenario('A lease that renews for one tick does not restart the clock',`
 a:=pg_temp.pay('refund','in_flight',interval '9 minutes',interval '1 minute'); r:='payment/'||a;
 perform pg_temp.tick(); perform pg_temp.assert_true(exists(select from t100_private.g8_watch where ref=r),'expired lease watched');
 update public.finance_iyzico_operations set lease_expires_at=clock_timestamp()+interval '1 minute' where id=a;
 perform pg_temp.quiet(r,1); perform pg_temp.tick();
 perform pg_temp.assert_true((select closed_at is null and episode=1 from t100_private.g8_watch where ref=r),'renewed for one tick: still open');
 update public.finance_iyzico_operations set lease_expires_at=clock_timestamp()-interval '1 second' where id=a;
 perform pg_temp.age(r,1); perform pg_temp.tick();
 perform pg_temp.assert_true(pg_temp.alerts(r)='review@1','clock kept: review at 10 min of the first sighting');`);

scenario('Booked full refund close block stays silent (G10 rule kept)',`
 perform pg_temp.assert_true(position('full_refund_closed' in pg_get_functiondef('public.t154_test_watch()'::regprocedure))>0,'G10 exclusion kept');
 perform pg_temp.assert_true(position('make_interval(mins=>m)' in pg_get_functiondef('t100_private.g8_levels(interval,boolean)'::regprocedure))>0,'levels function unchanged');`);

// Two schedulers at once: the second tick gets nothing while the first holds the watch lock.
{
 const hold=spawn('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1']);
 let out='';hold.stdout.on('data',d=>out+=d);
 hold.stdin.write("begin; select pg_advisory_xact_lock(154,804); select 'held'; select pg_sleep(300); commit;\n");hold.stdin.end();
 for(let k=0;k<40&&!out.includes('held');k++)await new Promise(r=>setTimeout(r,250));
 assert.ok(out.includes('held'),'lock holder started');
 const second=sql(base+helpers+` select 'second='||public.t154_test_watch(); rollback;`);
 assert.match(second,/second=0/);
 sql("select pg_terminate_backend(pid) from pg_stat_activity where query like '%pg_sleep(300)%' and pid<>pg_backend_pid();");hold.kill();
 console.log('Two concurrent schedulers: the second tick does nothing while the first runs PASS');n++;
}
console.log(`G11 F06 watch: ${n} scenarios PASS`);
