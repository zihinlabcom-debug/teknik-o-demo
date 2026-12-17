// Use with tests/register-typescript.mjs on Node 24. Reads only. The API authenticates
// requests but the observed Sandbox reports have no verifiable response signature.
import {createIyzicoAuthorization,createIyzicoRandomKey} from '../apps/customer/src/lib/finance/iyzico/iyzico-signature.ts';
import {parseReport,refundReview} from './t154-refund-report.mjs';
const root='https://sandbox-api.iyzipay.com';
async function get(path,params){
 const apiKey=process.env.IYZICO_SANDBOX_API_KEY,secretKey=process.env.IYZICO_SANDBOX_SECRET_KEY;
 if(!apiKey?.startsWith('sandbox-')||!secretKey?.startsWith('sandbox-'))throw Error('sandbox_required');
 const url=new URL(path,root);
 url.search=new URLSearchParams(params).toString();
 const {authorization,randomKey}=createIyzicoAuthorization({apiKey,secretKey},createIyzicoRandomKey(),path,'');
 const res=await fetch(url,{headers:{authorization,'x-iyzi-rnd':randomKey},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!res.ok||!res.body)throw Error('report_transport');
 const parts=[];let size=0;
 for await(const chunk of res.body){
  size+=chunk.length;
  if(size>2000000)throw Error('report_limit');
  parts.push(chunk);
 }
 const data=parseReport(Buffer.concat(parts).toString('utf8'));
 if(data.status!=='success')throw Error('report_failure');
 return data;
}
export async function readRefundReport(paymentId){
 if(typeof paymentId!=='string'||!/^\d{1,24}$/.test(paymentId))throw Error('payment_id');
 return refundReview(await get('/v2/reporting/payment/details',{paymentId}),paymentId);
}
export function reviewPage(p,page,pages,seen){
 if(p.status!=='success'||p.currentPage!==page||!Number.isSafeInteger(p.totalPageCount)||
 p.totalPageCount<0||p.totalPageCount>100||pages!==undefined&&p.totalPageCount!==pages||
 !Array.isArray(p.transactions)||(!p.totalPageCount&&p.transactions.length)||
 (p.totalPageCount>1&&!p.transactions.length))throw Error('incomplete_report');
 return p.transactions.map(t=>{
  const key=[t.transactionType,t.transactionId,t.paymentTxId];
  if(key.some(v=>typeof v!=='string'||!v)||seen.has(JSON.stringify(key)))throw Error('ambiguous_report_row');
  seen.add(JSON.stringify(key));
  if(!['PAYMENT','CANCEL','REFUND'].includes(t.transactionType))throw Error('unsupported_operation');
  return {operation:t.transactionType,phase:t.paymentPhase,amount:t.transactionType==='PAYMENT'?t.paidPrice:t.price,
   paymentId:t.paymentId,item:t.paymentTxId,reference:t.transactionId,currency:t.transactionCurrency,
   status:t.transactionStatus,rate:t.iyzicoCommission,fixed:t.iyzicoFee,afterSettlement:t.afterSettlement};
 });
}
export async function readSandboxDay(transactionDate){
 if(!/^\d{4}-\d\d-\d\d$/.test(transactionDate)||new Date(transactionDate).toISOString().slice(0,10)!==transactionDate)throw Error('invalid_day');
 const seen=new Set(),rows=[];
 let pages;
 for(let page=1;page<=(pages??1);page++){
  const p=await get('/v2/reporting/payment/transactions',{transactionDate,page:String(page)});
  rows.push(...reviewPage(p,page,pages,seen));
  pages=p.totalPageCount;
 }
 return {transactionDate,pages,rows,verified:false,moneyMoved:false};
}
