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
declare i uuid:='15450000-0000-4000-8000-000000000201'; o text; sample public.finance_iyzico_operations;
begin
 sample.created_at:='2026-12-16 20:59:59Z';sample.updated_at:='2026-12-19 00:00Z';
 perform pg_temp.assert_true(t100_private.g8_day(sample)='2026-12-16','23:59:59');
 sample.created_at:='2026-12-16 21:00Z';
 perform pg_temp.assert_true(t100_private.g8_day(sample)='2026-12-17','midnight');
 sample.created_at:='2026-12-16 21:01Z';
 perform pg_temp.assert_true(t100_private.g8_day(sample)='2026-12-17','00:01');
 insert into t100_private.g8_scope values(i,false,'test-observation');
 select operation_id into strict o from finance_marketplace_operations where intent_id=i and operation='item_retrieve' and state='succeeded' order by created_at desc limit 1;
 perform public.t154_observe_fee(o,'4615525000','25000000');
 perform public.t154_observe_fee(o,'4615525000','25000000');
 perform pg_temp.assert_true((select sum(rate8+fixed8)=4640525000 and count(final_cost8)=0 from t100_private.g8_fees),'fees once');
 perform public.t154_test_watch();perform public.t154_test_watch();
 perform pg_temp.assert_true((select count(*)=3 from public.t154_test_daily),'daily and two lookbacks');
 perform t100_private.t154_import_day((clock_timestamp() at time zone 'Europe/Istanbul')::date-1,'[]','[]');
end $$;rollback;`);
console.log('event date, fees and daily PASS');
