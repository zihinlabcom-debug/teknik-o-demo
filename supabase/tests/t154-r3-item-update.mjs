import {reviewedRefundWorker} from '../../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-worker.ts';
import {computeIyzicoResponseSignature} from '../../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const actor={role:'admin',id:randomUUID()},decision=randomUUID();
const config={baseUrl:'https://sandbox-api.iyzipay.com',secretKey:randomUUID(),apiKey:randomUUID(),timeoutMs:5000,maxResponseBytes:64000};
const i={refundKey:decision,operationId:'hp-refund-'+randomUUID(),paymentTransactionId:'test-original-item',
 approved:false,full:false,priorMinor:0,paymentId:'test-payment-id',basketId:'test-basket-id',targetKey:'test-merchant-key',
 amountMinor:200000,authorizedMinor:1000000,capturedMinor:1000000,targetMinor:500000};
for(const mode of ['valid','unsigned-read','unsigned-refund','deducted']){
 const events=[];let share='7000.00';
 const db={async query(q){if(q.includes('runtime_config'))return {rows:[{enabled:true}]};
  if(q.includes('instruction'))return {rows:[{instruction:i}]};
  if(q.includes('claim_reviewed'))return {rows:[{claim:{kind:'claimed',claimToken:randomUUID()}}]};
  if(q.includes('apply_reviewed')){events.push('apply');return {rows:[{}]};}
  events.push('book');return {rows:[{journal:randomUUID()}]};}};
 const transport={
  async put(path,b){
   events.push(path);assert.equal(b.paymentTransactionId,i.paymentTransactionId);assert.equal(b.subMerchantPrice,'5000.00');
   share=b.subMerchantPrice;return {httpStatus:200,trust:'pinned_https_sandbox',body:{...b,status:'success'}};
  },
  async post(path,b){
   events.push(path);
   const detail=path==='/payment/detail';
   const body={...b,paymentId:i.paymentId,status:'success',currency:'TRY'};
   if(detail)Object.assign(body,{paymentStatus:'SUCCESS',phase:'POST_AUTH',fraudStatus:1,price:'10000.00',paidPrice:'10000.00',basketId:i.basketId,
    itemTransactions:[{transactionStatus:1,paymentTransactionId:i.paymentTransactionId,price:'10000.00',paidPrice:'10000.00',
    subMerchantPrice:share,subMerchantKey:i.targetKey,subMerchantPayoutAmount:share}]});
   else {assert.equal(b.paymentTransactionId,i.paymentTransactionId);assert.equal(b.price,'2000.00');}
   if(!(mode==='unsigned-read'&&detail&&share==='5000.00'||mode==='unsigned-refund'&&!detail))
    body.signature=computeIyzicoResponseSignature(detail?'retrieve':'refund',body,config.secretKey);
   return {httpStatus:200,trust:'pinned_https_sandbox',body};
  }
 };
 const run=reviewedRefundWorker(db,config,transport,async(paymentTransactionId,operationId)=>({
  paymentTransactionId,operationId,transfer:'not_approved',verified:true,reference:'test-verified',
  sellerDeductionMinor:mode==='deducted'?1:0,remainingShareMinor:500000}));
 const outcome=await run(actor,decision,'127.0.0.1');
 const expected=['/payment/detail','/payment/item','/payment/detail'];
 if(mode!=='unsigned-read')expected.push('/payment/refund');
 if(mode==='valid'||mode==='deducted')expected.push('apply');
 if(mode==='valid')expected.push('book');
 assert.deepEqual(events,expected);
 assert.equal(outcome.state,mode==='valid'?'booked':'review');
 console.log(mode,'PASS');
}
