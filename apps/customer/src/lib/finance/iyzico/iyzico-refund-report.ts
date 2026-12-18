import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {IYZICO_SANDBOX_ORIGIN} from './iyzico-config-contract';
import {createIyzicoAuthorization,createIyzicoRandomKey} from './iyzico-signature';

// T154 G12 F08: read-only refund evidence from the iyzico reporting API (GET /v2/reporting/payment/details).
// The report carries no response signature. It is recorded as "provider_report_unsigned" evidence next to an
// ambiguous refund and is never used to book, release, unlock or resend anything. A failed or incomplete read is
// "unreadable", never "not_reported".
export const IYZICO_REFUND_REPORT_PATH='/v2/reporting/payment/details';
const MAX_REPORT_BYTES=1_000_000;

export type RefundReportExpectation=Readonly<{
 paymentId:string;paymentTransactionId:string;operationId:string;amountMinor:number;
}>;
export type RefundReportEvidence=Readonly<{
 state:'reported_success'|'reported_other'|'reported_mismatch'|'not_reported';
 refundTxId:string|null;amountMinor:number|null;currency:string|null;refundStatus:string|null;reportedAt:string|null;
}>;

function bad(code:string):never{throw Error(code);}
function idText(value:unknown){
 const s=typeof value==='number'?String(value):value;
 if(typeof s!=='string'||!/^\d{1,24}$/.test(s))bad('report_identity');
 return s;
}
/** Exact cents from a lossless decimal string. Any non-zero digit beyond two decimals is a mismatch, not rounding. */
export function reportMinor(value:unknown):number{
 if(typeof value!=='string'||!/^\d{1,12}(?:\.\d{1,8})?$/.test(value))bad('report_amount');
 const [w,f='']=value.split('.');
 if(/[1-9]/.test(f.slice(2)))bad('report_amount_precision');
 const n=Number(w)*100+Number(f.slice(0,2).padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<=0)bad('report_amount');
 return n;
}
/** JSON with every number kept as its source text (no float rounding of money or identifiers). */
export function parseLosslessReport(raw:string):Record<string,unknown>{
 const body=JSON.parse(raw,(_key:string,v:unknown,ctx?:{source?:string})=>{
  if(typeof v!=='number')return v;
  if(!ctx?.source)bad('lossless_json_required');
  return ctx.source;
 });
 if(!body||typeof body!=='object'||Array.isArray(body))bad('report_shape');
 return body as Record<string,unknown>;
}

export function matchRefundReport(e:RefundReportExpectation,body:Record<string,unknown>):RefundReportEvidence{
 if(!Number.isSafeInteger(e.amountMinor)||e.amountMinor<=0||!/^[\w:-]{8,128}$/.test(e.operationId))bad('report_expectation');
 if(body.status!=='success'||!Array.isArray(body.payments)||body.payments.length!==1)bad('report_incomplete');
 const p=body.payments[0] as Record<string,unknown>;
 if(idText(p.paymentId)!==e.paymentId||!Array.isArray(p.itemTransactions))bad('report_identity');
 const items=(p.itemTransactions as Record<string,unknown>[]).filter(i=>idText(i?.paymentTransactionId)===e.paymentTransactionId);
 if(items.length!==1)bad('report_item');
 const refunds=items[0].refunds;
 if(refunds!==undefined&&refunds!==null&&!Array.isArray(refunds))bad('report_refunds');
 const rows=((refunds??[]) as Record<string,unknown>[]).filter(r=>r?.refundConversationId===e.operationId);
 if(rows.length>1)bad('report_ambiguous');
 if(!rows.length)return {state:'not_reported',refundTxId:null,amountMinor:null,currency:null,refundStatus:null,reportedAt:null};
 const r=rows[0];
 const amountMinor=reportMinor(r.refundPrice);
 const refundTxId=idText(r.refundTxId);
 const currency=typeof r.currencyCode==='string'?r.currencyCode:null;
 const refundStatus=r.refundStatus==null?null:String(r.refundStatus);
 const reportedAt=typeof r.createdDate==='string'&&r.createdDate.length<=40?r.createdDate:null;
 const state=amountMinor!==e.amountMinor||currency!=='TRY'?'reported_mismatch':refundStatus==='1'?'reported_success':'reported_other';
 return {state,refundTxId,amountMinor,currency,refundStatus,reportedAt};
}

/** GET only, one fixed path, pinned Sandbox origin, redirects refused, bounded body. */
export async function readRefundReport(config:IyzicoSandboxConfig,paymentId:string,fetchImpl:typeof fetch=fetch,
 randomKey:()=>string=createIyzicoRandomKey):Promise<Record<string,unknown>>{
 if(config.baseUrl!==IYZICO_SANDBOX_ORIGIN||!/^\d{1,24}$/.test(paymentId))bad('report_denied');
 const url=new URL(IYZICO_REFUND_REPORT_PATH,IYZICO_SANDBOX_ORIGIN);
 url.search=new URLSearchParams({paymentId}).toString();
 if(url.origin!==IYZICO_SANDBOX_ORIGIN)bad('report_denied');
 const signed=createIyzicoAuthorization(config,randomKey(),IYZICO_REFUND_REPORT_PATH,'');
 const res=await fetchImpl(url,{method:'GET',headers:{authorization:signed.authorization,'x-iyzi-rnd':signed.randomKey,accept:'application/json'},
  redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(config.timeoutMs,15000))});
 if(!res.ok||!res.body)bad('report_transport');
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let raw='',size=0;
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>MAX_REPORT_BYTES){await reader.cancel();bad('report_limit');}
  raw+=decoder.decode(value,{stream:true});
 }
 return parseLosslessReport(raw+decoder.decode());
}

