// T154 G1 / C06 — app side: per-attempt identifiers, max 3, attempt 1 keeps the historical key.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){if(s==='server-only')return {url:'data:text/javascript,export%20{}',shortCircuit:true};return n(s,c);}});
const {directChargeDiscriminator,MAX_ADDITIONAL_PAYMENT_ATTEMPTS,ADDITIONAL_PAYMENT_EXHAUSTED_MESSAGE}=
  await import('../apps/customer/src/lib/finance/iyzico/iyzico-stage12-server.ts');
test('C06 attempt identifiers',()=>{
  assert.equal(MAX_ADDITIONAL_PAYMENT_ATTEMPTS,3);
  assert.equal(directChargeDiscriminator(1),'customer-authorized');
  assert.equal(directChargeDiscriminator(3),'customer-authorized:retry:3');
  assert.throws(()=>directChargeDiscriminator(4));assert.throws(()=>directChargeDiscriminator(0));
  assert.match(ADDITIONAL_PAYMENT_EXHAUSTED_MESSAGE,/Ana hizmetiniz iptal edilmedi/);
});
