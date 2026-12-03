import type {SupabaseClient} from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import {randomUUID} from 'expo-crypto';
type SDK={getPermissionsAsync:()=>Promise<{status:string;ios?:{status:number}}>;IosAuthorizationStatus:{PROVISIONAL:number};AndroidImportance:{DEFAULT:number};setNotificationChannelAsync:(id:string,config:{name:string;importance:number})=>Promise<unknown>;getExpoPushTokenAsync:(options:{projectId:string})=>Promise<{data:string}>};
type Native={platform:()=>string;loadSDK:()=>Promise<SDK>};
type Role='customer'|'technician';
type Stored={installationId:string;credential:string;owner:string|null;expiresAt:string|null};
type Send=(action:'config'|'register'|'revoke',body:unknown,signal?:AbortSignal)=>Promise<unknown>;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createPushInstallation(role:Role,client:SupabaseClient,send:Send,native:Native){
 const key='hp-'+role+'-push-installation-v1';let busy=false;
 async function stored():Promise<Stored|null>{const text=await SecureStore.getItemAsync(key);if(!text)return null;try{const raw:unknown=JSON.parse(text);if(!raw||typeof raw!=='object'||!('installationId'in raw)||typeof raw.installationId!=='string'||!uuid.test(raw.installationId)||!('credential'in raw)||typeof raw.credential!=='string'||!/^[a-f0-9]{64}$/.test(raw.credential)||!('owner'in raw)||!(raw.owner===null||typeof raw.owner==='string')||!('expiresAt'in raw)||!(raw.expiresAt===null||typeof raw.expiresAt==='string'))throw Error();return raw as Stored}catch{throw Error('push_installation_storage_invalid')}}
 async function save(value:Stored){await SecureStore.setItemAsync(key,JSON.stringify(value),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY})}
 async function own(owner:string,valid:()=>boolean,signal?:AbortSignal){if(signal?.aborted||!valid())throw Error('stale_push_installation');const auth=await client.auth.getUser();if(signal?.aborted||!valid()||auth.error||auth.data.user?.id!==owner||!auth.data.user.email_confirmed_at)throw Error('push_owner_unverified')}
 function check(valid:()=>boolean,signal?:AbortSignal){if(signal?.aborted||!valid())throw Error('stale_push_installation')}
 return {
  async status(owner:string){const value=await stored();return {registered:value?.owner===owner&&!!value.expiresAt&&Date.parse(value.expiresAt)>Date.now(),cleanupRequired:!!value?.owner&&value.owner!==owner,expiresAt:value?.owner===owner?value.expiresAt:null}},
  async register(owner:string,valid:()=>boolean,signal?:AbortSignal){
   if(busy)throw Error('push_installation_busy');busy=true;
   try{
    if(process.env.EXPO_PUBLIC_PUSH_REGISTRATION_ENABLED!=='true'||process.env.EXPO_PUBLIC_DEVICE_NOTIFICATIONS_ENABLED!=='true'||!['ios','android'].includes(native.platform()))throw Error('push_registration_not_configured');
    const projectId=process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;if(!projectId||!uuid.test(projectId))throw Error('push_project_not_configured');await own(owner,valid,signal);
    const config=await send('config',undefined,signal);check(valid,signal);if(!config||typeof config!=='object'||!('ownerId'in config)||config.ownerId!==owner||!('available'in config)||config.available!==true||!('projectId'in config)||config.projectId!==projectId)throw Error('push_registration_not_configured');
    let value=await stored();check(valid,signal);if(value?.owner&&value.owner!==owner)throw Error('push_previous_owner_cleanup_required');
    const sdk=await native.loadSDK();check(valid,signal);const permission=await sdk.getPermissionsAsync();check(valid,signal);if(permission.status!=='granted'&&permission.ios?.status!==sdk.IosAuthorizationStatus.PROVISIONAL)throw Error('push_permission_required');
    if(native.platform()==='android'){await sdk.setNotificationChannelAsync('hizmetpey-default',{name:'HizmetPey',importance:sdk.AndroidImportance.DEFAULT});check(valid,signal)}
    if(!value){value={installationId:randomUUID(),credential:randomUUID().replace(/-/g,'')+randomUUID().replace(/-/g,''),owner:null,expiresAt:null};await save(value);check(valid,signal)}
    let timer:ReturnType<typeof setTimeout>|undefined;const token=await Promise.race([sdk.getExpoPushTokenAsync({projectId}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('push_token_timeout')),15000)})]).finally(()=>{if(timer)clearTimeout(timer)});check(valid,signal);if(typeof token.data!=='string'||!/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{10,200}\]$/.test(token.data))throw Error('push_token_unconfirmed');
    // Journal ownership before an uncertain network write; never silently move
    // an earlier account's installation to another logged-in account.
    value={...value,owner,expiresAt:null};await save(value);check(valid,signal);
    const result=await send('register',{installationId:value.installationId,credential:value.credential,token:token.data,platform:native.platform()},signal);check(valid,signal);
    if(!result||typeof result!=='object'||!('ownerId'in result)||result.ownerId!==owner||!('installationId'in result)||result.installationId!==value.installationId||!('registered'in result)||result.registered!==true||!('deliveryConfirmed'in result)||result.deliveryConfirmed!==false||!('expiresAt'in result)||typeof result.expiresAt!=='string'||!Number.isFinite(Date.parse(result.expiresAt))||Date.parse(result.expiresAt)<=Date.now())throw Error('push_registration_unconfirmed');
    await save({...value,expiresAt:result.expiresAt});check(valid,signal);return {registered:true,expiresAt:result.expiresAt,deliveryConfirmed:false};
   }finally{busy=false}
  },
  async renew(owner:string,valid:()=>boolean){const value=await stored();check(valid);if(value?.owner!==owner||!value.expiresAt)return {renewed:false};await this.register(owner,valid);return {renewed:true}},
  async revoke(owner:string,valid:()=>boolean,signal?:AbortSignal){
   if(busy)throw Error('push_installation_busy');busy=true;
   try{const value=await stored();check(valid,signal);if(!value?.owner)return {revoked:false};if(value.owner!==owner)throw Error('push_previous_owner_cleanup_required');await own(owner,valid,signal);
    const result=await send('revoke',{installationId:value.installationId,credential:value.credential},signal);check(valid,signal);if(!result||typeof result!=='object'||!('ownerId'in result)||result.ownerId!==owner||!('installationId'in result)||result.installationId!==value.installationId||!('revoked'in result)||result.revoked!==true)throw Error('push_revocation_unconfirmed');
    await save({...value,owner:null,expiresAt:null});check(valid,signal);return {revoked:true};
   }finally{busy=false}
  },
 };
}
