import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

const base='apps/customer/src/lib/finance/iyzico/';
function load(file,modules){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(base+file,'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
 {exports,require:n=>{if(!(n in modules))throw Error('Unexpected import '+n);return modules[n];},
  URL,URLSearchParams,AbortSignal,TextDecoder,Response});return exports;}
const origin='https://sandbox-api.iyzipay.com';
const signed={createIyzicoAuthorization:()=>({authorization:'IYZWSv2 test',randomKey:'test'}),createIyzicoRandomKey:()=> 'test'};
const refund=load('iyzico-refund-report.ts',{'./iyzico-config-contract':{IYZICO_SANDBOX_ORIGIN:origin},'./iyzico-signature':signed});
const report=load('iyzico-cancel-report.ts',{'./iyzico-config-contract':{IYZICO_SANDBOX_ORIGIN:origin},'./iyzico-signature':signed,'./iyzico-refund-report':refund});
const scope={paymentId:'39445026',requestId:'a925c307-1fe4-438d-ba0c-b986d7602434',authorizationConversationId:'hp-authorize-42f997c53e6021b46de56eb9f3f1a093',conversationId:'hp-cancel-8eacb45b13403e29085cb4540808260e',amountMinor:264500,currency:'TRY'};
const config={baseUrl:origin,timeoutMs:1000};
const detail={status:'success',payments:[{paymentId:scope.paymentId,basketId:'33265410',paymentConversationId:scope.authorizationConversationId,price:'2645',paidPrice:'2645.0',currency:'TRY',phase:'PRE_AUTH',paymentRefundStatus:'TOTALLY_REFUNDED',cancels:[{refundId:'5829349',cancelConversationId:scope.conversationId,refundPrice:'2645',refundStatus:'1',currencyCode:'TRY',createdDate:'2026-12-18T20:10:01Z'}]}]};
const cancel={transactionType:'CANCEL',transactionId:'5829349',paymentId:scope.paymentId,conversationId:scope.conversationId,basketId:scope.requestId,transactionCurrency:'TRY',price:'2645',paymentPhase:'PRE_AUTH'};
function fake(pages){const seen=[];return {seen,fetch:async(url,options)=>{seen.push({url:String(url),method:options.method,redirect:options.redirect});
 const body=url.pathname.endsWith('/details')?detail:pages[Number(url.searchParams.get('page'))-1];
 return new Response(JSON.stringify(body),{status:200});}};}
test('PRE_AUTH with a matched cancel requires every daily page and keeps unsigned evidence distinct',async()=>{
 const p=fake([{status:'success',currentPage:'1',totalPageCount:'2',transactions:[{transactionType:'PAYMENT',transactionId:'1'}]},
  {status:'success',currentPage:'2',totalPageCount:'2',transactions:[cancel]}]);
 const e=await report.readCancelReport(scope,config,p.fetch);
 assert.equal(e.refundId,'5829349');assert.equal(e.pages,2);
 assert.equal(e.evidenceLevel,'provider_report_dual_unsigned');
 assert.deepEqual(p.seen.map(x=>x.method),['GET','GET','GET']);
 assert.ok(p.seen.every(x=>x.redirect==='error'&&x.url.startsWith(origin)));
});
test('missing second page never closes a cancel',async()=>{
 const p=fake([{status:'success',currentPage:'1',totalPageCount:'2',transactions:[]},
  {status:'success',currentPage:'2',transactions:[cancel]}]);
 await assert.rejects(()=>report.readCancelReport(scope,config,p.fetch),/cancel_report_unverified/);
});
test('a conflicting CANCEL transaction never closes a cancel',async()=>{
 const p=fake([{status:'success',currentPage:'1',totalPageCount:'1',transactions:[{...cancel,basketId:'foreign'}]}]);
 await assert.rejects(()=>report.readCancelReport(scope,config,p.fetch),/cancel_report_unverified/);
});
