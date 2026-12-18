// T154 G10 F02/F03/F05 — reviewed refund executor: committed write-ahead marks, one provider call per decision,
// safe resume, signed decline with share restore, observe-only ambiguity. Offline fakes; no network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {executeReviewedRefund,resumeReviewedRefund,observeAmbiguousRefund,readShare} from '../apps/customer/src/lib/finance/iyzico/iyzico-reviewed-refund.ts';
import {parseIyzicoSandboxConfig} from '../apps/customer/src/lib/finance/iyzico/iyzico-config-contract.ts';
import {IyzicoMarketplaceClient} from '../apps/customer/src/lib/finance/iyzico/iyzico-client.ts';
import {IyzicoMarketplaceAdapter} from '../apps/customer/src/lib/finance/iyzico/iyzico-adapter.ts';
import {computeIyzicoResponseSignature} from '../apps/customer/src/lib/finance/iyzico/iyzico-response-signature.ts';

const uuid='15450000-0000-4000-8000-000000000301';
// G9 S1 shape: 2.645 TL captured, 1.851,50 TL technician, 500 TL refund, 1.351,50 TL remaining.
function scenario({start=185150n,outcome='succeeded',signature=true,markFails,restoreOk=true,full=false,prior=0}={}){
 const events=[],marks=[];
 const amountMinor=full?264500-prior:50000;
 const instruction={refundKey:uuid,intentId:'i',customerId:'c',operationId:'hp-refund-g10',paymentId:'pay',paymentTransactionId:'ptx',
  approved:false,priorMinor:prior,full,amountMinor,originalMinor:185150,targetMinor:full?0:135150,targetKey:'synthetic',basketId:'b',
  capturedMinor:264500,authorizedMinor:264500};
 let share=start;
 const ports={
  mark:async(stage,input={})=>{if(markFails===stage)throw Error('refused');marks.push([stage,input]);},
  db:{async query(sql,params){
   if(sql.includes('t154_refund_instruction'))return {rows:[{instruction}]};
   if(sql.includes('claim_reviewed'))return {rows:[{claim:{kind:'claimed',claimToken:'tok'}}]};
   if(sql.includes('apply_reviewed')){events.push('apply');return {rows:[]};}
   if(sql.includes('g10_decline')){events.push(['decline',params[0],JSON.parse(params[1]).outcome]);return {rows:[]};}
   if(sql.includes('t154_book_refund')){events.push(['book',params[5]]);return {rows:[{journal:'j'}]};}
   throw Error('unexpected '+sql);
  }},
  evidence:async(item,operationId,phase)=>({verified:true,paymentTransactionId:item,operationId,reference:'signed-'+phase,transfer:'not_approved',
   sellerDeductionMinor:0,remainingShareMinor:phase==='before'?185150-prior:instruction.targetMinor}),
  market:{
   async itemRetrieve(req){events.push(['read',req.operationId.split('-').pop()]);return {...req,paymentId:'pay',operation:'item_retrieve',signatureVerified:true,outcome:'verified',
    items:[{paymentTransactionId:'ptx',subMerchantKey:'synthetic',transactionStatus:1,paidPriceMinor:264500n,subMerchantPriceMinor:share,subMerchantPayoutMinor:share}]};},
   async itemUpdate(req){events.push(['update',req.subMerchantPrice]);if(restoreOk||!req.operationId.endsWith('restore'))share=BigInt(Math.round(Number(req.subMerchantPrice)*100));
    return {...req,outcome:'accepted_unverified'};}
  },
  provider:{async refund(req){events.push(['refund',req.amount,req.operationId]);
   return {...req,provider:'iyzico',operation:'refund',signatureVerified:signature,outcome,errorCode:outcome==='unknown'?'provider_http_error':undefined,
    paymentId:'pay',paymentTransactionId:'ptx',money:{amount:req.amount,currency:'TRY'}};}}
 };
 const refunds=()=>events.filter(e=>e[0]==='refund').length;
 return {events,marks,ports,instruction,refunds,share:()=>share,
  run:async()=>(await executeReviewedRefund({id:uuid,role:'admin'},uuid,'127.0.0.1',ports)).state,
  resume:async(i=instruction,token='tok')=>(await resumeReviewedRefund(uuid,'127.0.0.1',ports,i,token)).state};
}
const stages=s=>s.marks.map(m=>m[0]);

