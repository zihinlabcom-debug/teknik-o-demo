import 'server-only';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {createClient,isAuthApiError} from '@supabase/supabase-js';
import {MobileError} from './mobile-principal';
import {mobileJson} from './mobile-json';
type Role='customer'|'technician';
type Application={email:string;fullName:string;phone:string};
type Db={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>};
type Dependencies<T extends Application>={db:()=>Db;parse:(raw:unknown)=>T|null;valid:(application:T)=>Promise<boolean>;catalog:()=>Promise<unknown>;completed:(uid:string)=>Promise<boolean>};
type Intent={uid:string;email:string;role:Role;expires:number};
const headers={'Cache-Control':'private, no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff'};
function configuration(){
 const preview=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='codex/t112-native-mobile';
 const local=process.env.VERCEL_ENV===undefined&&process.env.NODE_ENV==='development';
 if(!(preview||local)||process.env.APP_ENV!=='staging'||process.env.T137_MOBILE_REGISTRATION_ENABLED!=='true'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)throw new MobileError(503,'mobile_registration_disabled');
 const terms={version:process.env.T137_MOBILE_TERMS_VERSION,text:process.env.T137_MOBILE_TERMS_TEXT},privacy={version:process.env.T137_MOBILE_PRIVACY_VERSION,text:process.env.T137_MOBILE_PRIVACY_TEXT};
 if([terms,privacy].some(doc=>!doc.version||!/^[A-Za-z0-9._-]{1,80}$/.test(doc.version)||!doc.text||doc.text.length<100||doc.text.length>50000))throw new MobileError(503,'registration_legal_unavailable');
 return {terms:{version:terms.version!,text:terms.text!},privacy:{version:privacy.version!,text:privacy.text!}};
}
function key(){return createHash('sha256').update('mobile-registration.v1:'+process.env.SUPABASE_SERVICE_ROLE_KEY).digest()}
function seal(value:Intent){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return Buffer.concat([iv,encrypted,cipher.getAuthTag()]).toString('base64url')}
function open(raw:unknown,role:Role):Intent{
 try{if(typeof raw!=='string'||raw.length>2048||!/^[A-Za-z0-9_-]+$/.test(raw))throw Error();const bytes=Buffer.from(raw,'base64url');if(bytes.length<29)throw Error();const cipher=createDecipheriv('aes-256-gcm',key(),bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(-16));const value=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8')) as Intent;if(value.role!==role||typeof value.uid!=='string'||typeof value.email!=='string'||!Number.isFinite(value.expires)||value.expires<Date.now()||value.expires>Date.now()+900000)throw Error();return value}catch{throw new MobileError(400,'registration_intent_invalid')}
}
function auth(){return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}
function exact(raw:unknown,fields:string[]):Record<string,unknown>{if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(key=>!fields.includes(key)))throw new MobileError(400,'invalid_registration');return raw as Record<string,unknown>}
async function limit(db:Db,action:string,email:string){for(const [value,count,seconds]of [[email,5,300],['global',300,3600]] as const){const digest=createHmac('sha256',process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`mobile-registration:${action}:${value}`).digest('hex');const result=await db.rpc('email_auth_rate_limit',{p_key:digest,p_limit:count,p_seconds:seconds});if(result.error)throw new MobileError(503,'registration_unavailable');if(result.data!==true)throw new MobileError(429,'registration_rate_limited')}}
function authFailure(error:unknown):never{if(isAuthApiError(error)&&error.status<500&&error.status!==429)throw new MobileError(400,'registration_not_verified');throw new MobileError(503,'registration_unavailable')}
export function mobileRegistration<T extends Application>(role:Role,dependencies:Dependencies<T>){return async(request:Request,action:string)=>{
 try{
 const legal=configuration();if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
 if(action==='catalog'){if(request.method!=='GET')throw new MobileError(405,'method_not_allowed');return Response.json({data:{legal,catalog:await dependencies.catalog()}},{headers})}
 if(request.method!=='POST')throw new MobileError(405,'method_not_allowed');
 const raw=await mobileJson(request,32768),db=dependencies.db();
 if(action==='complete-profile'){
  const body=exact(raw,['application','acceptedTermsVersion','readPrivacyVersion']);
  if(body.acceptedTermsVersion!==legal.terms.version||body.readPrivacyVersion!==legal.privacy.version||!body.application||typeof body.application!=='object'||Array.isArray(body.application))throw new MobileError(400,'invalid_registration');
  const bearer=request.headers.get('authorization');if(!bearer||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(bearer))throw new MobileError(401,'invalid_session');
  const identity=await auth().auth.getUser(bearer.slice(7));if(identity.error)authFailure(identity.error);
  if(!identity.data.user?.email_confirmed_at||!identity.data.user.email)throw new MobileError(403,'registration_identity_mismatch');
  const application=dependencies.parse({...body.application,email:identity.data.user.email.toLowerCase()});
  if(!application||!await dependencies.valid(application))throw new MobileError(400,'invalid_registration_selection');
  await limit(db,'complete-profile',identity.data.user.email.toLowerCase());if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
  // Reuse the existing initial-registration boundary. The canonical begin RPC
  // refuses role conversion of an existing profile or operational account.
  const begin=await db.rpc('email_auth_begin',{p_user_id:identity.data.user.id,p_purpose:role,p_application:{...application,legal:{termsVersion:legal.terms.version,privacyVersion:legal.privacy.version,acceptedAt:new Date().toISOString()}}});
  if(begin.error)throw new MobileError(409,'registration_incomplete');
  const complete=await db.rpc('email_auth_complete',{p_user_id:identity.data.user.id,p_purpose:role});
  if(complete.error||!await dependencies.completed(identity.data.user.id))throw new MobileError(409,'registration_incomplete');
  return Response.json({data:{completed:true}},{headers});
 }
 if(action==='begin'){
  const body=exact(raw,['application','password','acceptedTermsVersion','readPrivacyVersion']);const application=dependencies.parse(body.application);
  if(!application||typeof body.password!=='string'||body.password.length<10||body.password.length>128||!/[a-z]/.test(body.password)||!/[A-Z]/.test(body.password)||!/[0-9]/.test(body.password)||body.acceptedTermsVersion!==legal.terms.version||body.readPrivacyVersion!==legal.privacy.version)throw new MobileError(400,'invalid_registration');
  if(!await dependencies.valid(application))throw new MobileError(400,'invalid_registration_selection');
  await limit(db,'begin',application.email);if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
  const isolated=auth(),result=await isolated.auth.signUp({email:application.email,password:body.password,options:{data:{full_name:application.fullName}}});
  if(result.error)authFailure(result.error);if(!result.data.user)throw new MobileError(503,'registration_unavailable');
  if(result.data.session){await isolated.auth.signOut({scope:'local'});throw new MobileError(503,'email_confirmation_required')}
  // Existing/obfuscated users cannot be enrolled over an existing role/profile.
  // The canonical RPC enforces that boundary atomically. Return no account-existence signal.
  await db.rpc('email_auth_begin',{p_user_id:result.data.user.id,p_purpose:role,p_application:{...application,legal:{termsVersion:legal.terms.version,privacyVersion:legal.privacy.version,acceptedAt:new Date().toISOString()}}});
  const intent=seal({uid:result.data.user.id,email:application.email,role,expires:Date.now()+900000});
  return Response.json({data:{intent,requiresOtp:true}},{headers});
 }
 if(action==='resend'){
  const body=exact(raw,['intent']),intent=open(body.intent,role);await limit(db,'resend',intent.email);const result=await auth().auth.resend({type:'signup',email:intent.email});if(result.error)authFailure(result.error);return Response.json({data:{requested:true}},{headers});
 }
 if(action==='complete'){
  const body=exact(raw,['intent']),intent=open(body.intent,role);await limit(db,'complete',intent.email);
  const bearer=request.headers.get('authorization');if(!bearer||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(bearer))throw new MobileError(401,'invalid_session');
  const result=await auth().auth.getUser(bearer.slice(7));if(result.error)authFailure(result.error);
  if(!result.data.user?.email_confirmed_at||result.data.user.id!==intent.uid||result.data.user.email?.toLowerCase()!==intent.email)throw new MobileError(403,'registration_identity_mismatch');
  if(request.signal.aborted)throw new MobileError(503,'request_cancelled');
  const complete=await db.rpc('email_auth_complete',{p_user_id:intent.uid,p_purpose:role});if(complete.error||!await dependencies.completed(intent.uid))throw new MobileError(409,'registration_incomplete');
  // Completing registration is NOT normal mobile access. The native client must
  // subsequently pass the unchanged getUser/role/is_test/email_account_ready guard.
  return Response.json({data:{completed:true}},{headers});
 }
 throw new MobileError(404,'registration_action_unavailable');
 }catch(error){const failure=error instanceof MobileError?error:new MobileError(503,'registration_unavailable');return Response.json({error:{code:failure.code}},{status:failure.status,headers})}
}}
