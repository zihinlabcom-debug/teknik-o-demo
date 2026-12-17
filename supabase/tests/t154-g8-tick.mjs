// Reuse the G7 transaction fixture and real refund RPCs. Never target hosted DBs.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','t154_disposable=network-none-replica'],{input,stdio:['pipe','pipe','inherit']});
sql(`begin;
do $$begin if has_function_privilege('authenticated','public.t154_prepare_test_tick()','execute')
 or has_function_privilege('anon','public.t154_prepare_test_tick()','execute') then raise exception 'unexpected privilege';end if;end $$;
set local role service_role;
do $$declare r jsonb;begin
 r:=public.t154_prepare_test_tick();
 if jsonb_typeof(r->'main') is distinct from 'array' or jsonb_typeof(r->'additional') is distinct from 'array'
 or r is distinct from public.t154_prepare_test_tick() then raise exception 'queue response';end if;
end $$;rollback;`);
console.log('roles and tick queues PASS');
