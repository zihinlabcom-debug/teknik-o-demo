// Reuse the G7 transaction fixture and real refund RPCs. Never target hosted DBs.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- §2.5 gates')[0];
sql(base+`end $$;
do $$
declare i uuid:='15450000-0000-4000-8000-000000000201';
begin
 perform pg_temp.assert_true((select count(*)=0 from t100_private.g8_levels(interval '599 seconds',false)),'early');
 perform pg_temp.assert_true((select count(*)=1 from t100_private.g8_levels(interval '10 min',false)),'review');
 perform pg_temp.assert_true((select count(*)=2 from t100_private.g8_levels(interval '12 min',false)),'finance');
 perform pg_temp.assert_true((select count(*)=3 from t100_private.g8_levels(interval '15 min',false)),'critical');
 insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
 values('15450000-0000-4000-8000-000000000101',i,'marketplace_payout_mismatch');
 perform pg_temp.assert_true(public.t154_test_watch()=0,'scope');
 insert into t100_private.g8_scope values(i,false,'test-inbox');
 perform pg_temp.assert_true(public.t154_test_watch()=1,'urgent');
 perform pg_temp.assert_true(public.t154_test_watch()=0,'duplicate');
 update public.finance_reconciliation_issues set status='resolved',resolved_at=clock_timestamp() where intent_id=i;
 perform public.t154_test_watch();
 perform pg_temp.assert_true(exists(select from public.t154_test_inbox where resolved_at is null),'G11: open until two quiet minutes');
 update t100_private.g8_watch set last_seen=last_seen-interval '3 minutes' where intent_id=i;
 perform public.t154_test_watch();
 perform pg_temp.assert_true(not exists(select from public.t154_test_inbox where resolved_at is null),'close');
end $$;rollback;`);
console.log('watch PASS');
