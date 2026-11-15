import 'server-only';
import {createCipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function own(){const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');const secret=process.env.T137_MOBILE_PUSH_STATE_SECRET;if(!secret||!/^[A-Za-z0-9_-]{43,128}$/.test(secret))throw new MobileError(503,'push_registration_not_configured');return {actor,secret,db:createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}}
function digest(secret:string,purpose:string,value:string){return createHmac('sha256',secret).update('t137:push:'+purpose+':').update(value).digest('hex')}
function encrypted(secret:string,token:string,role:string,installation:string){const nonce=randomBytes(12),key=createHash('sha256').update('t137:push-token:v1:').update(secret).digest(),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from(role+':'+installation));const bytes=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);return Buffer.concat([nonce,cipher.getAuthTag(),bytes]).toString('base64url')}
function input(raw:unknown,register:boolean){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new MobileError(400,'invalid_push_installation');const value=raw as Record<string,unknown>,allowed=register?['installationId','credential','token','platform']:['installationId','credential'];
 if(Object.keys(value).length!==allowed.length||Object.keys(value).some(key=>!allowed.includes(key))||typeof value.installationId!=='string'||!uuid.test(value.installationId)||typeof value.credential!=='string'||!/^[a-f0-9]{64}$/.test(value.credential))throw new MobileError(400,'invalid_push_installation');
 if(register&&(typeof value.token!=='string'||!/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$/.test(value.token)||!['ios','android'].includes(String(value.platform))))throw new MobileError(400,'invalid_push_installation');
 return value as {installationId:string;credential:string;token:string;platform:'ios'|'android'};
}
function configured(role:'customer'|'technician'){
 if(process.env.T137_MOBILE_PUSH_REGISTRATION_ENABLED!=='true'||process.env.T137_MOBILE_PUSH_PROVIDER_APPROVED!=='true')throw new MobileError(503,'push_registration_not_configured');
 const projectId=process.env[role==='customer'?'T137_CUSTOMER_EXPO_PROJECT_ID':'T137_TECHNICIAN_EXPO_PROJECT_ID'];if(!projectId||!uuid.test(projectId))throw new MobileError(503,'push_registration_not_configured');
}
export async function registerOwnPushInstallation(raw:unknown,signal:AbortSignal){
 const {actor,db,secret}=own();configured(actor.role);const body=input(raw,true),credentialHash=digest(secret,'installation',body.credential),tokenHash=digest(secret,'token',body.token);
 if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const result=await db.rpc('mobile_register_push_installation',{p_actor_id:actor.id,p_installation_id:body.installationId,p_role:actor.role,p_credential_hash:credentialHash,p_token_hash:tokenHash,p_ciphertext:encrypted(secret,body.token,actor.role,body.installationId),p_platform:body.platform});
 if(result.error?.message==='Mobile actor denied')throw new MobileError(403,'account_unavailable');if(result.error?.message==='Push installation denied')throw new MobileError(403,'push_installation_denied');if(result.error?.code)throw new MobileError(result.error.code==='P0001'||result.error.code==='23505'?409:503,result.error.code==='P0001'||result.error.code==='23505'?'push_installation_conflict':'push_registration_unavailable');
 const saved=await db.from('mobile_push_installations').select('installation_id,app_role,actor_id,credential_hash,token_hash,platform,active,expires_at').eq('installation_id',body.installationId).eq('app_role',actor.role).eq('actor_id',actor.id).maybeSingle();
 const row=saved.data;if(saved.error||!row||row.installation_id!==body.installationId||row.actor_id!==actor.id||row.app_role!==actor.role||row.credential_hash!==credentialHash||row.token_hash!==tokenHash||row.platform!==body.platform||row.active!==true||!Number.isFinite(Date.parse(row.expires_at))||Date.parse(row.expires_at)<=Date.now()||!result.error&&result.data!==body.installationId)throw new MobileError(503,'push_registration_unconfirmed');
 return {ownerId:actor.id,installationId:body.installationId,registered:true,expiresAt:row.expires_at,deliveryConfirmed:false};
}
export async function ownPushConfiguration(){
 const {actor,db}=own();configured(actor.role);
 const check=await db.from('mobile_push_installations').select('installation_id').eq('actor_id',actor.id).eq('app_role',actor.role).limit(1);
 if(check.error)throw new MobileError(503,'push_registration_unavailable');
 return {ownerId:actor.id,available:true,projectId:process.env[actor.role==='customer'?'T137_CUSTOMER_EXPO_PROJECT_ID':'T137_TECHNICIAN_EXPO_PROJECT_ID'],deliveryConfirmed:false};
}
export async function revokeOwnPushInstallation(raw:unknown,signal:AbortSignal){
 // Revoke remains available when registration/provider feature flags are off.
 const {actor,db,secret}=own(),body=input(raw,false),credentialHash=digest(secret,'installation',body.credential);if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const result=await db.rpc('mobile_revoke_push_installation',{p_actor_id:actor.id,p_installation_id:body.installationId,p_role:actor.role,p_credential_hash:credentialHash});
 if(result.error?.message==='Push installation denied')throw new MobileError(403,'push_installation_denied');if(result.error?.code)throw new MobileError(503,'push_revocation_unavailable');
 const saved=await db.from('mobile_push_installations').select('installation_id,actor_id,app_role,credential_hash,active,token_ciphertext').eq('installation_id',body.installationId).eq('app_role',actor.role).eq('actor_id',actor.id).maybeSingle();
 const row=saved.data;if(saved.error||!row||row.actor_id!==actor.id||row.installation_id!==body.installationId||row.app_role!==actor.role||row.credential_hash!==credentialHash||row.active!==false||row.token_ciphertext!==null||!result.error&&result.data!==true)throw new MobileError(503,'push_revocation_unconfirmed');
 return {ownerId:actor.id,installationId:body.installationId,revoked:true};
}