export type DualRefundScope=Readonly<{paymentId:string;paymentTransactionId:string;requestId:string;
 operationId:string;amountMinor:number}>;
export type DualRefundEvidence=Readonly<{paymentId:string;paymentTransactionId:string;requestId:string;
 operationId:string;refundTxId:string;amountMinor:number;currency:'TRY';transactionDate:string;
 pages:number;evidenceLevel:'provider_report_dual_unsigned'}>;
/** The response is unsigned. A separate complete daily REFUND record corroborates
 * the exact detail item before any caller may consider a one-time recovery. */
export async function readDualRefundReport(config:IyzicoSandboxConfig,scope:DualRefundScope,
 fetchImpl:typeof fetch=fetch,randomKey:()=>string=createIyzicoRandomKey):Promise<DualRefundEvidence>{
 if(config.baseUrl!==IYZICO_SANDBOX_ORIGIN||!/^\d{1,24}$/.test(scope.paymentId)||
  !/^\d{1,24}$/.test(scope.paymentTransactionId)||!/^[-\w]{8,128}$/.test(scope.requestId)||
  !/^[A-Za-z0-9:_-]{8,128}$/.test(scope.operationId)||
  !Number.isSafeInteger(scope.amountMinor)||scope.amountMinor<=0)bad('dual_refund_scope');
 const detail=await readRefundReport(config,scope.paymentId,fetchImpl,randomKey);
 if(detail.status!=='success'||!Array.isArray(detail.payments)||detail.payments.length!==1)bad('dual_refund_detail');
 const payment=detail.payments[0] as Record<string,unknown>;
 if(idText(payment.paymentId)!==scope.paymentId||payment.currency!=='TRY'||
  !['PARTIALLY_REFUNDED','TOTALLY_REFUNDED'].includes(String(payment.paymentRefundStatus))||
  !Array.isArray(payment.itemTransactions))bad('dual_refund_payment');
 const items=(payment.itemTransactions as Record<string,unknown>[]).filter(x=>idText(x.paymentTransactionId)===scope.paymentTransactionId);
 if(items.length!==1||!Array.isArray(items[0].refunds))bad('dual_refund_item');
 const refunds=(items[0].refunds as Record<string,unknown>[]).filter(x=>x.refundConversationId===scope.operationId);
 if(refunds.length!==1)bad('dual_refund_ambiguous');
 const refund=refunds[0],refundTxId=idText(refund.refundTxId);
 if(reportMinor(refund.refundPrice)!==scope.amountMinor||refund.currencyCode!=='TRY'||String(refund.refundStatus)!=='1'||
  typeof refund.createdDate!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(refund.createdDate))bad('dual_refund_outcome');
 const transactionDate=refund.createdDate.slice(0,10);
 let pages=0,total=0,found=0;
 do{
  pages++;
  const path='/v2/reporting/payment/transactions';
  const url=new URL(path,IYZICO_SANDBOX_ORIGIN);
  url.search=new URLSearchParams({transactionDate,page:String(pages)}).toString();
  const signed=createIyzicoAuthorization(config,randomKey(),path,'');
  const res=await fetchImpl(url,{method:'GET',headers:{authorization:signed.authorization,'x-iyzi-rnd':signed.randomKey,accept:'application/json'},
   redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(config.timeoutMs,15000))});
  if(!res.ok||!res.body)bad('dual_refund_transport');
  const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>MAX_REPORT_BYTES){await reader.cancel();bad('dual_refund_limit');}raw+=decoder.decode(value,{stream:true});}
  const daily=parseLosslessReport(raw+decoder.decode());
  const current=Number(daily.currentPage),count=Number(daily.totalPageCount);
  if(daily.status!=='success'||!Array.isArray(daily.transactions)||!Number.isInteger(current)||current!==pages||
   !Number.isInteger(count)||count<1||count>100||total&&count!==total)bad('dual_refund_pagination');
  total=count;
  for(const rawTx of daily.transactions){const tx=rawTx as Record<string,unknown>;
   if(tx.transactionType!=='REFUND'||String(tx.transactionId)!==refundTxId)continue;
   if(String(tx.paymentId)!==scope.paymentId||String(tx.paymentTxId)!==scope.paymentTransactionId||
    tx.conversationId!==scope.operationId||tx.basketId!==scope.requestId||
    tx.transactionCurrency!=='TRY'||tx.paymentPhase!=='POST_AUTH'||
    reportMinor(tx.price)!==scope.amountMinor)bad('dual_refund_daily_mismatch');
   found++;
  }
 }while(pages<total);
 if(found!==1)bad('dual_refund_daily_missing');
 return {paymentId:scope.paymentId,paymentTransactionId:scope.paymentTransactionId,
  requestId:scope.requestId,operationId:scope.operationId,refundTxId,amountMinor:scope.amountMinor,
  currency:'TRY',transactionDate,pages,evidenceLevel:'provider_report_dual_unsigned'};
}
