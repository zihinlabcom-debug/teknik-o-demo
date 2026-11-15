import 'server-only';
import {mobileAccount,MobileError} from './mobile-principal';
type Lookup={city:(id:number)=>Promise<unknown>;district:(id:number,cityId:number)=>Promise<unknown>};
export async function readServiceLocation(address:unknown,lookup:Lookup){if(!mobileAccount())throw new MobileError(401,'invalid_session');if(address===null||address===undefined)return null;if(typeof address!=='object'||Array.isArray(address))throw new MobileError(503,'service_location_invalid');
 const raw=address as Record<string,unknown>,id=(value:unknown)=>{if(value===null||value===undefined)return null;if(!(typeof value==='number'||typeof value==='string'&&/^[1-9][0-9]{0,15}$/.test(value))||!Number.isSafeInteger(Number(value))||Number(value)<=0)throw new MobileError(503,'service_location_invalid');return Number(value)},cityId=id(raw.city_id),districtId=id(raw.district_id);
 if(!cityId){if(districtId)throw new MobileError(503,'service_location_invalid');return null}const name=(value:unknown)=>{if(value===null)return null;if(!value||typeof value!=='object'||!('name'in value)||typeof value.name!=='string'||!value.name||value.name.length>200)throw new MobileError(503,'service_location_invalid');return value.name};const [city,district]=await Promise.all([lookup.city(cityId),districtId?lookup.district(districtId,cityId):Promise.resolve(null)]);return {city:name(city),district:name(district)};
}