test('G10-F02-1 S1 tekrarı: pay bir kez düşer, dispatching işaretinden sonra tek iade, kayıt tamamlanır',async()=>{
 const s=scenario();
 assert.equal(await s.run(),'booked');
 assert.deepEqual(stages(s),['share_updating','share_confirmed','dispatching']);
 assert.equal(s.refunds(),1);
 assert.deepEqual(s.events.filter(e=>e[0]==='update'),[['update','1351.50']]);
 assert.equal(s.share(),135150n);
 assert.deepEqual(s.events.at(-1),['book',135150]);
});

test('G10-F02-2 dispatching kaydı reddedilirse sağlayıcıya iade gönderilmez',async()=>{
 const s=scenario({markFails:'dispatching'});
 assert.equal(await s.run(),'review');
 assert.equal(s.refunds(),0);
 assert.ok(!s.events.includes('apply'));
});

test('G10-F02-3 belirsiz iade yanıtı: provider_answered kaydı, defter yok, kilit korunur (vaka 3/6)',async()=>{
 const s=scenario({outcome:'unknown',signature:false});
 assert.equal(await s.run(),'review');
 assert.equal(s.refunds(),1);
 assert.deepEqual(s.marks.at(-1),['provider_answered',{outcome:'unknown',reason:'provider_http_error'}]);
 assert.ok(!s.events.includes('apply'));
});

test('G10-F02-4 imzalı kesin ret: rezervasyon kapanır, düşürülen pay eski değerine döner (vaka 5)',async()=>{
 const s=scenario({outcome:'declined'});
 assert.equal(await s.run(),'declined');
 assert.deepEqual(s.events.find(e=>e[0]==='decline'),['decline','tok','declined']);
 assert.deepEqual(s.events.filter(e=>e[0]==='update').map(e=>e[1]),['1351.50','1851.50']);
 assert.equal(s.share(),185150n);
 assert.deepEqual(s.marks.at(-1),['restored',{share:'185150'}]);
});

test('G10-F02-5 ret sonrası pay geri doğrulanamazsa yönetici incelemesi',async()=>{
 const s=scenario({outcome:'declined',restoreOk:false});
 assert.equal(await s.run(),'review');
 assert.deepEqual(s.marks.at(-1),['review',{reason:'restore_unverified'}]);
});

test('G10-F02-6 devam: pay zaten düşmüş, iade gönderilmemiş (vaka 2) — ikinci kesinti yok, tek iade',async()=>{
 const s=scenario({start:135150n});
 assert.equal(await s.resume(),'booked');
 assert.equal(s.events.filter(e=>e[0]==='update').length,0);
 assert.deepEqual(stages(s),['share_confirmed','dispatching']);
 assert.equal(s.refunds(),1);
});

test('G10-F02-7 devam: pay düşmemiş, iade gönderilmemiş (vaka 1)',async()=>{
 const s=scenario();
 assert.equal(await s.resume(),'booked');
 assert.deepEqual(s.events.filter(e=>e[0]==='update'),[['update','1351.50']]);
 assert.equal(s.refunds(),1);
});

test('G10-F02-8 devam: beklenmeyen pay, eksik işaret portu veya bozuk talimat hiçbir zaman iade göndermez',async()=>{
 const odd=scenario({start:100000n});
 assert.equal(await odd.resume(),'review');assert.equal(odd.refunds(),0);
 assert.equal(odd.marks.at(-1)[0],'review');
 const nomark=scenario();delete nomark.ports.mark;
 assert.equal(await nomark.resume(),'review');assert.equal(nomark.refunds(),0);
 const bad=scenario();
 assert.equal(await bad.resume({...bad.instruction,targetMinor:135151}),'review');assert.equal(bad.refunds(),0);
 assert.equal(await bad.resume(bad.instruction,''),'review');assert.equal(bad.refunds(),0);
});

