import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const origin='https://sandbox-api.iyzipay.com',base='apps/customer/src/lib/finance/iyzico/';
const signed={createIyzicoAuthorization:()=>({authorization:'IYZWSv2 test',randomKey:'test'}),createIyzicoRandomKey:()=> 'test'};
function load(file,modules){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(base+file,'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
 {exports,require:name=>modules[name],URL,URLSearchParams,AbortSignal,TextDecoder});return exports;}
const refund=load('iyzico-refund-report.ts',{'./iyzico-config-contract':{IYZICO_SANDBOX_ORIGIN:origin},'./iyzico-signature':signed});
const daily=load('iyzico-daily-report.ts',{'./iyzico-config-contract':{IYZICO_SANDBOX_ORIGIN:origin},'./iyzico-signature':signed,'./iyzico-refund-report':refund});
const config={baseUrl:origin,timeoutMs:1000};
const row={transactionType:'REFUND',transactionId:'3809012',paymentId:'39442502',paymentTxId:'41410594',
 conversationId:'hp-refund-0723fa9c6c33bb9c7de83bf7dfb7c14a',basketId:'abbf0d80-e2b0-4b5b-b0bc-3f9f936a9b6d',
 transactionCurrency:'TRY',price:'300.0',paymentPhase:'POST_AUTH',transactionDate:'2026-12-18 17:54:03'};
function fake(pages){const seen=[];return {seen,fetch:async(url,options)=>{seen.push([String(url),options.method,options.redirect]);
 return new Response(JSON.stringify(pages[Number(url.searchParams.get('page'))-1]));}};}
test('daily reader consumes all pages and deduplicates the same transaction',async()=>{
 const p=fake([{status:'success',currentPage:1,totalPageCount:2,transactions:[row]},
  {status:'success',currentPage:2,totalPageCount:2,transactions:[row]}]);
 const result=await daily.readDailyTransactions(config,'2026-12-18',p.fetch);
 assert.equal(result.pages,2);assert.equal(result.rows.length,1);assert.equal(result.rows[0].amountMinor,30000);
 assert.ok(p.seen.every(x=>x[1]==='GET'&&x[2]==='error'&&x[0].startsWith(origin)));
});
test('missing page count or conflicting duplicate refuses a complete snapshot',async()=>{
 const missing=fake([{status:'success',currentPage:1,transactions:[]}]);
 await assert.rejects(()=>daily.readDailyTransactions(config,'2026-12-18',missing.fetch),/daily_report_pagination/);
 const conflict=fake([{status:'success',currentPage:1,totalPageCount:2,transactions:[row]},
  {status:'success',currentPage:2,totalPageCount:2,transactions:[{...row,price:'301.0'}]}]);
 await assert.rejects(()=>daily.readDailyTransactions(config,'2026-12-18',conflict.fetch),/daily_report_duplicate_conflict/);
});
