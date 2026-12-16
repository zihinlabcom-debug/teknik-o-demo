import test from 'node:test';
import assert from 'node:assert/strict';
import {compareDaily,compareSettlement,dailyTick,readDaily} from '../scripts/t154-daily.mjs';

const row={paymentId:'pay',item:'line',operation:'refund',amountMinor:200000,reference:'r1'};
const item={paymentTxId:'line',transactionStatus:'REFUND',settlementReferenceCode:'s1',settlementPriceTRY:'2000',settlementDate:'2026-12-16'};
const compare=(rows,items)=>compareSettlement(rows,{verified:true,rows:items}).map(f=>f.code);
test('balanced amounts cannot conceal missing, shifted or duplicated references',()=>{
 assert.equal(compareDaily([row],[{...row,reference:'r2'}])[0].code,'reference_review');
 assert.equal(compareDaily([row],[{...row,item:'other'}]).length,2);
 assert.deepEqual(compare([row],[]),['missing_settlement']);
 assert.throws(()=>compare([row],[item,item]),/duplicate/);
 assert.deepEqual(compare([row],[item,{...item,settlementReferenceCode:'s2'}]),['multiple_settlements_review']);
});
test('full and multiple partial refunds, ambiguous settlement kept open',()=>{
 const other={...row,amountMinor:800000,reference:'r2'};
 assert.deepEqual(compareDaily([row,other],[other,row]),[]);
 assert.deepEqual(compare([row,other],[item]),['settlement_unmatched','missing_settlement','missing_settlement']);
 assert.deepEqual(compare([{...row,amountMinor:1000000}],[item]),['reversal_settlement_review']);
 assert.deepEqual(compare([{...row,operation:'cancel'}],[{...item,transactionStatus:'CANCEL'}]),[]);
});
test('Istanbul day, late refunds, duplicate and replay',async()=>{
 const reports=new Map(),date=new Date('2026-12-15T21:01Z');
 const store={runDay:(_,fn)=>fn(),snapshot:async()=>[],record:(d,r)=>reports.set(d,r)};
 let pages=1;
 const read=async(_,q)=>({verified:true,body:{status:'success',currentPage:q.page,totalPageCount:pages,transactions:[{transactionId:q.page,paymentTxId:1,paymentId:2,transactionCurrency:'TRY',transactionType:q.page===3?'CANCEL':'REFUND',paidPrice:10000,price:q.page===1?2000:5000}]}});
 for(pages of [1,3,3])await dailyTick(date,store,read);
 assert.equal(reports.size,1);assert.equal(reports.get('2026-12-15').rows,3);assert.equal(reports.get('2026-12-15').moneyMoved,false);
 const repeated=async(...a)=>{const r=await read(...a);r.body.transactions[0].transactionId=1;return r};
 await assert.rejects(readDaily('2026-12-15',repeated),/duplicate/);
});
