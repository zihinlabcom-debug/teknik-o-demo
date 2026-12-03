import type {SupabaseClient} from '@supabase/supabase-js';
type Send=(action:'catalog'|'begin'|'complete'|'resend'|'complete-profile',body?:unknown,access?:string)=>Promise<unknown>;
export function createRegistration(client:SupabaseClient,send:Send){
 let pending:{intent:string;email:string}|null=null;
 let completedId:string|null=null;
 return {completedUser:()=>completedId,hasPending:()=>pending!==null,invalidate(){pending=null;completedId=null},catalog:()=>send('catalog'),
 async completeProfile(input:{application:{email:string;[key:string]:unknown};acceptedTermsVersion:string;readPrivacyVersion:string},valid:()=>boolean){
  if(!valid())throw Error('stale_registration');const session=await client.auth.getSession();if(!valid()||session.error||!session.data.session)throw Error('registration_session_required');
  const proof=await client.auth.getUser();if(!valid()||proof.error||!proof.data.user?.email_confirmed_at||proof.data.user.id!==session.data.session.user.id||!proof.data.user.email)throw Error('registration_not_verified');
  const result=await send('complete-profile',{...input,application:{...input.application,email:proof.data.user.email}},session.data.session.access_token);
  if(!valid())throw Error('stale_registration');if(!result||typeof result!=='object'||!('completed'in result)||result.completed!==true)throw Error('registration_incomplete');pending=null;completedId=proof.data.user.id;
 },
 async begin(input:{application:{email:string;[key:string]:unknown};password:string;acceptedTermsVersion:string;readPrivacyVersion:string},valid:()=>boolean){
  if(!valid())throw Error('stale_registration');pending=null;completedId=null;
  const result=await send('begin',input);if(!valid())throw Error('stale_registration');
  if(!result||typeof result!=='object'||!('intent'in result)||typeof result.intent!=='string'||!/^[A-Za-z0-9_-]{40,2048}$/.test(result.intent)||!('requiresOtp'in result)||result.requiresOtp!==true)throw Error('invalid_registration');
  pending={intent:result.intent,email:input.application.email.trim().toLowerCase()};
 },
 async resend(valid:()=>boolean){const intent=pending;if(!intent||!valid())throw Error('registration_pending_required');await send('resend',{intent:intent.intent});if(pending!==intent||!valid())throw Error('stale_registration')},
 async verify(code:string,valid:()=>boolean){
  const intent=pending;if(!intent||!valid()||!/^\d{6}$/.test(code))throw Error('invalid_registration_code');
  const result=await client.auth.verifyOtp({email:intent.email,token:code,type:'email'});
  try{
   if(pending!==intent||!valid())throw Error('stale_registration');
   if(result.error||!result.data.session||!result.data.user?.email_confirmed_at||result.data.user.email?.toLowerCase()!==intent.email||result.data.session.user.id!==result.data.user.id)throw Error('registration_not_verified');
   const complete=await send('complete',{intent:intent.intent},result.data.session.access_token);
   if(pending!==intent||!valid())throw Error('stale_registration');
   if(!complete||typeof complete!=='object'||!('completed'in complete)||complete.completed!==true)throw Error('registration_incomplete');
   pending=null;completedId=result.data.user.id;
  }catch(error){if(result.data.session)await client.auth.signOut({scope:'local'});throw error}
 }
 };
}
