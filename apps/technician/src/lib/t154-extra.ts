// G3 extraQuote in integer kuruş. The database independently verifies the split.
export function extraQuote(input:unknown){
 if(typeof input!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(input))return null;
 const [whole,frac='']=input.split('.');
 const target=BigInt(whole+frac.padEnd(2,'0'));
 if(target<=BigInt(0)||target>BigInt(96000000))return null;
 const sale=(target*BigInt(100)+BigInt(48))/BigInt(96);
 return {sale:Number(sale),commission:Number(sale-target),target:Number(target)};
}
