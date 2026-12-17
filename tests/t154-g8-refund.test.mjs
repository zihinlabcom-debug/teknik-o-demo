import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReport,refundReview} from '../scripts/t154-refund-report.mjs';
const sample=()=>parseReport('{"status":"success","payments":[{"paymentId":42,"paidPrice":100,"paymentRefundStatus":"TOTALLY_REFUNDED","iyziCommissionRateAmount":3.49000001,"itemTransactions":[{"paymentTransactionId":54,"transactionStatus":1,"subMerchantPrice":50,"refunds":[{"refundTxId":1,"currencyCode":"TRY","refundPrice":20,"refundStatus":1,"isAfterSettlement":false},{"refundTxId":2,"currencyCode":"TRY","refundPrice":80,"refundStatus":1,"isAfterSettlement":false}]}]}]}');
test('full customer refund does not certify allocation or final expenses',()=>{
 const r=refundReview(sample(),'42');
 assert.equal(r.total,10000n);assert.equal(r.initialRate8,349000001n);
 assert.equal(r.reportedFull,true);assert.equal(r.beforeSettlement,true);
 assert.equal(r.canRelease,false);assert.equal(r.finalCost8,null);
});
for(const [name,change] of Object.entries({
 duplicate:r=>r.refundTxId='1',excess:r=>r.refundPrice='81',missing:r=>r.refundPrice=null,
 currency:r=>r.currencyCode='USD',fraction:r=>r.refundPrice='80.001'
}))test(name,()=>{
 const b=sample();change(b.payments[0].itemTransactions[0].refunds[1]);
 assert.throws(()=>refundReview(b,'42'));
});

import {reviewPage,readSandboxDay,readRefundReport} from '../scripts/t154-sandbox-report.mjs';
test('read-only boundaries refuse malformed dates and IDs before network access',async()=>{
 await assert.rejects(readSandboxDay('2026-02-30'),/invalid_day/);
 await assert.rejects(readRefundReport('../payment'),/payment_id/);
});
test('explicit empty differs from incomplete or repeated reporting data',()=>{
 const seen=new Set(),empty={status:'success',transactions:[],totalPageCount:0,currentPage:1};
 assert.deepEqual(reviewPage(empty,1,undefined,seen),[]);
 assert.throws(()=>reviewPage({...empty,totalPageCount:undefined},1,undefined,seen));
 const page={...empty,totalPageCount:1,transactions:[parseReport('{"transactionType":"REFUND","transactionId":21,"paymentTxId":31,"paidPrice":10000,"price":2000,"iyzicoCommission":69.80000000}')]};
 const [r]=reviewPage(page,1,undefined,seen);
 assert.equal(r.amount,2000);assert.equal(r.rate,'69.80000000');
 assert.throws(()=>reviewPage(page,1,1,seen),/ambiguous/);
 assert.throws(()=>reviewPage(page,1,2,new Set()),/incomplete/);
});
