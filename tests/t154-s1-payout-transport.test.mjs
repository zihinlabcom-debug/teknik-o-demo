// T154 S1 — the payout tick's iyzico transport must carry the marketplace flag. On 2026-12-13 the first real
// item_update was refused locally three times (sandbox_endpoint_denied, nothing sent) because payout-queue.ts built
// the transport without it. Offline only: fake fetch, synthetic keys, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseIyzicoSandboxConfig,IYZICO_MARKETPLACE_DISABLED} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoHttpTransport,IYZICO_MARKETPLACE_ENDPOINTS} from '../apps/customer/src/lib/finance/iyzico/iyzico-transport.ts';

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});
const ON=Object.freeze({enabled:true});

function recordingFetch(){
  const calls=[];
  const impl=async(url,init)=>{calls.push({url,method:init.method});
    return new Response(JSON.stringify({status:'success'}),{status:200,headers:{'content-type':'application/json'}});};
  return {calls,impl};
}

test('S1-T1 pazaryeri bayrağı taşıyıcıya geçmezse item_update ve item_approve yerelde reddedilir',async()=>{
  const f=recordingFetch();
  const off=new IyzicoHttpTransport(config,f.impl,()=>'fixed-key',IYZICO_MARKETPLACE_DISABLED);
  await assert.rejects(off.put(IYZICO_MARKETPLACE_ENDPOINTS.itemUpdate,{}),e=>e.code==='sandbox_endpoint_denied');
  await assert.rejects(off.post(IYZICO_MARKETPLACE_ENDPOINTS.itemApprove,{}),e=>e.code==='sandbox_endpoint_denied');
  assert.equal(f.calls.length,0,'nothing reaches the network');
});

test('S1-T2 bayrak açık taşıyıcı yalnız Sandbox pazaryeri yollarına izin verir',async()=>{
  const f=recordingFetch();
  const on=new IyzicoHttpTransport(config,f.impl,()=>'fixed-key',ON);
  await on.put(IYZICO_MARKETPLACE_ENDPOINTS.itemUpdate,{});
  await on.post(IYZICO_MARKETPLACE_ENDPOINTS.itemApprove,{});
  assert.deepEqual(f.calls.map(c=>[c.method,new URL(c.url).pathname]),[['PUT','/payment/item'],['POST','/payment/iyzipos/item/approve']]);
  assert.ok(f.calls.every(c=>new URL(c.url).origin===config.baseUrl));
  await assert.rejects(on.put('/payment/other',{}),e=>e.code==='sandbox_endpoint_denied');
});

test('S1-T3 hak ediş zamanlayıcısı taşıyıcıya adaptörle aynı pazaryeri ayarını verir',()=>{
  const q=read('apps/customer/src/lib/finance/marketplace/payout-queue.ts').replace(/\/\/.*$/gm,'');
  assert.match(q,/const marketplace=parseIyzicoMarketplaceConfig\(env\);/);
  assert.match(q,/new IyzicoMarketplaceAdapter\(config,marketplace,/);
  assert.match(q,/new IyzicoHttpTransport\(config,fetch,undefined,marketplace\)/);
  assert.ok(!/new IyzicoHttpTransport\(config\)/.test(q),'no marketplace-disabled transport in the payout tick');
  // The two other marketplace callers already pass the flag.
  assert.match(read('apps/technician/src/app/api/technician/odeme-hesabi/route.ts'),/new IyzicoHttpTransport\(config,fetch,undefined,marketplace\)/);
  assert.match(read('scripts/t154-platform-submerchant.mjs'),/new IyzicoHttpTransport\(config,fetch,undefined,marketplace\)/);
});
