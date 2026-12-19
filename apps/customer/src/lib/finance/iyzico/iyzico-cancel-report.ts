import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {IYZICO_SANDBOX_ORIGIN} from './iyzico-config-contract';
import {createIyzicoAuthorization,createIyzicoRandomKey} from './iyzico-signature';
import {parseLosslessReport,reportMinor} from './iyzico-refund-report';

const DETAIL_PATH='/v2/reporting/payment/details';
const DAILY_PATH='/v2/reporting/payment/transactions';
const MAX_BODY=1_000_000;
const MAX_PAGES=100;
type Json=Record<string,unknown>;
export type CancelReportScope=Readonly<{
 paymentId:string;requestId:string;authorizationConversationId:string;conversationId:string;amountMinor:number;currency:'TRY';
}>;
export type CancelReportEvidence=Readonly<{
 paymentId:string;requestId:string;conversationId:string;refundId:string;
 amountMinor:number;currency:'TRY';transactionDate:string;pages:number;
 evidenceLevel:'provider_report_dual_unsigned';
}>;
function fail():never{throw Error('cancel_report_unverified');}
function id(v:unknown){const s=typeof v==='string'?v:null;if(!s||!/^\d{1,24}$/.test(s))fail();return s;}
function num(v:unknown){const s=typeof v==='string'?v:null;if(!s||!/^\d{1,3}$/.test(s))fail();return Number(s);}
function row(v:unknown):Json{if(!v||typeof v!=='object'||Array.isArray(v))fail();return v as Json;}
function date(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(v))fail();return v.slice(0,10);}

async function get(config:IyzicoSandboxConfig,path:string,params:URLSearchParams,
 fetchImpl:typeof fetch,randomKey:()=>string):Promise<Json>{
 if(config.baseUrl!==IYZICO_SANDBOX_ORIGIN||![DETAIL_PATH,DAILY_PATH].includes(path))fail();
 const url=new URL(path,IYZICO_SANDBOX_ORIGIN);url.search=params.toString();
 if(url.origin!==IYZICO_SANDBOX_ORIGIN)fail();
 const signed=createIyzicoAuthorization(config,randomKey(),path,'');
 const res=await fetchImpl(url,{method:'GET',headers:{authorization:signed.authorization,'x-iyzi-rnd':signed.randomKey,accept:'application/json'},
  redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(config.timeoutMs,15000))});
 if(!res.ok||!res.body)fail();
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
  if(size>MAX_BODY){await reader.cancel();fail();}raw+=decoder.decode(value,{stream:true});}
 return parseLosslessReport(raw+decoder.decode());
}

/** Two independent HTTPS report views must identify the same pre-authorization cancellation.
 * Reporting responses have no response signature. This never calls a money endpoint. */
export async function readCancelReport(scope:CancelReportScope,config:IyzicoSandboxConfig,
 fetchImpl:typeof fetch=fetch,randomKey:()=>string=createIyzicoRandomKey):Promise<CancelReportEvidence>{
 if(!/^\d{1,24}$/.test(scope.paymentId)||!/^[-\w]{8,128}$/.test(scope.requestId)||
  !/^[A-Za-z0-9:_-]{8,128}$/.test(scope.authorizationConversationId)||
  !/^[A-Za-z0-9:_-]{8,128}$/.test(scope.conversationId)||
  !Number.isSafeInteger(scope.amountMinor)||scope.amountMinor<=0||scope.currency!=='TRY')fail();
 const detail=await get(config,DETAIL_PATH,new URLSearchParams({paymentId:scope.paymentId}),fetchImpl,randomKey);
 if(detail.status!=='success'||!Array.isArray(detail.payments)||detail.payments.length!==1)fail();
 const payment=row(detail.payments[0]);
 // Detail basketId is iyzico's own numeric basket identifier. The merchant
 // request UUID appears as basketId in the daily transaction report instead.
 if(id(payment.paymentId)!==scope.paymentId||payment.paymentConversationId!==scope.authorizationConversationId||
  reportMinor(payment.price)!==scope.amountMinor||reportMinor(payment.paidPrice)!==scope.amountMinor||payment.currency!=='TRY'||
  payment.paymentRefundStatus!=='TOTALLY_REFUNDED'||!Array.isArray(payment.cancels))fail();
 const matches=payment.cancels.map(row).filter(c=>c.cancelConversationId===scope.conversationId);
 if(matches.length!==1)fail();
 const cancel=matches[0],refundId=id(cancel.refundId),amountMinor=reportMinor(cancel.refundPrice);
 if(amountMinor!==scope.amountMinor||cancel.currencyCode!=='TRY'||String(cancel.refundStatus)!=='1')fail();
 const transactionDate=date(cancel.createdDate);
 let pages=0,total=0,found=0;
 do{
  pages++;
  const daily=await get(config,DAILY_PATH,new URLSearchParams({transactionDate,page:String(pages)}),fetchImpl,randomKey);
  if(daily.status!=='success'||!Array.isArray(daily.transactions)||num(daily.currentPage)!==pages)fail();
  const count=num(daily.totalPageCount);
  if(count<1||count>MAX_PAGES||total&&count!==total)fail();total=count;
  for(const raw of daily.transactions){const tx=row(raw);
   if(tx.transactionType!=='CANCEL'||id(tx.transactionId)!==refundId)continue;
   if(id(tx.paymentId)!==scope.paymentId||tx.conversationId!==scope.conversationId||
    tx.basketId!==scope.requestId||tx.transactionCurrency!=='TRY'||
    reportMinor(tx.price)!==scope.amountMinor||tx.paymentPhase!=='PRE_AUTH')fail();
   found++;
  }
 }while(pages<total);
 if(found!==1)fail();
 return {paymentId:scope.paymentId,requestId:scope.requestId,conversationId:scope.conversationId,
  refundId,amountMinor,currency:'TRY',transactionDate,pages,evidenceLevel:'provider_report_dual_unsigned'};
}

/** Same pinned, GET-only reporting reader, for the direct-charge decline evidence (T154 G13 §5). */
export {get as getSandboxReport};
