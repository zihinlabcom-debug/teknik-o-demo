import type { CustomerProfileWrite, OwnAddress } from '@hizmetpey/contracts';
// The existing web contract has three slots. Slot 1 is the default; archived
// slots are handled transactionally by the existing server RPC.
export function profileWrite(name:string,addresses:readonly OwnAddress[]):CustomerProfileWrite {
    return {name,addresses:addresses.map(row=>({label:row.label,cityId:row.cityId,districtId:row.districtId,addressLine:row.addressLine}))};
}
export function defaultFirst<T>(rows:readonly T[],index:number):T[]{
    if(!Number.isInteger(index)||index<0||index>=rows.length)throw Error('invalid_address');
    return [rows[index],...rows.filter((_,i)=>i!==index)];
}
