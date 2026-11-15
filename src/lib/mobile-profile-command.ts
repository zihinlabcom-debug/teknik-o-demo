import { MobileError } from './mobile-principal';
export type AddressInput = {slot:number;label:string;cityId:number;districtId:number;addressLine:string};
export type CustomerProfileInput = {name:string;addresses:AddressInput[]};
export function customerProfileInput(value: unknown): CustomerProfileInput {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key=>!['name','addresses'].includes(key)) ||
        !('name' in value) || typeof value.name !== 'string' || value.name.trim().length < 2 || value.name.trim().length > 200 ||
        !('addresses' in value) || !Array.isArray(value.addresses) || value.addresses.length > 3)
        throw new MobileError(400, 'invalid_profile');
    const addresses = value.addresses.map((item: unknown, index: number) => {
        if (!item || typeof item !== 'object' || Array.isArray(item) ||
            Object.keys(item).some(key=>!['label','cityId','districtId','addressLine'].includes(key)) ||
            !('label' in item) || typeof item.label !== 'string' || item.label.trim().length < 1 || item.label.trim().length > 40 ||
            !('cityId' in item) || typeof item.cityId !== 'number' || !Number.isSafeInteger(item.cityId) || item.cityId < 1 ||
            !('districtId' in item) || typeof item.districtId !== 'number' || !Number.isSafeInteger(item.districtId) || item.districtId < 1 ||
            !('addressLine' in item) || typeof item.addressLine !== 'string' || item.addressLine.trim().length < 10 || item.addressLine.trim().length > 500)
            throw new MobileError(400, 'invalid_address');
        return {slot:index+1,label:item.label.trim(),cityId:item.cityId,districtId:item.districtId,addressLine:item.addressLine.trim()};
    });
    return {name:value.name.trim(),addresses};
}

// Translate the existing RPC contract; never expose database messages or treat
// unavailable/denied infrastructure as an editable-field conflict.
export function throwProfileRpcError(error:unknown,role:'customer'|'technician'):never{
 if(error&&typeof error==='object'&&'code'in error&&error.code==='P0001'&&'message'in error&&typeof error.message==='string'){
  if(error.message===(role==='customer'?'Active customer required':'Active technician required'))throw new MobileError(403,'account_unavailable');
  const invalid=role==='customer'?['Invalid profile data','Invalid address identifiers','Invalid address','Duplicate address slot']:['Invalid technician profile data'];
  if(invalid.includes(error.message))throw new MobileError(409,'profile_update_rejected');
 }
 throw new MobileError(503,'profile_update_unavailable');
}
