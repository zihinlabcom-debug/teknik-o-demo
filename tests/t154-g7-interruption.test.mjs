import assert from 'node:assert/strict';
import test from 'node:test';
import {executeReviewedRefund} from '../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-refund.ts';
const uuid='15450000-0000-4000-8000-000000000201';
function scenario({paid=false,full=false,prior=0,transfer,after,signature=true,deduction=0,remaining,updateVerified=true}={}){
 const events=[];
 const instruction={refundKey:uuid,intentId:'i',customerId:'c',operationId:'hp-refund-test',paymentId:'payment',paymentTransactionId:'original',
 approved:paid,priorMinor:prior,full,amountMinor:full?1000000-prior:200000,targetMinor:full?0:500000,targetKey:'synthetic',basketId:'b',capturedMinor:1000000,authorizedMinor:1000000};
 let share=700000n,owned=false;
 const ports={
  db:{async query(sql,params){
   if(sql.includes('instruction'))return {rows:[{instruction}]};
   if(sql.includes('claim_reviewed')&&owned)return {rows:[]};if(sql.includes('claim_reviewed'))owned=true;
   if(sql.includes('claim_reviewed'))return {rows:[{claim:{kind:'claimed',claimToken:'test'}}]};
   if(sql.includes('apply_reviewed')){events.push('apply');return {rows:[{}]};}
   events.push(['journal',params[2]]);return {rows:[{journal:'id'}]};
  }},
  evidence:async(item,operationId,phase)=>({verified:true,paymentTransactionId:item,operationId,reference:'verified-'+phase,
    transfer:(phase==='after'&&after)||transfer||(paid?'transferred':'not_approved'),sellerDeductionMinor:deduction,remainingShareMinor:remaining??instruction.targetMinor}),
  market:{
   async itemRetrieve(req){events.push('read');return {...req,operation:'item_retrieve',signatureVerified:share===700000n||updateVerified,outcome:'verified',
    items:[{paymentTransactionId:'original',subMerchantKey:'synthetic',transactionStatus:1,paidPriceMinor:1000000n,subMerchantPriceMinor:share,subMerchantPayoutMinor:share}]};},
   async itemUpdate(req){events.push(['update',req.subMerchantPrice]);share=500000n;return {...req,outcome:'accepted_unverified'};}
  },
  provider:{async refund(req){events.push(['refund',req.paymentTransactionId,req.amount]);
   return {...req,provider:'iyzico',operation:'refund',signatureVerified:signature,outcome:'succeeded',money:{amount:req.amount,currency:'TRY'}};}}
 };
 return {events,ports,instruction,run:async(role='admin')=>(await executeReviewedRefund({id:uuid,role},uuid,'127.0.0.1',ports)).state};
}

test('Only the committed owner may mutate an item',async()=>{
 const x=scenario();
 assert.deepEqual((await Promise.all([x.run(),x.run()])).sort(),['booked','review']);
 assert.equal(x.events.filter(e=>e[0]==='refund').length,1);
 assert.equal(x.events.filter(e=>e[0]==='update').length,1);
});
for(const stage of ['before','lost','timeout','unsigned','apply','journal','allocation']){
 test('Interrupted refund: '+stage,async()=>{
  const x=scenario({signature:stage!=='unsigned',remaining:stage==='allocation'?700000:500000});
  const {db,provider}=x.ports,send=provider.refund,query=db.query;
  provider.refund=async r=>{
   if(stage==='before')throw Error('crash');
   const result=await send(r);
   if(['lost','timeout'].includes(stage))throw Error(stage);
   return result;
  };
  db.query=async(q,p)=>{
   if(stage==='apply'&&q.includes('apply_reviewed')||stage==='journal'&&q.includes('book_refund'))throw Error(stage);
   return query(q,p);
  };
  assert.equal(await x.run(),'review');assert.equal(await x.run(),'review');
  assert.equal(x.events.filter(e=>e[0]==='update').length,1);
  assert.equal(x.events.filter(e=>e[0]==='refund').length,stage==='before'?0:1);
  assert.equal(x.events.some(e=>e[0]==='journal'),false);
 });
}
test('Second partial uses the remaining original allocation',async()=>{
 const x=scenario({prior:200000});
 Object.assign(x.instruction,{originalMinor:700000,targetMinor:500000,amountMinor:0});
 assert.equal(await x.run(),'review');assert.equal(x.events.length,0);
 Object.assign(x.instruction,{targetMinor:-1,amountMinor:500001});
 assert.equal(await x.run(),'review');assert.equal(x.events.length,0);
});
