import 'server-only';
import {createClient,isAuthApiError} from '@supabase/supabase-js';
import {MobileError,mobileAccount,mobileIdentity} from './mobile-principal';
// No cookie or caller-supplied email is trusted; step-up stays bound to getUser.
export async function verifyMobilePassword(userId:string,password:unknown):Promise<boolean>{
 const actor=mobileAccount(),identity=mobileIdentity();
 if(!actor||actor.id!==userId||identity?.id!==userId||!identity.email||!identity.email_confirmed_at)throw new MobileError(403,'account_unavailable');
 if(typeof password!=='string'||!password||password.length>128)return false;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(url!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!key)throw new MobileError(503,'mobile_disabled');
 const verifier=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 try{
  const {data,error}=await verifier.auth.signInWithPassword({email:identity.email,password});
  try{
   if(error){if(isAuthApiError(error)&&error.status<500&&['invalid_credentials','user_banned','email_not_confirmed'].includes(error.code??''))return false;throw new MobileError(503,'password_verification_unavailable')}
   if(!data.user||data.user.id!==actor.id)throw new MobileError(403,'account_unavailable');return true;
  }finally{if(data.session){const {error}=await verifier.auth.signOut({scope:'local'});if(error)throw new MobileError(503,'password_verification_unavailable')}}
 }catch(error){if(error instanceof MobileError)throw error;throw new MobileError(503,'password_verification_unavailable')}
}
