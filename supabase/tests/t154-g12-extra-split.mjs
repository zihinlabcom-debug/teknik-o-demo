// T154 G12 F07: a G8 96/4 extra cost is charged at its target share and registers/verifies without item_update.
// Reuses the A5 fixture (additional intent 203, 40.00 TL) on a disposable network-less replica.
// Usage: node supabase/tests/t154-g12-extra-split.mjs hizmetpey-t151-g7-08N
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',
 '-v','t154_disposable=network-none-replica'],{input,encoding:'utf8',stdio:['pipe','pipe','inherit']}).trim();
const fixture=readFileSync('supabase/tests/t154_a5_marketplace_payout_integration.sql','utf8').split('-- ---- S2:')[0];
const I='15450000-0000-4000-8000-000000000203',COST='15450000-0000-4000-8000-000000000501';
// observed sub-merchant share/payout -> "register:plan:verify:item_updates"; g8 = G8 target 38.40 TL (sale 40.00) exists.
const run=(g8,share,payout=share)=>sql(fixture+`
create temp table g12_out(v text);
${g8?`insert into t100_private.g8_extra(cost_id,target) values('${COST}',3840);`:''}
do $$ declare r jsonb; item uuid; l jsonb; v jsonb; a public.finance_payout_assignments%rowtype;
begin
  r:=public.t154_payout_claim_retrieve('${I}',null,null,repeat('d',64));
  perform public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000,${share},${payout},1::smallint,'AUTH');
  begin item:=public.t154_payout_register_item('${I}',r->>'operationId');
  exception when others then insert into g12_out values(sqlerrm); return; end;
  perform public.t154_payout_plan_assignment(item);
  l:=public.t154_payout_claim_next(120);
  r:=public.t154_payout_claim_retrieve((l->>'intentId')::uuid,(l->>'assignmentId')::uuid,(l->>'leaseToken')::uuid,repeat('f',64));
  v:=public.t154_payout_finalize_retrieve(r->>'operationId',(r->>'claimToken')::uuid,true,null,'ptx-r2a',
    pg_temp.h('synthetic-tech2-key-a5'),4000,4000,${share},${payout},1::smallint,'AUTH');
  select * into a from public.finance_payout_assignments where id=(l->>'assignmentId')::uuid;
  insert into g12_out select concat_ws(':',(select initial_submerchant_price_minor from public.finance_payment_items where id=item),
    a.technician_minor,a.platform_minor,a.submerchant_price_minor,v->>'state',a.state,
    (select count(*) from public.finance_marketplace_operations o where o.intent_id='${I}' and o.operation='item_update'));
end $$;
select v from g12_out;
rollback;`).split('\n').pop();

// 1. After the fix: G8 extra charged at its target, iyzico payout exact -> registered, verified, no item_update.
assert.equal(run(true,3840),'3840:3840:160:3840:verified:verified:0');
// 2. Earlier charge at 100 % on a G8 extra still registers; the plan then needs an update (existing path).
assert.equal(run(true,4000),'4000:3840:160:3840:planned:planned:0');
// 3. Any other initial share on a G8 extra is refused.
assert.match(run(true,3900),/initial target mismatch/);
// 4. A non-G8 extra cost keeps the 100 % rule: the target share is refused, 100 % verifies.
assert.match(run(false,3840),/initial target mismatch/);
assert.equal(run(false,4000),'4000:4000:0:4000:verified:verified:0');
// 5. Target share but sub-kuruş/fee-reduced payout (iyzico took its fee from the technician) never verifies.
assert.equal(run(true,3840,3700).split(':').slice(4,6).join(':')!=='verified:verified',true);
console.log('G12 F07 extra split: target registration, legacy 100 %, refusal and payout check PASS');
