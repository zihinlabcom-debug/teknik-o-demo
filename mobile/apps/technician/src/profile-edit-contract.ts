import {parseLocations,type Locations} from '@hizmetpey/contracts';
export type EditableProfile={id:string;name:string;email:string;addressCityId:number|null;addressDistrictId:number|null;addressLine:string;areas:{cityId:number;districtId:number|null}[];locations:Locations};
export function editableProfile(raw:unknown,owner:string):EditableProfile{
 if(!raw||typeof raw!=='object')throw Error('invalid_profile');const row=raw as Record<string,unknown>;
 if(row.id!==owner||typeof row.name!=='string'||row.name.length>200||typeof row.email!=='string'||typeof row.addressLine!=='string'||row.addressLine.length>500||!Array.isArray(row.areas))throw Error('invalid_profile');
 const locations=parseLocations(row.locations),positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
 if(!(row.addressCityId===null||positive(row.addressCityId))||!(row.addressDistrictId===null||positive(row.addressDistrictId)))throw Error('invalid_profile');
 const areas=row.areas.map(value=>{if(!value||typeof value!=='object'||!('cityId' in value)||!positive(value.cityId)||!('districtId' in value)||!(value.districtId===null||positive(value.districtId)))throw Error('invalid_profile');return {cityId:value.cityId,districtId:value.districtId}});
 if(new Set(areas.map(row=>row.cityId+':'+row.districtId)).size!==areas.length)throw Error('invalid_profile');
 return {id:owner,name:row.name,email:row.email,addressCityId:row.addressCityId,addressDistrictId:row.addressDistrictId,addressLine:row.addressLine,areas,locations};
}
