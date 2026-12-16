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
