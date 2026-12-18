// Preserve the provider's decimal token before JavaScript converts it to a double.
// T154 G10 F01: the item payout figures are kept lossless too (iyzico writes e.g. 1351.50000006). These keys
// only occur inside itemTransactions/convertedPayout, never in a signed top-level field (price, paidPrice).
const names=new Set(['iyziCommissionRateAmount','iyziCommissionFee','iyzicoCommission','iyzicoFee',
 'subMerchantPayoutAmount','merchantPayoutAmount']);
const plainOnly=new Set(['subMerchantPayoutAmount','merchantPayoutAmount']);
/** Exact plain-decimal form of a JSON number token ("0E-8" -> "0.00000000"); exponent range is bounded. */
export function plainDecimalToken(source:string){
 const m=/^(\d+)(?:\.(\d+))?[eE]([+-]?\d{1,2})$/.exec(source);
 if(!m)return source;
 const digits=m[1]+(m[2]??''),exp=Number(m[3])-(m[2]?.length??0);
 if(!Number.isSafeInteger(exp)||exp<-20||exp>20)throw Error('provider_decimal_range');
 if(exp>=0)return (BigInt(digits)*BigInt(10)**BigInt(exp)).toString();
 const padded=digits.padStart(-exp+1,'0');
 return (padded.slice(0,exp).replace(/^0+(?=\d)/,'')||'0')+'.'+padded.slice(exp);
}
export function parseProviderBody(raw:string){
 return JSON.parse(raw,(key:string,v:unknown,ctx?:{source?:string})=>{
  if(!names.has(key)||typeof v!=='number')return v;
  if(!ctx?.source)throw Error('lossless_json_required');
  return plainOnly.has(key)?plainDecimalToken(ctx.source):ctx.source;
 });
}
export function decimal8(value:unknown){
 if(value==null)return null;
 if(typeof value!=='string'||!/^\d{1,16}(?:\.\d{1,8})?$/.test(value))throw Error('fee_precision');
 const [w,f='']=value.split('.');
 return BigInt(w)*BigInt(100000000)+BigInt(f.padEnd(8,'0'));
}
export function showFee(total:bigint|null){
 if(total===null)return 'Belirsiz';
 const cents=(total+BigInt(500000))/BigInt(1000000);
 return (cents/BigInt(100))+','+String(cents%BigInt(100)).padStart(2,'0')+' TL';
}
type Fee={rate:string|null;fixed:string|null};
export function reconcileFees(payment:Fee,items:Fee[]){
 const read=(f:Fee)=>{const r=decimal8(f.rate),s=decimal8(f.fixed);return r===null||s===null?null:r+s};
 const top=read(payment),lines=items.map(read);
 const detail=lines.length&&lines.every(x=>x!==null)?lines.reduce<bigint>((a,b)=>a+b!,BigInt(0)):null;
 if(top!==null&&detail!==null&&top!==detail)throw Error('fee_disagreement');
 return top??detail;
}
