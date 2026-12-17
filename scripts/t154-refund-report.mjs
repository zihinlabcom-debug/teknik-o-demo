// Reporting evidence is advisory. Never use it to sign, release or resend a mutation.
function units(value,scale){
 if(value==null)return null;
 const [w,f='']=String(value).split('.');
 if(typeof value!=='string'||!/^\d{1,12}(?:\.\d{1,8})?$/.test(value)||/[1-9]/.test(f.slice(scale)))throw Error('precision');
 return BigInt(w+f.slice(0,scale).padEnd(scale,'0'));
}
export function parseReport(raw){
 return JSON.parse(raw,(key,v,c)=>{
  if(typeof v!=='number'||!/(?:Price|Amount|Fee|Id|Commission)$/.test(key))return v;
  if(!c?.source)throw Error('lossless_json_required');
  return c.source;
 });
}
export function refundReview(body,paymentId){
 if(body.status!=='success'||body.payments?.length!==1)throw Error('report');
 const p=body.payments[0];
 if(p.paymentId!==paymentId||p.itemTransactions?.length!==1)throw Error('identity');
 const item=p.itemTransactions[0],seen=new Set();
 if(!item.refunds?.length||!item.paymentTransactionId)throw Error('missing_item');
 const refunds=item.refunds.map(r=>{
  const amount=units(r.refundPrice,2);
  if(!r.refundTxId||seen.has(r.refundTxId)||!amount||r.currencyCode!=='TRY')throw Error('invalid_refund');
  seen.add(r.refundTxId);
  return {id:r.refundTxId,operation:r.refundConversationId,amount,status:r.refundStatus,after:r.isAfterSettlement,
    reportedRate8:units(r.iyziCommissionRateAmount,8),reportedFixed8:units(r.iyziCommissionFee,8)};
 });
 const total=refunds.reduce((a,b)=>a+b.amount,0n),paid=units(p.paidPrice,2);
 if(!paid||total>paid||p.paymentRefundStatus!==(paid===total?'TOTALLY_REFUNDED':'PARTIALLY_REFUNDED'))throw Error('refund_mismatch');
 return {item:item.paymentTransactionId,refunds,total,paid,reportedFull:paid===total,
  beforeSettlement:refunds.every(r=>r.after===false&&r.status===1)&&item.transactionStatus===1,
  initialRate8:units(p.iyziCommissionRateAmount,8),initialFixed8:units(p.iyziCommissionFee,8),
  returnedRate8:null,returnedFixed8:null,finalCost8:null,transferConfirmed:null,canRelease:false};
}
