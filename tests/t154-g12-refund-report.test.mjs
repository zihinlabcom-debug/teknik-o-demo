// T154 G12 F08 6.6: unsigned iyzico report rows are matched to an ambiguous refund by its own conversation ID,
// payment, item, amount and currency. The result is evidence only; a failed read is never "not reported".
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchRefundReport,parseLosslessReport,readRefundReport,reportMinor,IYZICO_REFUND_REPORT_PATH}
 from '../apps/customer/src/lib/finance/iyzico/iyzico-refund-report.ts';

const e={paymentId:'39442502',paymentTransactionId:'41410594',operationId:'hp-refund-0723fa9c6c33bb9c7de83bf7dfb7c14a',amountMinor:30000};
// Shape and values of the O7 Sandbox report (18.12.2026), keys trimmed.
const o7=`{"status":"success","payments":[{"paymentId":"39442502","paymentRefundStatus":"PARTIALLY_REFUNDED","price":2645,
"paidPrice":"2645.0","itemTransactions":[{"paymentTransactionId":"41410594","subMerchantPayoutAmount":"1551.49999999",
"refunds":[{"refundTxId":"3809012","refundConversationId":"hp-refund-0723fa9c6c33bb9c7de83bf7dfb7c14a","refundPrice":"300.0",
"refundStatus":1,"isAfterSettlement":false,"currencyCode":"TRY","createdDate":"2026-12-18T17:54:03Z"}]}]}]}`;
const body=(mut=x=>x)=>{const b=parseLosslessReport(o7);mut(b);return b;};
const refund=b=>b.payments[0].itemTransactions[0].refunds[0];

test('O7 report row matches the ambiguous 300 TL refund as unsigned success evidence',()=>{
 assert.deepEqual(matchRefundReport(e,body()),{state:'reported_success',refundTxId:'3809012',amountMinor:30000,
  currency:'TRY',refundStatus:'1',reportedAt:'2026-12-18T17:54:03Z'});
});
test('numbers stay lossless and cents are exact',()=>{
 assert.equal(parseLosslessReport('{"a":1551.49999999,"id":12345678901234567890}').a,'1551.49999999');
 assert.equal(parseLosslessReport('{"id":12345678901234567890}').id,'12345678901234567890');
 assert.equal(reportMinor('300.0'),30000);
 assert.equal(reportMinor('300.00000000'),30000);
 assert.throws(()=>reportMinor('300.004'),/precision/);
 assert.throws(()=>reportMinor('-300.0'),/amount/);
 assert.throws(()=>reportMinor('0.0'),/amount/);
 assert.throws(()=>reportMinor(300),/amount/);
});
test('another refund of the same item is not this refund',()=>{
 assert.equal(matchRefundReport(e,body(b=>{refund(b).refundConversationId='hp-refund-other0000000000';})).state,'not_reported');
 assert.equal(matchRefundReport(e,body(b=>{delete b.payments[0].itemTransactions[0].refunds;})).state,'not_reported');
});
test('amount, currency and status differences are reported, never treated as success',()=>{
 assert.equal(matchRefundReport(e,body(b=>{refund(b).refundPrice='299.99';})).state,'reported_mismatch');
 assert.equal(matchRefundReport(e,body(b=>{refund(b).currencyCode='USD';})).state,'reported_mismatch');
 assert.equal(matchRefundReport(e,body(b=>{refund(b).refundStatus='2';})).state,'reported_other');
 assert.equal(matchRefundReport(e,body(b=>{delete refund(b).refundStatus;})).state,'reported_other');
});
test('incomplete, foreign or ambiguous reports throw instead of returning not_reported',()=>{
 assert.throws(()=>matchRefundReport(e,body(b=>{b.status='failure';})),/incomplete/);
 assert.throws(()=>matchRefundReport(e,body(b=>{b.payments=[];})),/incomplete/);
 assert.throws(()=>matchRefundReport(e,body(b=>{b.payments[0].paymentId='1';})),/identity/);
 assert.throws(()=>matchRefundReport(e,body(b=>{b.payments[0].itemTransactions[0].paymentTransactionId='9';})),/item/);
 assert.throws(()=>matchRefundReport(e,body(b=>{const r=b.payments[0].itemTransactions[0].refunds;r.push({...r[0],refundTxId:'3809013'});})),/ambiguous/);
 assert.throws(()=>matchRefundReport(e,body(b=>{refund(b).refundTxId='abc';})),/identity/);
 assert.throws(()=>matchRefundReport({...e,amountMinor:0},body()),/expectation/);
});
test('the reader is GET-only on one pinned Sandbox path and refuses redirects',async()=>{
 const seen=[];
 const config={apiKey:'sandbox-aaaaaaaaaaaa',secretKey:'sandbox-bbbbbbbbbbbb',baseUrl:'https://sandbox-api.iyzipay.com',timeoutMs:5000,maxResponseBytes:100000};
 const fake=async(url,init)=>{seen.push({url:String(url),init});return new Response(o7,{status:200});};
 const b=await readRefundReport(config,'39442502',fake,()=>'123456789');
 assert.equal(b.payments[0].itemTransactions[0].subMerchantPayoutAmount,'1551.49999999');
 assert.equal(seen[0].url,'https://sandbox-api.iyzipay.com'+IYZICO_REFUND_REPORT_PATH+'?paymentId=39442502');
 assert.equal(seen[0].init.method,'GET');assert.equal(seen[0].init.redirect,'error');assert.equal(seen[0].init.body,undefined);
 await assert.rejects(readRefundReport({...config,baseUrl:'https://api.iyzipay.com'},'39442502',fake),/denied/);
 await assert.rejects(readRefundReport(config,'39442502&x=1',fake),/denied/);
 await assert.rejects(readRefundReport(config,'39442502',async()=>new Response('x',{status:500})),/transport/);
 await assert.rejects(readRefundReport(config,'39442502',async()=>new Response('x'.repeat(1_000_001))),/limit/);
});
test('the tick records report evidence only in the ambiguous branch and never books or unlocks on it',()=>{
 const tick=readFileSync(new URL('../apps/customer/src/lib/finance/iyzico/t154-reviewed-tick.ts',import.meta.url),'utf8');
 const branch=tick.slice(tick.indexOf("if(mode==='ambiguous'){"),tick.indexOf("return (await reconcileReviewedRefund(original"));
 assert.match(branch,/t154_refund_report_evidence/);
 assert.doesNotMatch(branch,/t154_book_refund|apply|decline|refund\(/);
 assert.equal((tick.match(/t154_refund_report_evidence/g)||[]).length,1);
});
