import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
function own(){const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');return {actor,db:createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}}
export async function ownNotificationReadStates(ids:string[]){
 if(process.env.T137_MOBILE_READ_RECEIPTS_ENABLED!=='true')return {available:false as const,readIds:[] as string[]};
 if(!ids.length)return {available:true as const,readIds:[] as string[]};const {actor,db}=own();
 const {data,error}=await db.from('mobile_notification_reads').select('notification_id').eq('actor_id',actor.id).in('notification_id',ids);
 if(error)throw new MobileError(503,'notification_reads_unavailable');return {available:true as const,readIds:(data??[]).map(row=>String(row.notification_id))};
}
export async function setOwnNotificationRead(id:string,input:unknown,signal:AbortSignal){
 if(process.env.T137_MOBILE_READ_RECEIPTS_ENABLED!=='true')throw new MobileError(503,'notification_reads_not_installed');
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!('read'in input)||typeof input.read!=='boolean')throw new MobileError(400,'invalid_notification_read');
 const {actor,db}=own();const before=await db.from('t111_case_notifications').select('id').eq('id',id).eq('recipient_id',actor.id).maybeSingle();if(before.error)throw new MobileError(503,'notification_reads_unavailable');if(!before.data)throw new MobileError(404,'notification_unavailable');if(signal.aborted)throw new MobileError(503,'request_cancelled');
 const {data,error}=await db.rpc('mobile_set_notification_read',{p_actor_id:actor.id,p_notification_id:id,p_read:input.read});if(error?.message==='Mobile actor denied')throw new MobileError(403,'account_unavailable');if(error?.message==='Own notification required')throw new MobileError(404,'notification_unavailable');if(error?.code)throw new MobileError(error.code==='P0001'?409:503,error.code==='P0001'?'notification_read_rejected':'notification_reads_unavailable');const saved=await ownNotificationReadStates([id]),read=saved.readIds.includes(id);
 if(!saved.available||read!==input.read||!error&&data!==read)throw new MobileError(503,'notification_read_unconfirmed');return {ownerId:actor.id,notificationId:id,read};
}
