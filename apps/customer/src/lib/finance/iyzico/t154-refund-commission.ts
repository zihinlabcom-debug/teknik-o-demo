// T154 kalan işler §5: per-refund commission that iyzico reports as given back. Read-only GET evidence, unsigned.
// Values are kept as their exact source text (sub-kuruş allowed); nothing here rounds, posts or releases money.
import type {IyzicoSandboxConfig} from './iyzico-config-contract';
import {readRefundReport} from './iyzico-refund-report';

export type RefundCommissionScope=Readonly<{paymentId:string;paymentTransactionId:string}>;
export type RefundCommissionRow=Readonly<{operationId:string;refundTxId:string;amountMinor:string;rate:string;
 fixed:string|null;status:string;currency:string}>;
export type RefundCommissionReport=Readonly<{paymentId:string;paymentTransactionId:string;initialRate:string;
 initialFixed:string;refunds:readonly RefundCommissionRow[]}>;

const DEC=/^\d{1,12}(?:\.\d{1,20})?$/;
function bad(code:string):never{throw Error(code);}
function id(value:unknown){const s=typeof value==='number'?String(value):value;
 if(typeof s!=='string'||!/^\d{1,24}$/.test(s))bad('commission_identity');return s;}
function dec(value:unknown){if(typeof value!=='string'||!DEC.test(value))bad('commission_decimal');return value;}
function minor(value:unknown){const v=dec(value);const [w,f='']=v.split('.');
 if(/[1-9]/.test(f.slice(2)))bad('commission_amount_precision');
 const n=BigInt(w)*BigInt(100)+BigInt(f.slice(0,2).padEnd(2,'0'));if(n<=BigInt(0))bad('commission_amount');return n.toString();}

/** Picks the one item of the payment and every refund on it. The database matches each to our own refund. */
export function extractRefundCommissions(body:Record<string,unknown>,scope:RefundCommissionScope):RefundCommissionReport{
 if(!/^\d{1,24}$/.test(scope.paymentId)||!/^\d{1,24}$/.test(scope.paymentTransactionId))bad('commission_scope');
 if(body.status!=='success'||!Array.isArray(body.payments)||body.payments.length!==1)bad('commission_report');
 const p=body.payments[0] as Record<string,unknown>;
 if(id(p.paymentId)!==scope.paymentId||p.currency!=='TRY'||!Array.isArray(p.itemTransactions))bad('commission_identity');
 const items=(p.itemTransactions as Record<string,unknown>[]).filter(x=>id(x?.paymentTransactionId)===scope.paymentTransactionId);
 if(items.length!==1||!Array.isArray(items[0].refunds)||!items[0].refunds.length||items[0].refunds.length>10)bad('commission_item');
 const item=items[0],seen=new Set<string>();
 const refunds=(item.refunds as Record<string,unknown>[]).map(r=>{
  const refundTxId=id(r.refundTxId),operationId=r.refundConversationId;
  if(typeof operationId!=='string'||!/^[A-Za-z0-9:_-]{8,128}$/.test(operationId)||seen.has(refundTxId)||seen.has(operationId))bad('commission_refund');
  seen.add(refundTxId);seen.add(operationId);
  return {operationId,refundTxId,amountMinor:minor(r.refundPrice),rate:dec(r.iyziCommissionRateAmount),
   fixed:r.iyziCommissionFee==null?null:dec(r.iyziCommissionFee),status:String(r.refundStatus),
   currency:typeof r.currencyCode==='string'?r.currencyCode:''};
 });
 return {paymentId:scope.paymentId,paymentTransactionId:scope.paymentTransactionId,
  initialRate:dec(item.iyziCommissionRateAmount),initialFixed:dec(item.iyziCommissionFee),refunds};
}

export async function readRefundCommissions(config:IyzicoSandboxConfig,scope:RefundCommissionScope,fetchImpl:typeof fetch=fetch){
 return extractRefundCommissions(await readRefundReport(config,scope.paymentId,fetchImpl),scope);
}
