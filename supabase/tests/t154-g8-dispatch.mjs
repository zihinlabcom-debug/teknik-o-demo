// Reuse the G7 transaction fixture and real refund RPCs. Never target hosted DBs.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('insert into public.finance_submerchants(environment,role,external_id')[0];
for(const state of ['pending','unknown','verified']){
 const fixture=base.replace("'customer_yes','distribute',100.00","'customer_cancel','cancel',0.00")
  .replace("'verified',clock_timestamp()),",state==='verified'?"'verified',clock_timestamp()),":"'"+state+"',null),");
 sql(fixture+`
 select pg_temp.expect_error($q$insert into public.service_jobs(service_request_id,technician_id,status)
 values('15450000-0000-4000-8000-000000000101','15450000-0000-4000-8000-000000000002','assigned')$q$,'G8 cancellation fence');
 select pg_temp.expect_error($q$insert into public.service_distribution_cycles(service_request_id,status)
 values('15450000-0000-4000-8000-000000000101','active')$q$,'G8 cancellation fence');
 select t100_private.g8_dispatch();
 select pg_temp.assert_true(t100_private.g8_round('15450000-0000-4000-8000-000000000101')=0,'no round');
 rollback;`);
 console.log(state,'assignment and cycle fence PASS');
}
