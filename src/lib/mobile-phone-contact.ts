import 'server-only';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {normalizePhone} from './account-auth';
import {mobileAccount,mobileIdentity,MobileError} from './mobile-principal';
import {verifyMobilePassword} from './mobile-password';
type Intent={version:1;purpose:'phone-contact';uid:string;role:'customer'|'technician';phone:string;issuedAt:number;expiresAt:number};
function flags(){return process.env.T137_MOBILE_PHONE_CONTACT_ENABLED==='true'&&process.env.T137_MOBILE_PHONE_PROVIDER_APPROVED==='true'}
function settings(){
 if(!flags())throw new MobileError(503,'phone_contact_not_configured');
 const secret=process.env.T137_MOBILE_PHONE_STATE_SECRET;if(!secret||!/^[A-Za-z0-9_-]{43,128}$/.test(secret))throw new MobileError(503,'phone_contact_not_configured');
 const integer=(name:string,max:number)=>{const value=process.env[name];if(!value||!/^[1-9][0-9]*$/.test(value)||Number(value)>max)throw new MobileError(503,'phone_contact_limits_missing');return Number(value)};
 return {secret,userLimit:integer('T137_MOBILE_PHONE_USER_REQUESTS_PER_HOUR',10),globalLimit:integer('T137_MOBILE_PHONE_GLOBAL_REQUESTS_PER_HOUR',100)};
}
function own(){const actor=mobileAccount(),identity=mobileIdentity();if(!actor||!identity||identity.id!==actor.id)throw new MobileError(401,'invalid_session');if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');return {actor,identity,db:createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}}
function key(secret:string){return createHash('sha256').update('t137:phone-contact:v1:').update(secret).digest()}
function seal(value:Intent,secret:string){const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(secret),nonce),encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return Buffer.concat([nonce,cipher.getAuthTag(),encrypted]).toString('base64url')}
function open(value:unknown,secret:string):Intent{
 if(typeof value!=='string'||value.length<40||value.length>4096||!/^[A-Za-z0-9_-]+$/.test(value))throw new MobileError(400,'invalid_phone_intent');
 try{const bytes=Buffer.from(value,'base64url'),cipher=createDecipheriv('aes-256-gcm',key(secret),bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(12,28));const raw:unknown=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8'));
  if(!raw||typeof raw!=='object'||!('version'in raw)||raw.version!==1||!('purpose'in raw)||raw.purpose!=='phone-contact'||!('uid'in raw)||typeof raw.uid!=='string'||!('role'in raw)||(raw.role!=='customer'&&raw.role!=='technician')||!('phone'in raw)||typeof raw.phone!=='string'||!/^\+905[0-9]{9}$/.test(raw.phone)||!('issuedAt'in raw)||typeof raw.issuedAt!=='number'||!Number.isSafeInteger(raw.issuedAt)||!('expiresAt'in raw)||typeof raw.expiresAt!=='number'||raw.expiresAt-raw.issuedAt!==15*60*1000||raw.issuedAt>Date.now()+5000||raw.expiresAt<=Date.now())throw Error();return raw as Intent;
 }catch{throw new MobileError(400,'invalid_phone_intent')}
}
function verifiedPhone(identity:ReturnType<typeof mobileIdentity>){return identity?.phone&&identity.phone_confirmed_at&&Number.isFinite(Date.parse(identity.phone_confirmed_at))?normalizePhone(identity.phone):null}
export async function readOwnPhoneContact(){const {actor,identity,db}=own();const {data,error}=await db.from('users').select('phone').eq('id',actor.id).maybeSingle();if(error||!data)throw new MobileError(503,'phone_contact_unavailable');let available=false;try{settings();available=true}catch{}return {ownerId:actor.id,phone:data.phone??null,authPhoneVerified:!!verifiedPhone(identity)&&verifiedPhone(identity)===normalizePhone(data.phone??''),available,smsLoginEnabled:false}}
export async function beginOwnPhoneContact(raw:unknown,signal:AbortSignal){
 const config=settings(),{actor,identity,db}=own();if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_phone_contact');const body=raw as Record<string,unknown>;
 if(Object.keys(body).some(name=>!['phone','currentPassword'].includes(name))||typeof body.phone!=='string'||!/^[+0-9() .-]{10,32}$/.test(body.phone)||typeof body.currentPassword!=='string'||!body.currentPassword||body.currentPassword.length>128)throw new MobileError(400,'invalid_phone_contact');const phone=normalizePhone(body.phone);if(!phone)throw new MobileError(400,'invalid_phone_contact');
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 // This bounds the mobile begin endpoint. Supabase Auth/provider-side rate and
 // billing limits are separately required: clients can call the Auth API itself.
 for(const [scope,limit]of [['actor:'+actor.id,config.userLimit],['global',config.globalLimit]] as const){const digest=createHmac('sha256',config.secret).update('phone-contact:'+scope).digest('hex'),result=await db.rpc('email_auth_rate_limit',{p_key:digest,p_limit:limit,p_seconds:3600});if(result.error)throw new MobileError(503,'phone_contact_quota_unavailable');if(result.data!==true)throw new MobileError(429,'phone_contact_rate_limited')}
 if(!await verifyMobilePassword(actor.id,body.currentPassword))throw new MobileError(403,'invalid_password');if(signal.aborted)throw new MobileError(503,'request_cancelled');const issuedAt=Date.now(),intent:Intent={version:1,purpose:'phone-contact',uid:actor.id,role:actor.role,phone,issuedAt,expiresAt:issuedAt+15*60*1000};
 return {ownerId:actor.id,phone,intent:seal(intent,config.secret),expiresAt:new Date(intent.expiresAt).toISOString(),alreadyVerifiedInAuth:verifiedPhone(identity)===phone};
}
export async function completeOwnPhoneContact(raw:unknown,signal:AbortSignal){
 const config=settings(),{actor,identity,db}=own();if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1||!('intent'in raw))throw new MobileError(400,'invalid_phone_contact');const intent=open(raw.intent,config.secret);if(intent.uid!==actor.id||intent.role!==actor.role)throw new MobileError(403,'phone_intent_owner_mismatch');
 if(verifiedPhone(identity)!==intent.phone)throw new MobileError(403,'verified_auth_phone_required');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 // Existing canonical web RPC rechecks auth.users.phone/phone_confirmed_at under
 // lock. Neither a client phone claim nor editable user_metadata can replace it.
 const result=await db.rpc('sync_verified_account_phone',{p_actor_id:actor.id,p_phone:intent.phone});
 if(result.error?.message==='Verified Auth phone required')throw new MobileError(403,'verified_auth_phone_required');if(result.error?.message==='Active account required')throw new MobileError(403,'account_unavailable');
 if(result.error?.code)throw new MobileError(result.error.code==='23505'?409:503,result.error.code==='23505'?'phone_contact_conflict':'phone_contact_unavailable');
 const saved=await db.from('users').select('phone').eq('id',actor.id).maybeSingle();if(saved.error||!saved.data||saved.data.phone!==intent.phone||!result.error&&result.data!==true)throw new MobileError(503,'phone_contact_unconfirmed');return {ownerId:actor.id,phone:intent.phone,authPhoneVerified:true,profileSaved:true};
}
