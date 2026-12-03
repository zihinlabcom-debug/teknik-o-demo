import type {SupabaseClient} from '@supabase/supabase-js';
type Send=(action:'begin'|'complete',body:unknown,signal?:AbortSignal)=>Promise<unknown>;
type Pending={owner:string;phone:string;intent:string;expiresAt:string};
function phone(value:string){const digits=value.replace(/\D/g,''),local=digits.startsWith('90')&&digits.length===12?digits.slice(2):digits.startsWith('0')&&digits.length===11?digits.slice(1):digits;return /^5[0-9]{9}$/.test(local)?'+90'+local:null}
export function createPhoneContact(client:SupabaseClient,send:Send){
 let pending:Pending|null=null;const enabled=()=>process.env.EXPO_PUBLIC_PHONE_CONTACT_ENABLED==='true';
 async function verifyOwner(owner:string,valid:()=>boolean,signal?:AbortSignal){if(!enabled())throw Error('phone_contact_not_configured');if(signal?.aborted||!valid())throw Error('stale_phone_contact');const result=await client.auth.getUser();if(signal?.aborted||!valid()||result.error||result.data.user?.id!==owner||!result.data.user.email_confirmed_at)throw Error('phone_contact_owner_unverified');return result.data.user}
 async function complete(state:Pending,valid:()=>boolean,signal?:AbortSignal){
  if(pending!==state||signal?.aborted)throw Error('stale_phone_contact');if(Date.parse(state.expiresAt)<=Date.now())throw Error('phone_contact_intent_expired');const user=await verifyOwner(state.owner,valid,signal);if(pending!==state||signal?.aborted)throw Error('stale_phone_contact');if(!user.phone_confirmed_at||!Number.isFinite(Date.parse(user.phone_confirmed_at))||phone(user.phone??'')!==state.phone)throw Error('phone_contact_not_verified');
  const saved=await send('complete',{intent:state.intent},signal);if(pending!==state||signal?.aborted||!valid())throw Error('stale_phone_contact');
  if(!saved||typeof saved!=='object'||!('ownerId'in saved)||saved.ownerId!==state.owner||!('phone'in saved)||saved.phone!==state.phone||!('profileSaved'in saved)||saved.profileSaved!==true||!('authPhoneVerified'in saved)||saved.authPhoneVerified!==true)throw Error('phone_contact_profile_unconfirmed');pending=null;return {phone:state.phone,profileSaved:true as const};
 }
 return {invalidate(){pending=null},pending(owner:string){return enabled()&&pending?.owner===owner?{phone:pending.phone,expiresAt:pending.expiresAt}:null},
  async begin(owner:string,phoneInput:string,password:string,valid:()=>boolean,signal?:AbortSignal){
   pending=null;if(!/^[+0-9() .-]{10,32}$/.test(phoneInput)||!phone(phoneInput)||!password||password.length>128)throw Error('invalid_phone_contact');await verifyOwner(owner,valid,signal);
   const raw=await send('begin',{phone:phoneInput,currentPassword:password},signal);if(signal?.aborted||!valid())throw Error('stale_phone_contact');
   if(!raw||typeof raw!=='object'||!('ownerId'in raw)||raw.ownerId!==owner||!('phone'in raw)||typeof raw.phone!=='string'||raw.phone!==phone(phoneInput)||!('intent'in raw)||typeof raw.intent!=='string'||!/^[A-Za-z0-9_-]{40,4096}$/.test(raw.intent)||!('expiresAt'in raw)||typeof raw.expiresAt!=='string'||!Number.isFinite(Date.parse(raw.expiresAt))||!('alreadyVerifiedInAuth'in raw)||typeof raw.alreadyVerifiedInAuth!=='boolean')throw Error('invalid_phone_contact_intent');
   const state:Pending={owner,phone:raw.phone,intent:raw.intent,expiresAt:raw.expiresAt};pending=state;
   if(raw.alreadyVerifiedInAuth)return {phase:'saved' as const,...await complete(state,valid,signal)};
   // A ready authenticated account only: no signUp/signInWithOtp or new user.
   const result=await client.auth.updateUser({phone:state.phone,current_password:password});
   if(pending!==state||signal?.aborted||!valid())throw Error('stale_phone_contact');if(result.error){if(result.error.status&&result.error.status>=400&&result.error.status<500&&pending===state)pending=null;throw Error('phone_contact_sms_unconfirmed')}if(result.data.user?.id!==owner){if(pending===state)pending=null;throw Error('phone_contact_owner_unverified')}
   return {phase:'otp_required' as const,phone:state.phone,expiresAt:state.expiresAt};
  },
  async verify(owner:string,code:string,valid:()=>boolean,signal?:AbortSignal){
   const state=pending;if(!state||state.owner!==owner||!valid()||!/^\d{6,10}$/.test(code))throw Error('phone_contact_pending_required');if(Date.parse(state.expiresAt)<=Date.now())throw Error('phone_contact_intent_expired');await verifyOwner(owner,valid,signal);
   const result=await client.auth.verifyOtp({phone:state.phone,token:code,type:'phone_change'});if(pending!==state||!valid())throw Error('stale_phone_contact');
   if(result.error)throw Error('phone_contact_otp_unconfirmed');if(result.data.user?.id!==owner){if(pending===state)pending=null;throw Error('phone_contact_otp_unconfirmed')}return complete(state,valid,signal);
  },
  async reconcile(owner:string,valid:()=>boolean,signal?:AbortSignal){const state=pending;if(!state||state.owner!==owner||!valid())throw Error('phone_contact_pending_required');return complete(state,valid,signal)},
 };
}
