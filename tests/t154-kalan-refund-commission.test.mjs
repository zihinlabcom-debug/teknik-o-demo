import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

const base='apps/customer/src/lib/finance/iyzico/';
function load(file,modules){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(base+file,'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
 {exports,require:n=>{if(!(n in modules))throw Error('Unexpected import '+n);return modules[n];}});return exports;}
const m=load('t154-refund-commission.ts',{'./iyzico-refund-report':{readRefundReport:async()=>body()}});
const scope={paymentId:'39440455',paymentTransactionId:'41408712'};
const body=(over={})=>({status:'success',payments:[{paymentId:'39440455',currency:'TRY',itemTransactions:[{paymentTransactionId:'41408712',
 iyziCommissionRateAmount:'92.3105',iyziCommissionFee:'0.25',refunds:[
  {refundTxId:'3808840',refundConversationId:'hp-refund-0ef7a44fdab86b0880b14e65233bdf53',refundPrice:'2145.0',refundStatus:'1',currencyCode:'TRY',iyziCommissionRateAmount:'74.8605000022336'},
  {refundTxId:'3808833',refundConversationId:'hp-refund-73f7890ee57c725b233093ba4c2323de',refundPrice:'500.0',refundStatus:'1',currencyCode:'TRY',iyziCommissionRateAmount:'17.4499999977664',...over}]}]}]});

test('real O5 report shape: exact sub-kuruş text, refunds keyed by our operation id, fixed fee absent',()=>{
 const r=m.extractRefundCommissions(body(),scope);
 assert.equal(r.initialRate,'92.3105');assert.equal(r.initialFixed,'0.25');
 assert.deepEqual(r.refunds.map(x=>[x.operationId.slice(-8),x.refundTxId,x.amountMinor,x.rate,x.fixed]),
  [['233bdf53','3808840','214500','74.8605000022336',null],['4c2323de','3808833','50000','17.4499999977664',null]]);
});
test('rejects wrong payment, missing item, duplicate refund, float-rounded or exotic numbers',()=>{
 assert.throws(()=>m.extractRefundCommissions(body(),{...scope,paymentId:'1'}),/commission_identity/);
 assert.throws(()=>m.extractRefundCommissions(body(),{...scope,paymentTransactionId:'9'}),/commission_item/);
 assert.throws(()=>m.extractRefundCommissions(body({refundTxId:'3808840'}),scope),/commission_refund/);
 assert.throws(()=>m.extractRefundCommissions(body({iyziCommissionRateAmount:17.45}),scope),/commission_decimal/);
 assert.throws(()=>m.extractRefundCommissions(body({iyziCommissionRateAmount:'1e2'}),scope),/commission_decimal/);
 assert.throws(()=>m.extractRefundCommissions(body({refundPrice:'500.001'}),scope),/commission_amount_precision/);
 assert.throws(()=>m.extractRefundCommissions({status:'failure'},scope),/commission_report/);
});
test('a reported fixed-fee refund is passed through for the database to refuse, never dropped',()=>{
 assert.equal(m.extractRefundCommissions(body({iyziCommissionFee:'0.25'}),scope).refunds[1].fixed,'0.25');
});
