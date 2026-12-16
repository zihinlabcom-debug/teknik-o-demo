import test from 'node:test';
import assert from 'node:assert/strict';
import {executeReviewedRefund} from '../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-refund.ts';

test('D05/D08 invalid cumulative or misclassified decisions stop before a provider read or write',async()=>{
 for(const [amountMinor,full,priorMinor] of [[800001,true,200000],[800000,false,200000],[799999,true,200000],[100,false,-1],[100,false,1000000]]){
  const instruction={refundKey:'decision',paymentId:'payment',paymentTransactionId:'item',operationId:'op',
   capturedMinor:1000000,priorMinor,amountMinor,full};
  let reads=0,calls=0;
  const result=await executeReviewedRefund({role:'admin',id:'admin'},'decision','127.0.0.1',{
   db:{query:async()=>{reads++;return {rows:[{instruction}]}}},
   evidence:async()=>{calls++;throw Error('unexpected evidence call')},
   provider:{refund:async()=>{calls++;throw Error('unexpected payment call')}}
  });
  assert.equal(result.state,'review');assert.equal(reads,1);assert.equal(calls,0);
 }
});
