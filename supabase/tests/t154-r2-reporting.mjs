import assert from 'node:assert/strict';
import {compareSettlement,localDailyStore,dailyTick} from '../../scripts/t154-daily.mjs';
const payment={transactionId:'t',paymentId:'100',paymentTxId:'10',transactionStatus:2,transactionCurrency:'TRY',paymentPhase:'POST_AUTH',transactionType:'PAYMENT',paidPrice:100,subMerchantPrice:70,subMerchantPayoutAmount:70,iyzicoCommission:2,iyzicoFee:0.25};
const row={transactionStatus:'PAYMENT',paymentTxId:'10',settlementReferenceCode:'ref-test-10',settlementDate:'2026-12-12',settlementPriceTRY:100,subMerchantPayout:70};
const read=async()=>({verified:true,body:{status:'success',transactions:[payment],currentPage:1,totalPageCount:1}});
const file=async()=>({verified:true,rows:[row]});
assert.throws(()=>compareSettlement([],{verified:false,rows:[]}));
assert.throws(()=>compareSettlement([],{verified:true,rows:[row,row]}),/duplicate/);
assert.equal(compareSettlement([{item:'10',payoutMinor:4000,operation:'capture'}],await file())[0].code,'settlement_payout');
const calls=[];
const store=localDailyStore({async query(q,p){
 calls.push(q);
 if(q.includes('from public.finance_iyzico_operations'))return {rows:[{operation:'capture',item:'10',paymentId:'100',amountMinor:10000,payoutMinor:7000,commissionMinor:3000,feeMinor:225,approved:true}]};
 if(q.includes('t154_import_day')){
  assert.equal(p[0],'2026-12-12');
  assert.deepEqual(JSON.parse(p[2]).map(r=>r.code),['settlement_required']);
  return {rows:[{summary:{findings:1}}]};
 }
}});
const now=new Date('2026-12-13T03:00:00Z');
assert.equal((await dailyTick(now,store,read,file)).findings,1);
assert.equal(calls.at(-1),'commit');
await assert.rejects(dailyTick(now,store,read,async()=>({verified:false})));
assert.equal(calls.at(-1),'rollback');
console.log('E13 settlement, daily storage and failure rollback PASS');
