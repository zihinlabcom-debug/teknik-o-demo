import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const path='apps/customer/src/lib/finance/iyzico/iyzico-refund-report.ts';
const origin='https://sandbox-api.iyzipay.com';
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
 {exports,require:name=>name==='./iyzico-config-contract'?{IYZICO_SANDBOX_ORIGIN:origin}:
  name==='./iyzico-signature'?{createIyzicoAuthorization:()=>({authorization:'IYZWSv2 test',randomKey:'test'}),createIyzicoRandomKey:()=> 'test'}:
  (()=>{throw Error('unexpected import')})(),URL,URLSearchParams,AbortSignal,TextDecoder});
const scope={paymentId:'39442502',paymentTransactionId:'41410594',requestId:'abbf0d80-e2b0-4b5b-b0bc-3f9f936a9b6d',
 operationId:'hp-refund-0723fa9c6c33bb9c7de83bf7dfb7c14a',amountMinor:30000};
const config={apiKey:'sandbox-testapikey',secretKey:'sandbox-testsecret',baseUrl:origin,timeoutMs:1000};
const detail={status:'success',payments:[{paymentId:scope.paymentId,basketId:'33262535',currency:'TRY',
 paymentRefundStatus:'PARTIALLY_REFUNDED',itemTransactions:[{paymentTransactionId:scope.paymentTransactionId,
 refunds:[{refundTxId:'3809012',refundConversationId:scope.operationId,refundPrice:'300.0',refundStatus:1,
 currencyCode:'TRY',createdDate:'2026-12-18T17:54:03Z'}]}]}]};
const refund={transactionType:'REFUND',transactionId:'3809012',paymentId:scope.paymentId,
 paymentTxId:scope.paymentTransactionId,conversationId:scope.operationId,basketId:scope.requestId,
 transactionCurrency:'TRY',price:'300.0',paymentPhase:'POST_AUTH'};
function fake(pages){const seen=[];return {seen,fetch:async(url,options)=>{seen.push([url.pathname,options.method,options.redirect]);
 const body=url.pathname.endsWith('/details')?detail:pages[Number(url.searchParams.get('page'))-1];
 return new Response(JSON.stringify(body),{status:200});}};}
test('O7 dual report requires all daily pages and preserves unsigned evidence',async()=>{
 const p=fake([{status:'success',currentPage:1,totalPageCount:2,transactions:[refund]},
  {status:'success',currentPage:2,totalPageCount:2,transactions:[]}]);
 const e=await exports.readDualRefundReport(config,scope,p.fetch);
 assert.equal(e.refundTxId,'3809012');assert.equal(e.pages,2);
 assert.equal(e.evidenceLevel,'provider_report_dual_unsigned');
 assert.deepEqual(p.seen.map(x=>x[1]),['GET','GET','GET']);
 assert.ok(p.seen.every(x=>x[2]==='error'));
});
test('missing pagination or a conflicting refund never yields evidence',async()=>{
 const missing=fake([{status:'success',currentPage:1,totalPageCount:2,transactions:[refund]},
  {status:'success',currentPage:2,transactions:[]}]);
 await assert.rejects(()=>exports.readDualRefundReport(config,scope,missing.fetch),/dual_refund_pagination/);
 const foreign=fake([{status:'success',currentPage:1,totalPageCount:1,transactions:[{...refund,paymentTxId:'999'}]}]);
 await assert.rejects(()=>exports.readDualRefundReport(config,scope,foreign.fetch),/dual_refund_daily_mismatch/);
});
