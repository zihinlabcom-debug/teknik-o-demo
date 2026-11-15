import 'server-only';
import {adminSupabase} from './account-supabase';
import {mobileAccount,mobileIdentity,MobileError} from '../../../../src/lib/mobile-principal';
import {throwProfileRpcError} from '../../../../src/lib/mobile-profile-command';
import {verifyMobilePassword} from '../../../../src/lib/mobile-password';
import {readMobileLocations,readOwnMobileProfile} from '../../../../src/lib/mobile-profile-reader';

function actor(){const account=mobileAccount();if(!account||account.role!=='technician')throw new MobileError(403,'account_unavailable');return account}
export async function readEditableTechnicianProfile(){
 const account=actor(),db=adminSupabase();
 const [base,locations,profile,areas]=await Promise.all([readOwnMobileProfile(),readMobileLocations(),
  db.from('technician_profiles').select('address_city_id,address_district_id,address_line').eq('user_id',account.id).single(),
  db.from('technician_service_areas').select('city_id,district_id').eq('technician_id',account.id)]);
 if(profile.error||areas.error||!profile.data)throw new MobileError(503,'profile_unavailable');
 return {id:account.id,name:base.name,email:base.email,addressCityId:profile.data.address_city_id,addressDistrictId:profile.data.address_district_id,addressLine:profile.data.address_line??'',
  areas:(areas.data??[]).map(row=>({cityId:row.city_id,districtId:row.district_id})),locations};
}
export function technicianProfileInput(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new MobileError(400,'invalid_profile');
 const body=input as Record<string,unknown>,fields=['name','addressCityId','addressDistrictId','addressLine','serviceCityId','serviceDistrictIds','currentPassword'];
 if(Object.keys(body).some(key=>!fields.includes(key))||fields.some(key=>!(key in body)))throw new MobileError(400,'invalid_profile');
 const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
 if(typeof body.name!=='string'||body.name.trim().length<2||body.name.trim().length>200||typeof body.addressLine!=='string'||body.addressLine.trim().length<10||body.addressLine.trim().length>500||
 !positive(body.addressCityId)||!positive(body.addressDistrictId)||!positive(body.serviceCityId)||!Array.isArray(body.serviceDistrictIds)||body.serviceDistrictIds.length<1||body.serviceDistrictIds.length>1000||body.serviceDistrictIds.some(id=>!positive(id))||new Set(body.serviceDistrictIds).size!==body.serviceDistrictIds.length||typeof body.currentPassword!=='string'||!body.currentPassword||body.currentPassword.length>1024)throw new MobileError(400,'invalid_profile');
 return {name:body.name.trim(),addressLine:body.addressLine.trim(),addressCityId:body.addressCityId,addressDistrictId:body.addressDistrictId,serviceCityId:body.serviceCityId,serviceDistrictIds:body.serviceDistrictIds as number[],currentPassword:body.currentPassword};
}
export async function writeEditableTechnicianProfile(input:unknown,signal:AbortSignal){
 const account=actor(),body=technicianProfileInput(input),identity=mobileIdentity();
 if(!identity?.email||!identity.email_confirmed_at)throw new MobileError(403,'account_unavailable');
 const locations=await readMobileLocations();
 if(!locations.cities.some(row=>row.id===body.addressCityId)||!locations.cities.some(row=>row.id===body.serviceCityId)||!locations.districts.some(row=>row.id===body.addressDistrictId&&row.cityId===body.addressCityId)||body.serviceDistrictIds.some(id=>!locations.districts.some(row=>row.id===id&&row.cityId===body.serviceCityId)))throw new MobileError(400,'invalid_location');
 if(!await verifyMobilePassword(account.id,body.currentPassword))throw new MobileError(403,'invalid_password');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const {error}=await adminSupabase().rpc('update_technician_profile',{p_actor_id:account.id,p_name:body.name,p_email:identity.email,p_address_city_id:body.addressCityId,p_address_district_id:body.addressDistrictId,p_address_line:body.addressLine,p_service_city_id:body.serviceCityId,p_service_district_ids:body.serviceDistrictIds});
 if(error)throwProfileRpcError(error,'technician');
 const saved=await readEditableTechnicianProfile();
 if(saved.name!==body.name||saved.addressCityId!==body.addressCityId||saved.addressDistrictId!==body.addressDistrictId||saved.addressLine!==body.addressLine||saved.areas.length!==body.serviceDistrictIds.length||saved.areas.some(row=>row.cityId!==body.serviceCityId||!body.serviceDistrictIds.includes(row.districtId)))throw new MobileError(409,'profile_write_unconfirmed');
 return saved;
}
