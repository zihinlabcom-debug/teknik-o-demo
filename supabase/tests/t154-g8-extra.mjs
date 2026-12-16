// Reuse the G7 transaction fixture and real refund RPCs. Never target hosted DBs.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']});
const base=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8');
const fixture=base.split('  -- a direct insert with a 70/30')[0]+'end $$;rollback;';
sql(fixture);
sql(fixture.replace('asg:=public.t154_payout_plan_assignment(item2);',`
 insert into t100_private.g8_extra(cost_id,target) values('15450000-0000-4000-8000-000000000501',3840);
 asg:=public.t154_payout_plan_assignment(item2);`)
 .replace('a.technician_minor=4000 and a.platform_minor=0 and a.submerchant_price_minor=4000','a.technician_minor=3840 and a.platform_minor=160 and a.submerchant_price_minor=3840')
 .replace('100 % technician','96 % technician'));
console.log('legacy, G8 96/4 and main split PASS');
