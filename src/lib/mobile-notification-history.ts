import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {mobileAccount,MobileError} from './mobile-principal';
import {ownNotificationReadStates} from './mobile-notification-reads';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function cursor(raw:string|null){
 if(raw===null)return null;
 if(raw.length>250||!/^[-_A-Za-z0-9]+$/.test(raw))throw new MobileError(400,'invalid_history_cursor');
 try{const value:unknown=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));
  if(!value||typeof value!=='object'||!('id'in value)||typeof value.id!=='string'||!uuid.test(value.id)||!('createdAt'in value)||typeof value.createdAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value.createdAt)||!Number.isFinite(Date.parse(value.createdAt)))throw Error();
  if(new Date(value.createdAt).toISOString().slice(0,19)!==value.createdAt.slice(0,19))throw Error();
  return {id:value.id,createdAt:value.createdAt};
 }catch{throw new MobileError(400,'invalid_history_cursor')}
}

export async function readOwnNotificationHistory(rawCursor:string|null){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');const after=cursor(rawCursor);
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 let query=db.from('t111_case_notifications').select('id,service_request_id,kind,message,created_at').eq('recipient_id',actor.id).order('created_at',{ascending:false}).order('id',{ascending:false});
 if(after)query=query.or(`created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`);
 const {data,error}=await query.limit(26);if(error)throw new MobileError(503,'notification_history_unavailable');
 const rows=(data??[]).slice(0,25);for(const row of rows)if(!uuid.test(row.id)||!uuid.test(row.service_request_id)||!['question','case_result','operation_decision'].includes(row.kind)||typeof row.message!=='string'||row.message.length>2000||!Number.isFinite(Date.parse(row.created_at)))throw new MobileError(503,'invalid_notification_history');
 const reads=await ownNotificationReadStates(rows.map(row=>row.id)),items=rows.map(row=>({id:row.id,requestId:row.service_request_id,kind:row.kind,message:row.message,createdAt:row.created_at,read:reads.available?reads.readIds.includes(row.id):null})),last=items.at(-1);
 return {ownerId:actor.id,scope:'case_notifications',readStateAvailable:reads.available,truncated:(data?.length??0)>25,items,nextCursor:(data?.length??0)>25&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null};
}

export async function readOwnNotification(id:string){
 const actor=mobileAccount();if(!actor)throw new MobileError(401,'invalid_session');if(!uuid.test(id))throw new MobileError(400,'invalid_notification_id');
 if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://ysbaycbflopdmzwfhhnc.supabase.co'||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new MobileError(503,'mobile_disabled');
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const {data,error}=await db.from('t111_case_notifications').select('id,service_request_id,kind,message,created_at').eq('id',id).eq('recipient_id',actor.id).maybeSingle();
 if(error)throw new MobileError(503,'notification_unavailable');if(!data)throw new MobileError(404,'notification_unavailable');
 if(data.id!==id||!uuid.test(data.service_request_id)||!['question','case_result','operation_decision'].includes(data.kind)||typeof data.message!=='string'||data.message.length>2000||!Number.isFinite(Date.parse(data.created_at)))throw new MobileError(503,'invalid_notification');
 const reads=await ownNotificationReadStates([id]);return {ownerId:actor.id,scope:'case_notifications',readStateAvailable:reads.available,truncated:false,items:[{id,requestId:data.service_request_id,kind:data.kind,message:data.message,createdAt:data.created_at,read:reads.available?reads.readIds.includes(id):null}]};
}
