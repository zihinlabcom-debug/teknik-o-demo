// Preserve the provider's decimal token before JavaScript converts it to a double.
const names=new Set(['iyziCommissionRateAmount','iyziCommissionFee','iyzicoCommission','iyzicoFee']);
export function parseProviderBody(raw:string){
 return JSON.parse(raw,(key:string,v:unknown,ctx?:{source?:string})=>{
  if(!names.has(key)||typeof v!=='number')return v;
  if(!ctx?.source)throw Error('lossless_json_required');
  return ctx.source;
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
