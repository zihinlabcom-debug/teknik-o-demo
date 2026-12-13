// T154 S1 — automatic payout recovery (20261218100000): tick wiring, count parsing and the migration's safety shape.
// Offline only. The SQL behaviour itself is proven on the network-less replica by
// supabase/tests/t154_s1_payout_recovery_integration.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  NO_PAYOUT_RECOVERY,parsePayoutRecovery,summarizePayoutTick,
} from '../apps/customer/src/lib/finance/marketplace/payout-tick-contract.ts';

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const MIGRATION='supabase/migrations/20261218100000_t154_s1_payout_auto_recovery.sql';
const ROLLBACK='supabase/hosted-test/rollback/20261218100000_t154_s1_payout_auto_recovery.rollback.sql';

test('S1-R1 kurtarma sayıları yalnız sayı olarak okunur; bozuk yanıt reddedilir',()=>{
  assert.deepEqual(parsePayoutRecovery({released:1,planned:2,failed:0,held:3}),{released:1,planned:2,failed:0,held:3});
  for(const bad of [null,'x',{},{released:-1,planned:0,failed:0,held:0},{released:1.5,planned:0,failed:0,held:0},
    {released:'1',planned:0,failed:0,held:0},{released:1,planned:0,failed:0}])
    assert.throws(()=>parsePayoutRecovery(bad),/invalid/);
});

test('S1-R2 tick özeti kurtarma sayılarını taşır; anahtarlar tick_finish kuralına uyar',()=>{
  const c=summarizePayoutTick([],[],{released:1,planned:1,failed:0,held:2});
  assert.equal(c.recoveryReleased,1);assert.equal(c.recoveryPlanned,1);assert.equal(c.recoveryHeld,2);
  assert.equal(summarizePayoutTick([],[]).recoveryPlanned,0);
  for(const [k,v] of Object.entries(c)){
    assert.match(k,/^[A-Za-z]{1,40}$/);assert.ok(Number.isSafeInteger(v)&&v>=0&&v<=999999);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(c))<=2048);
  assert.deepEqual(NO_PAYOUT_RECOVERY,{released:0,planned:0,failed:0,held:0});
});

test('S1-R3 zamanlayıcı kurtarmayı sağlayıcı çağrılarından önce, yalnız veritabanında çalıştırır',()=>{
  const q=read('apps/customer/src/lib/finance/marketplace/payout-queue.ts');
  const recover=q.indexOf("db.rpc('t154_payout_recover'");
  assert.ok(recover>0,'the tick calls the recovery RPC');
  assert.ok(recover<q.indexOf('service.registerCandidates(')&&recover<q.indexOf('service.processNext('),
    'recovery runs before registration and the lease loop of the same tick');
  assert.match(q,/recovered\.error\?NO_PAYOUT_RECOVERY:parsePayoutRecovery\(recovered\.data\)/,
    'a missing RPC (code deployed before the migration) leaves the tick working');
  assert.match(q,/summarizePayoutTick\(registered,processed,recovery\)/);
});

test('S1-R4 migration: sabit kimlik yok, sağlayıcı çağrısı yok, sınırlar ve insan gerektiren durumlar korunur',()=>{
  const m=read(MIGRATION);
  assert.doesNotMatch(m,/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,'no fixed record id');
  assert.doesNotMatch(m,/5987c5ea/i);
  assert.doesNotMatch(m,/net\.http_|http_post|claim_mutation/i,'no provider call and no mutation claim');
  // automatic release only for proven-not-applied update exhaustion
  assert.match(m,/x\.state='blocked' and x\.block_code='marketplace_item_update_exhausted'/);
  assert.match(m,/o\.state<>'not_applied' or o\.resolution_evidence_operation_id is null/);
  assert.match(m,/provider_transaction_status=2/);
  assert.match(m,/o\.state in \('in_flight','unknown','accepted'\)/);
  assert.match(m,/prior>=2/,'at most two automatic releases per item');
  assert.match(m,/interval '15 minutes' else interval '60 minutes'/);
  assert.match(m,/fails\+1>=5/,'replan failures open an issue after five');
  assert.match(m,/for update skip locked/);
  assert.match(m,/for update of i skip locked/);
  assert.match(m,/finance_payout_recovery_one_release_uq/);
  assert.match(m,/finance_payout_recovery_one_plan_uq/);
  assert.match(m,/finance_audit_rows_append_only/);
  // the plan function keeps every A6 refusal and only adds the automatic-release audit as a second trigger
  for(const s of ['T154 payout item needs manual review before a new assignment','T154 payout finalization not verified',
    'T154 payout target is not eligible',"x.action='release_for_replan'","r.kind='auto_release'"])
    assert.ok(m.includes(s),s);
  assert.doesNotMatch(m,/approve_not_before\s*:=|interval '23|item_approve'\)\s*then/);
  assert.match(m,/grant execute on function public\.t154_payout_recover\(integer\),public\.t154_payout_plan_assignment\(uuid\) to service_role/);
});

test('S1-R5 rollback: kurtarma kaydı varsa reddeder, A6 planlama fonksiyonunu birebir geri yükler',()=>{
  const rb=read(ROLLBACK);
  assert.match(rb,/recovery events exist; they must be reviewed, never dropped/);
  const a6=read('supabase/migrations/20261216100000_t154_a6_payout_automation.sql').replace(/\r\n/g,'\n');
  const start=a6.indexOf('create or replace function public.t154_payout_plan_assignment(p_item_id uuid)');
  const body=a6.slice(start,a6.indexOf('end $$;',start)+'end $$;'.length);
  assert.ok(start>0&&rb.replace(/\r\n/g,'\n').includes(body),'A6 plan function restored verbatim');
});
