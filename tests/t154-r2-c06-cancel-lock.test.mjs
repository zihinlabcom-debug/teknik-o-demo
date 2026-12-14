// T154 R2 / C06 (locked): after the customer accepts an additional cost, direct customer cancellation is closed.
// Covers the API error mapping, the server-side pre-check and the UI wording. DB layer: t154_r2_c06_cancel_lock_integration.sql.
import test from 'node:test';import assert from 'node:assert/strict';import {registerHooks} from 'node:module';import {readFileSync} from 'node:fs';
registerHooks({resolve(specifier,context,nextResolve){if(specifier==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};return nextResolve(specifier,context);}});
const {t100Rpc,T100Error}=await import('../src/lib/t100-rpc.ts');
const db=(message)=>({rpc:async()=>({data:null,error:{message}})});
test('C06L-API-1 database lock maps to a clear 409 without the generic state_changed code',async()=>{
  await assert.rejects(t100Rpc(db('T154 additional cost accepted; direct customer cancellation closed'),'t100_customer_cancel',{}),
    e=>e instanceof T100Error&&e.status===409&&e.code==='additional_cost_accepted'&&/doğrudan iptal edemezsiniz/.test(e.message)&&/yönetici incelemesi/.test(e.message));
});
test('C06L-API-2 H-12 in-flight mapping is unchanged',async()=>{
  await assert.rejects(t100Rpc(db('T154 additional cost finance in progress; cancellation must wait'),'t100_customer_cancel',{}),e=>e.code==='additional_cost_in_progress');
});
test('C06L-API-3 customer server action refuses a locked policy before calling the database (old client, reload)',()=>{
  const s=readFileSync(new URL('../apps/customer/src/lib/t100-server.ts',import.meta.url),'utf8');
  const cancel=s.slice(s.indexOf("input.action==='cancel'"),s.indexOf("input.action==='review'"));
  assert.match(cancel,/state\.policy\?\.cancelLock==='additional_cost_accepted'/);
  assert.ok(cancel.indexOf('cancelLock')<cancel.indexOf('t100_customer_cancel'),'lock check runs before the RPC');
});
test('C06L-UI-1 locked policy shows only the problem-report / admin-review action',()=>{
  const s=readFileSync(new URL('../src/components/t100-service-actions.tsx',import.meta.url),'utf8');
  assert.match(s,/cancelLock==='additional_cost_accepted'\?'Sorun bildir \/ yönetici incelemesi'/);
  assert.match(s,/Ek maliyeti kabul ettiğiniz için siparişi doğrudan iptal edemezsiniz/);
  // the review button routes to the existing admin review, never to the cancel confirmation
  assert.match(s,/policy\.action==='review'\?act\(\{action:'review'\}\)/);
});