test('G10-F03-1 belirsiz iade yalnız gözlenir; asla yeniden gönderilmez',async()=>{
 const s=scenario({start:135150n});
 assert.equal((await observeAmbiguousRefund(s.ports,s.instruction)).state,'review');
 assert.equal(s.refunds(),0);
 assert.deepEqual(s.marks,[['observed',{providerState:'share_target'}]]);
 const u=scenario();u.ports.market.itemRetrieve=async()=>{throw Error('network');};
 await observeAmbiguousRefund(u.ports,u.instruction);
 assert.deepEqual(u.marks,[['observed',{providerState:'unreadable'}]]);
});

test('G10-F05-1 doğrudan tam iade: pay güncellemesi yok, kalan usta payı 0 ile kapanır',async()=>{
 const s=scenario({full:true});
 assert.equal(await s.run(),'booked');
 assert.equal(s.events.filter(e=>e[0]==='update').length,0);
 assert.deepEqual(s.events.find(e=>e[0]==='refund').slice(0,2),['refund','2645.00']);
 assert.deepEqual(s.events.at(-1),['book',0]);
 assert.deepEqual(stages(s),['dispatching']);
});

test('G10-F05-2 kısmi sonrası tam iade yalnız kalan bakiyeyi gönderir; fazlası reddedilir',async()=>{
 const s=scenario({full:true,prior:50000});
 assert.equal(await s.run(),'booked');
 assert.deepEqual(s.events.find(e=>e[0]==='refund').slice(0,2),['refund','2145.00']);
 const over=scenario({full:true,prior:50000});over.instruction.amountMinor=214501;
 assert.equal(await over.run(),'review');assert.equal(over.refunds(),0);
});

test('G10-F01-F02 imzalı S1 sağlayıcı değeri (1351.50000006) pay doğrulamasını artık durdurmaz',async()=>{
 const config=parseIyzicoSandboxConfig({IYZICO_SANDBOX_API_KEY:'sandbox-api-key-test',IYZICO_SANDBOX_SECRET_KEY:'sandbox-secret-key-test'});
 const transport={post:async(_p,b)=>{const body={status:'success',locale:'tr',systemTime:1,conversationId:b.conversationId,price:'2645.00000000',
   paidPrice:'2645.00000000',installment:1,paymentId:'pay',fraudStatus:1,basketId:'b',currency:'TRY',phase:'POST_AUTH',paymentStatus:'SUCCESS',
   itemTransactions:[{itemId:'x',paymentTransactionId:'ptx',transactionStatus:1,price:'2645.00000000',paidPrice:'2645.00000000',subMerchantKey:'synthetic',
    subMerchantPrice:'1351.50000000',subMerchantPayoutAmount:'1351.50000006'}]};
   body.signature=computeIyzicoResponseSignature('retrieve',body,config.secretKey);return {httpStatus:200,body,trust:'pinned_https_sandbox'};},
  put:async()=>{throw Error('no');}};
 const market=new IyzicoMarketplaceAdapter(config,{enabled:true},new IyzicoMarketplaceClient(transport));
 const {instruction}=scenario();
 const item=await readShare(instruction,market,'confirm');
 assert.equal(item.subMerchantPriceMinor,135150n);assert.equal(item.subMerchantPayoutMinor,135150n);
});

test('G10-F03-2 TEST C bulgusu: pay güncellemesi reddedilirse iade gönderilmez, kilit nedeni sağlayıcı koduyla kaydedilir',async()=>{
 const s=scenario();
 s.ports.market.itemUpdate=async req=>{s.events.push(['update',req.subMerchantPrice]);return {...req,outcome:'declined',errorCode:'10001'};};
 assert.equal(await s.run(),'review');
 assert.equal(s.refunds(),0);
 assert.equal(s.share(),185150n);
 assert.deepEqual(s.marks.at(-1),['review',{reason:'update_refused:declined:10001'}]);
 const t=scenario();
 t.ports.market.itemUpdate=async req=>({...req,outcome:'accepted_unverified'}); // accepted but not applied
 assert.equal(await t.run(),'review');
 assert.equal(t.refunds(),0);
 assert.deepEqual(t.marks.at(-1),['review',{reason:'update_unverified:185150/185150'}]);
});
