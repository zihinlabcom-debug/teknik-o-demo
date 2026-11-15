import 'server-only';
import {mobileRegistration} from '../../../../src/lib/mobile-registration';
import {MobileError} from '../../../../src/lib/mobile-principal';
import {adminSupabase} from './account-supabase';
import {parseTechnicianApplication,validTechnicianSelection} from './technician-onboarding';
export const registration=mobileRegistration('technician',{db:adminSupabase,parse:parseTechnicianApplication,valid:validTechnicianSelection,
 async completed(uid){const db=adminSupabase();const [account,profile]=await Promise.all([db.from('users').select('id,role,is_active').eq('id',uid).maybeSingle(),db.from('technician_profiles').select('user_id').eq('user_id',uid).maybeSingle()]);if(account.error||profile.error)throw new MobileError(503,'registration_unavailable');return account.data?.role==='technician'&&account.data.is_active===true&&!!profile.data},
 async catalog(){const db=adminSupabase();const [cities,districts,categories]=await Promise.all([db.from('cities').select('id,name',{count:'exact'}).eq('is_active',true).order('id').limit(10000),db.from('districts').select('id,city_id,name',{count:'exact'}).eq('is_active',true).order('id').limit(10000),db.from('service_categories').select('id,name',{count:'exact'}).eq('is_active',true).order('name').limit(1000)]);if(cities.error||districts.error||categories.error||cities.count!==cities.data?.length||districts.count!==districts.data?.length||categories.count!==categories.data?.length)throw new MobileError(503,'registration_catalog_unavailable');return {cities:cities.data,districts:(districts.data??[]).map(row=>({id:row.id,cityId:row.city_id,name:row.name})),categories:categories.data}}
});
