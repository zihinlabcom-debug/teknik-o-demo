import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {financeCommand} from '../apps/admin/src/lib/t154-finance-input.ts';
import {compareDaily,dailyTick,readDaily,scheduleLocal} from '../scripts/t154-daily.mjs';
import {executeReviewedRefund} from '../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-refund.ts';
function scenario({paid=false,full=false,prior=0,transfer,after,signature=true,deduction=0,remaining,updateVerified=true}={}){
 const events=[];
 const instruction={refundKey:uuid,intentId:'i',customerId:'c',operationId:'hp-refund-test',paymentId:'payment',paymentTransactionId:'original',
 approved:paid,priorMinor:prior,full,amountMinor:full?1000000-prior:200000,targetMinor:full?0:500000,targetKey:'synthetic',basketId:'b',capturedMinor:1000000,authorizedMinor:1000000};
 let share=700000n;
 const ports={
  db:{async query(sql,params){
   if(sql.includes('instruction'))return {rows:[{instruction}]};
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
 return {events,run:async(role='admin')=>(await executeReviewedRefund({id:uuid,role},uuid,'127.0.0.1',ports)).state};
}
test('D05 10000 -> 5000 + 3000: update, signed readback, original item refund, verified journal',async()=>{
 const x=scenario();assert.equal(await x.run(),'booked');
 assert.deepEqual(x.events,['read',['update','5000.00'],'read',['refund','original','2000.00'],'apply',['journal','not_approved']]);
});
test('D07 paid and full refunds never change item; earlier partial counts',async()=>{
 for(const options of [{paid:true},{paid:true,full:true},{full:true},{full:true,prior:200000}]){
  const x=scenario(options);assert.equal(await x.run(),'booked');assert.equal(x.events[0][0],'refund');
  if(options.prior)assert.equal(x.events[0][2],'8000.00');
 }
});
test('D05 uncertain transfer, previous partial or invalid read prevents provider refund',async()=>{
 for(const opts of [{transfer:'unknown'},{prior:100},{updateVerified:false},{paid:true,transfer:'confirmed_unpaid'}]){
  const x=scenario(opts);assert.equal(await x.run(),'review');assert.ok(!x.events.some(e=>e[0]==='refund'));
 }
 const denied=scenario();await assert.rejects(denied.run('customer'),/forbidden/);assert.deepEqual(denied.events,[]);
});
test('D07 no journal on unsigned response, changed transfer, seller charge, unknown cost or wrong final shares',async()=>{
 for(const opts of [{paid:true,signature:false},{paid:true,deduction:null},{paid:true,deduction:1},{paid:true,after:'unknown'},{remaining:123}]){
  const x=scenario(opts);assert.equal(await x.run(),'review');assert.ok(!x.events.some(e=>e[0]==='journal'));
  if(opts.signature===false)assert.ok(!x.events.includes('apply'));
 }
});
const uuid='15450000-0000-4000-8000-000000000201';
const admin={id:uuid,role:'admin'};
function submit(action,data={},actor=admin){
 const f=new FormData();
 for(const [k,v] of Object.entries({action,case:uuid,payment:uuid,complaint:uuid,reference:'test-ref',amount:'20,05',deadline:'2027-01-01T10:00',note:'İnceleme gerekçesi',...data}))f.set(k,v);
 return financeCommand(actor,f,{priorMinor:0,remainingMinor:10000});
}
test('D10 server action authenticates, no client actor override, rejects invalid amount, deadline and outcome',()=>{
 for(const role of ['customer','technician',''])assert.throws(()=>submit('open',{}, {id:uuid,role}),/forbidden/);
 const open=submit('open',{p_admin_id:'untrusted'});
 assert.equal(open.args.p_admin_id,uuid);
 assert.equal(open.args.p_response_deadline,'2027-01-01T10:00:00+03:00');
 assert.equal(open.args.p_amount,'20.05');
 for(const amount of ['-1','0','2.021','NaN','1e5'])assert.throws(()=>submit('open',{amount}));
 assert.throws(()=>submit('open',{deadline:''}));
 assert.throws(()=>submit('close'));
 for(const action of ['won','lost','cancelled'])assert.equal(submit(action).args.p_outcome,action);
 assert.equal(submit('evidence').rpc,'t154_chargeback_record_evidence');
 assert.throws(()=>submit('lost',{note:''}));
});
test('D05 explicit decision and rejection',()=>{
 assert.equal(submit('refund').args.p_minor,2005);
 assert.throws(()=>submit('refund',{amount:0}));
 assert.throws(()=>submit('reject'));
 assert.equal(submit('reject',{amount:0}).args.p_minor,0);
});
test('D10/C01 screens bind server actions, scoped price, fee and evidence fields',()=>{
 const page=readFileSync('apps/admin/src/app/admin/finans/page.tsx','utf8');
 assert.match(page,/use server[\s\S]+requireRole\('admin'\)[\s\S]+financeCommand\(actor,form,balance\)/);
 for(const word of ['evidence_note','financial_effect','response_deadline','action={decide}','48 saat'])assert.ok(page.includes(word));
 assert.match(readFileSync('apps/customer/src/app/musteri/taleplerim/[id]/page.tsx','utf8'),/report_version[\s\S]*voided_at[\s\S]*Nihai hizmet bedeli/);
});
const day='2026-12-12',txn={transactionId:'t1',paymentId:'1',paymentTxId:'a',transactionStatus:2,transactionCurrency:'TRY',paymentPhase:'POST_AUTH',transactionType:'PAYMENT',paidPrice:100,iyzicoCommission:'2.00',iyzicoFee:'0.10',subMerchantPayoutAmount:70};
const receipt=(r=txn,page=1,total=1)=>({verified:true,body:{transactions:[r],status:'success',currentPage:page,totalPageCount:total}});
test('G3 E13 seller fees cannot become platform revenue',async()=>{
 const extra={...txn,paymentPhase:'AUTH',paidPrice:1500,subMerchantPayoutAmount:1447.4,iyzicoCommission:52.35,iyzicoFee:0.25};
 const [unknown]=await readDaily(day,async()=>receipt(extra));
 assert.equal(unknown.commissionMinor,undefined);
 const [known]=await readDaily(day,async()=>receipt({...extra,subMerchantPrice:1500}));
 assert.equal(known.commissionMinor,0);
 assert.equal(known.feeMinor,5260);
 assert.equal(known.payoutMinor,144740);
});
test('E13 authenticated pagination, no PII or inferred bank movement',async()=>{
 const rows=await readDaily(day,async(path,q)=>receipt(q.page===1?{...txn,buyerEmail:'private'}:{...txn,transactionId:'t2',transactionType:'REFUND',price:10,paidPrice:10},q.page,2));
 assert.equal(rows[0].feeMinor,210);assert.equal(rows[1].operation,'refund');
 assert.ok(!JSON.stringify(rows).includes('private'));
 assert.deepEqual(compareDaily(rows,rows).map(r=>r.code),['settlement_required']);
 assert.equal(compareDaily([],rows).length,2);
 await assert.rejects(readDaily(day,async()=>({verified:false})));
 await assert.rejects(readDaily(day,async(_,q)=>receipt(txn,q.page,2)),/duplicate/);
 await assert.rejects(readDaily(day,async()=>receipt({...txn,transactionStatus:0})));
});
test('E13 differences and daily retries never move money',async()=>{
 const runs=new Map(),date=new Date('2026-12-13T03:00:00Z');
 const store={runDay:(_,fn)=>fn(),snapshot:async()=>[{paymentId:'1',item:'a',operation:'capture',amountMinor:9000,commissionMinor:2700}],record:(day,r)=>runs.set(day,r)};
 for(let n=0;n<2;n++)await dailyTick(date,store,async()=>receipt());
 assert.equal(runs.size,1);assert.equal(runs.get(day).moneyMoved,false);
 for(const key of ['amount','feeMinor','commissionMinor','payoutMinor','approved'])assert.ok(runs.get(day).differences.some(d=>d.code===key));
 let delay;const stop=scheduleLocal({clock:()=>date,arm:(_,ms)=>{delay=ms;},run:()=>assert.fail()});
 assert.equal(delay,22*3600000);stop();
});

test('G3 E13 refund amount comes from price and absent status stays unresolved',async()=>{
 const refund={...txn,transactionType:'REFUND',transactionStatus:undefined,price:2000,paidPrice:10000};
 const rows=await readDaily(day,async()=>receipt(refund));
 assert.equal(rows[0].amountMinor,200000);
 assert.deepEqual(compareDaily(rows,rows).map(d=>d.code),['reversal_status_unverified']);
 for(const price of [undefined,0,10001])await assert.rejects(readDaily(day,async()=>receipt({...refund,price})));
 await assert.rejects(readDaily(day,async()=>receipt({...refund,transactionStatus:0})));
 await assert.rejects(readDaily(day,async()=>({...receipt(refund),verified:false})));
});
