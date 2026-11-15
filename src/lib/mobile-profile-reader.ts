import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { mobileAccount, mobileIdentity, MobileError } from './mobile-principal';
import { customerProfileInput,throwProfileRpcError } from './mobile-profile-command';

function ownDb() {
    if (!mobileAccount()) throw new MobileError(401, 'invalid_session');
    if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || !process.env.SUPABASE_SERVICE_ROLE_KEY)
        throw new MobileError(503, 'mobile_disabled');
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
        {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}

export async function readOwnMobileProfile() {
    const actor = mobileAccount();
    if (!actor) throw new MobileError(401, 'invalid_session');
    if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || !process.env.SUPABASE_SERVICE_ROLE_KEY)
        throw new MobileError(503, 'mobile_disabled');
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data: user, error: userError } = await db.from('users').select('id,name,phone').eq('id', actor.id).single();
    const table = actor.role === 'customer' ? 'customer_profiles' : 'technician_profiles';
    const { data: profile, error: profileError } = await db.from(table).select('avatar_path').eq('user_id', actor.id).maybeSingle();
    if (userError || profileError || !user) throw new MobileError(503, 'profile_unavailable');
    let avatarUrl: string | null = null;
    if (profile?.avatar_path) {
        // Do not sign arbitrary stored paths, even when the row belongs to actor.
        const expected = `${actor.role}/${actor.id}/avatar`;
        if (profile.avatar_path !== expected) throw new MobileError(503, 'invalid_avatar_path');
        const { data, error } = await db.storage.from('profile-avatars').createSignedUrl(expected, 600);
        if (error || !data?.signedUrl) throw new MobileError(503, 'avatar_unavailable');
        avatarUrl = data.signedUrl;
    }
    return { id: actor.id, name: user.name ?? '', phone: user.phone ?? '', email:mobileIdentity()?.email ?? '', avatarUrl };
}

export async function readOwnMobileAddresses() {
    const actor = mobileAccount();
    if (!actor || actor.role !== 'customer') throw new MobileError(403, 'account_unavailable');
    if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://ysbaycbflopdmzwfhhnc.supabase.co' || !process.env.SUPABASE_SERVICE_ROLE_KEY)
        throw new MobileError(503, 'mobile_disabled');
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error } = await db.from('customer_addresses')
        .select('id,profile_slot,label,city,district,city_id,district_id,address_line,is_default')
        .eq('customer_id', actor.id).is('profile_archived_at', null)
        .not('profile_slot', 'is', null).order('profile_slot').limit(3);
    if (error) throw new MobileError(503, 'addresses_unavailable');
    return (data ?? []).map(row => ({ id: row.id, slot:Number(row.profile_slot), cityId:Number(row.city_id), districtId:Number(row.district_id), label: row.label, city: row.city,
        district: row.district, addressLine: row.address_line, isDefault: row.is_default === true }));
}

export async function readMobileLocations() {
    const db=ownDb();
    const [cities,districts]=await Promise.all([
        db.from('cities').select('id,name',{count:'exact'}).eq('is_active',true).order('id').limit(10000),
        db.from('districts').select('id,city_id,name',{count:'exact'}).eq('is_active',true).order('id').limit(10000),
    ]);
    if(cities.error||districts.error||cities.count!==cities.data?.length||districts.count!==districts.data?.length)
        throw new MobileError(503,'locations_unavailable');
    return {cities:(cities.data??[]).map(row=>({id:Number(row.id),name:row.name})),
        districts:(districts.data??[]).map(row=>({id:Number(row.id),cityId:Number(row.city_id),name:row.name}))};
}

export async function writeOwnCustomerProfile(input:unknown) {
    const actor=mobileAccount(),identity=mobileIdentity();
    if(!actor||actor.role!=='customer'||!identity?.email||!identity.email_confirmed_at)
        throw new MobileError(403,'account_unavailable');
    const body=customerProfileInput(input),db=ownDb();
    const {data,error}=await db.rpc('update_customer_profile',{
        p_actor_id:actor.id,p_name:body.name,p_email:identity.email,p_addresses:body.addresses,
    });
    if(error)throwProfileRpcError(error,'customer');
    if(data!==true)throw new MobileError(503,'profile_write_unconfirmed');
    const [profile,addresses]=await Promise.all([readOwnMobileProfile(),readOwnMobileAddresses()]);
    if(profile.name!==body.name||addresses.length!==body.addresses.length||addresses.some((row,index)=>{
        const desired=body.addresses[index];
        return row.slot!==desired.slot||row.label!==desired.label||row.cityId!==desired.cityId||
            row.districtId!==desired.districtId||row.addressLine!==desired.addressLine||row.isDefault!==(index===0);
    }))throw new MobileError(409,'profile_changed');
    return {profile,addresses};
}

export async function unlinkOwnAvatar(input:unknown,signal:AbortSignal){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>actor.role==='technician'?key!=='currentPassword':true))throw new MobileError(400,'invalid_avatar_request');
 if(actor.role==='technician'){const {verifyMobilePassword}=await import('./mobile-password');if(!await verifyMobilePassword(actor.id,('currentPassword'in input)?input.currentPassword:undefined))throw new MobileError(403,'invalid_password')}
 if(signal.aborted)throw new MobileError(503,'request_cancelled');const db=ownDb(),table=actor.role==='customer'?'customer_profiles':'technician_profiles';
 const {data,error}=await db.from(table).update({avatar_path:null,updated_at:new Date().toISOString()}).eq('user_id',actor.id).select('avatar_path').maybeSingle();
 if(error||!data||data.avatar_path!==null)throw new MobileError(503,'avatar_unlink_unconfirmed');
 const profile=await readOwnMobileProfile();if(profile.avatarUrl!==null)throw new MobileError(409,'avatar_changed');
 // Existing web uploads overwrite one fixed private path. Deleting that object
 // here could race and destroy a newer upload. Only the own profile association
 // is removed; physical erasure needs the separately approved storage lifecycle.
 return {profile,unlinked:true,physicalFileDeleted:false};
}
